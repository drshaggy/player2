import { Chess } from 'chess.js';
import { SYSTEM_PROMPTS } from '@/lib/prompts/index';
import { generateAsciiBoard, generateSemanticState } from '@/lib/utils/board';
import { getMasterOpeningMoves, getMasterOpeningMovesByFen, type LichessMove } from '@/lib/services/lichess';

export interface CandidateMove {
  move: string;
  from?: string;
  to?: string;
  score: string;
  depth: number;
  // Enriched server-side (see enrichCandidates) so the LLM doesn't have to
  // mentally apply each move to the ASCII board — that mental simulation is
  // the documented source of "hallucinated a bishop on f5" reasoning.
  resultingFen?: string;
  captures?: string;
  givesCheck?: boolean;
  isMate?: boolean;
}

/**
 * For each candidate, apply it to a throwaway Chess instance and record the
 * resulting FEN, captured piece (if any), and whether it gives check / mate.
 * On any failure (illegal SAN, malformed candidate) the field is left
 * undefined and the prompt renderer falls back to the bare move string.
 */
function enrichCandidates(fen: string, candidates: CandidateMove[]): void {
  for (const c of candidates) {
    try {
      const game = new Chess(fen);
      let move: ReturnType<typeof game.move> | null = null;
      if (c.from && c.to) {
        try {
          move = game.move({ from: c.from, to: c.to, promotion: 'q' });
        } catch {
          move = null;
        }
      }
      if (!move) {
        try {
          move = game.move(c.move);
        } catch {
          move = null;
        }
      }
      if (!move) continue;
      c.resultingFen = game.fen();
      c.captures = move.captured ? move.captured : 'none';
      c.givesCheck = game.inCheck();
      c.isMate = game.isCheckmate();
    } catch {
      // Malformed FEN or unparseable candidate — skip enrichment.
    }
  }
}

/**
 * Opening theory context entry shown to the LLM so it can recognise goal
 * openings (e.g. "Caro-Kann Defense") in the candidate list. Sourced
 * exclusively from the Lichess masters explorer — the hand-authored opening
 * book has been retired (see OPENING_NAMES in openingLineFinder.ts for the
 * consultation-only name registry).
 */
export interface MasterOpeningContext {
  /** SAN (matched against the candidate list the LLM picks from). */
  move: string;
  san: string;
  theoryCount: number;
  averageRating: number;
  opening: { eco: string; name: string } | null | undefined;
  // `name` / `description` mirror OpeningMoveInfo so the prompt's
  // "Opening Theory Reference" renderer reads them uniformly.
  name: string;
  description: string;
}

export interface ChatMessage {
  role: string;
  content: string;
}

export interface PipelineInput {
  fen: string;
  candidates: CandidateMove[];
  persona?: string;
  messages?: ChatMessage[];
  sessionGoal?: string | null;
  history?: string[] | string;
}

/**
 * Minimal LLM fetch contract. Implementations call the provider and return
 * the raw JSON body (`{ choices: [{ message: { content } }] }`) plus status.
 * Throwing signals a transport/HTTP failure.
 */
export type FetchLLM = (systemPrompt: string, messages: ChatMessage[]) => Promise<{
  ok: boolean;
  status: number;
  text: () => Promise<string>;
  json: () => Promise<{ choices: Array<{ message: { content: string } }> }>;
}>;

export interface PipelineDeps {
  apiKey: string;
  fetchLLM: FetchLLM;
  // Overridable for tests; defaults to the real Lichess service.
  getMasterMoves?: (play: string) => Promise<LichessMove[]>;
  getMasterMovesByFen?: (fen: string) => Promise<LichessMove[]>;
}

export type PipelineResult =
  | { status: 'ok'; statusCode: 200; move: { from?: string; to?: string; promotion: string; san: string }; commentary?: string; candidateCount: number }
  | { status: 'no-candidates'; statusCode: 400; error: string; candidateCount: number }
  | { status: 'bad-index'; statusCode: 422; error: string; llmResponse: string; candidateCount: number }
  | { status: 'llm-error'; statusCode: 500; error: string; candidateCount: number };

/**
 * The core move-selection pipeline, extracted from /api/move so it can be
 * exercised end-to-end with mocked boundaries (LLM + Lichess).
 *
 * Steps:
 *   1. Merge Stockfish candidates with Lichess masters moves.
 *   2. Build the system prompt (ASCII board, semantic state, candidates, goal).
 *   3. Call the LLM via deps.fetchLLM.
 *   4. Parse + validate the 1-based selectedMoveIndex (no silent fallback).
 *
 * Opening theory is sourced exclusively from the Lichess masters explorer.
 * The hand-authored opening book has been retired; the only remnant is the
 * consultation-only name registry in `src/lib/consultation/openingLineFinder.ts`
 * (used to detect *when* a user mentions an opening by name, not to enumerate
 * continuations during a game).
 */
export async function runMovePipeline(
  input: PipelineInput,
  deps: PipelineDeps,
): Promise<PipelineResult> {
  const { fen, candidates, persona = 'aggressive', messages = [], sessionGoal, history = '' } = input;

  const processedCandidates: CandidateMove[] = [...candidates];
  const masterOpeningContext: MasterOpeningContext[] = [];

  const uciHistory = Array.isArray(history) ? history.join(',') : history;
  const hasHistory = uciHistory && uciHistory.length > 0;

  // Lichess masters integration — the sole source of opening theory context.
  // When `history` is non-empty, the play-parameter endpoint is queried; when
  // it's empty (game started from a consultation FEN), the FEN endpoint is
  // queried instead so the LLM still gets opening context (e.g. Caro-Kann).
  try {
    if (hasHistory || candidates.length > 0) {
      let masterMoves: LichessMove[] | null = null;
      if (hasHistory) {
        const getMoves = deps.getMasterMoves ?? getMasterOpeningMoves;
        masterMoves = await getMoves(uciHistory);
      } else {
        const getMovesByFen = deps.getMasterMovesByFen ?? getMasterOpeningMovesByFen;
        masterMoves = await getMovesByFen(fen);
      }
      if (masterMoves && masterMoves.length > 0) {
        for (const m of masterMoves) {
          // Surface the Lichess opening name (e.g. "Caro-Kann Defense", eco
          // B12) to the LLM via the prompt's "Opening Theory Reference"
          // section. `move` is SAN so the LLM can match it against the
          // candidate list (also rendered in SAN); `from`/`to` are parsed
          // from UCI so the client's preferred from/to branch is valid too.
          masterOpeningContext.push({
            move: m.san,
            san: m.san,
            theoryCount: m.total,
            averageRating: m.averageRating,
            opening: m.opening,
            name: m.opening?.name ?? 'Master continuation',
            description: `${m.total} master games (avg rating ${m.averageRating})`,
          });
          const exists = processedCandidates.find((c) => c.move === m.san);
          if (!exists) {
            processedCandidates.push({
              move: m.san,
              from: m.uci.slice(0, 2),
              to: m.uci.slice(2, 4),
              score: `${m.total} games (Masters)`,
              depth: 0,
            });
          }
        }
      }
    }
  } catch (e) {
    console.error('Lichess integration failed:', e);
  }

  if (!processedCandidates || processedCandidates.length === 0) {
    return { status: 'no-candidates', statusCode: 400, error: 'No candidate moves provided', candidateCount: 0 };
  }

  // Enrich every candidate with its resulting position / capture / check
  // metadata so the LLM can read exactly what each move does instead of
  // mentally applying it to the ASCII board (which produced hallucinated
  // pieces in its commentary).
  enrichCandidates(fen, processedCandidates);

  // Build context + prompt. The prompt renders master entries through the
  // same "Opening Theory Reference" section, so opening names from Lichess
  // (e.g. "Caro-Kann Defense") reach the LLM alongside the candidate list.
  const boardMap = generateAsciiBoard(fen);
  const semanticState = generateSemanticState(fen);
  const systemPrompt = SYSTEM_PROMPTS.moveSelection(
    persona,
    boardMap,
    semanticState,
    fen,
    processedCandidates,
    masterOpeningContext,
    sessionGoal ?? null,
  );

  const llmMessages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...messages,
    { role: 'user', content: 'What move should we make now?' },
  ];

  // Call the LLM.
  let llmResponse;
  try {
    llmResponse = await deps.fetchLLM(systemPrompt, llmMessages);
  } catch (e) {
    return {
      status: 'llm-error',
      statusCode: 500,
      error: e instanceof Error ? e.message : 'LLM fetch failed',
      candidateCount: processedCandidates.length,
    };
  }

  if (!llmResponse.ok) {
    const errorText = await llmResponse.text();
    return {
      status: 'llm-error',
      statusCode: 500,
      error: `LLM API failed with status ${llmResponse.status}: ${errorText}`,
      candidateCount: processedCandidates.length,
    };
  }

  const llmData = await llmResponse.json();
  if (!llmData.choices || llmData.choices.length === 0) {
    return { status: 'llm-error', statusCode: 500, error: 'Invalid LLM response', candidateCount: processedCandidates.length };
  }

  let content = llmData.choices[0].message.content;
  content = content.replace(/```json\n?/, '').replace(/```$/, '').trim();

  let result: { selectedMoveIndex?: number; commentary?: string };
  try {
    result = JSON.parse(content);
  } catch {
    return { status: 'llm-error', statusCode: 500, error: 'LLM returned invalid JSON', candidateCount: processedCandidates.length };
  }

  if (!result || typeof result.selectedMoveIndex !== 'number') {
    return {
      status: 'bad-index',
      statusCode: 422,
      error: 'LLM response missing selectedMoveIndex',
      llmResponse: content,
      candidateCount: processedCandidates.length,
    };
  }

  const selectedIndex = result.selectedMoveIndex - 1;
  if (selectedIndex < 0 || selectedIndex >= processedCandidates.length) {
    return {
      status: 'bad-index',
      statusCode: 422,
      error: `LLM returned out-of-range selectedMoveIndex ${result.selectedMoveIndex} (valid: 1..${processedCandidates.length})`,
      llmResponse: content,
      candidateCount: processedCandidates.length,
    };
  }

  const chosen = processedCandidates[selectedIndex];
  return {
    status: 'ok',
    statusCode: 200,
    move: { from: chosen.from, to: chosen.to, promotion: 'q', san: chosen.move },
    commentary: result.commentary,
    candidateCount: processedCandidates.length,
  };
}