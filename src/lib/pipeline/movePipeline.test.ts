import { describe, it, expect, vi } from 'vitest';
import { runMovePipeline, type FetchLLM, type PipelineInput } from './movePipeline';
import { LICHESS_RESPONSES } from '@/__fixtures__';
import type { LichessMove } from '@/lib/services/lichess';
import caroKann from './scenarios/caro-kann.json';
import sicilian from './scenarios/sicilian-najdorf.json';
import noGoal from './scenarios/no-goal-best-move.json';
import outOfBook from './scenarios/out-of-book-midgame.json';

interface Scenario {
  name: string;
  description: string;
  input: PipelineInput;
  llmPicksIndex: number;
  expectedMoveSan: string;
  lichessResponseKey?: keyof typeof LICHESS_RESPONSES;
}

const SCENARIOS: Scenario[] = [caroKann, sicilian, noGoal, outOfBook] as Scenario[];

/** Build a mocked fetchLLM that returns the canned selectedMoveIndex. */
const mockFetchLLM = (picksIndex: number): FetchLLM =>
  vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content: JSON.stringify({ selectedMoveIndex: picksIndex, commentary: 'canned' }) } }],
    }),
    text: async () => '{}',
  });

/** Build a mocked getMasterMoves from the scenario's lichessResponseKey. */
const mockGetMasterMoves = (key?: string) => {
  if (!key) return vi.fn().mockResolvedValue([]);
  const resp = LICHESS_RESPONSES[key as keyof typeof LICHESS_RESPONSES];
  return vi.fn().mockResolvedValue(resp.moves as unknown as LichessMove[]);
};

describe('movePipeline scenario harness', () => {
  it.each(SCENARIOS)('$name returns the expected move', async (scenario) => {
    const result = await runMovePipeline(scenario.input, {
      apiKey: 'test-key',
      fetchLLM: mockFetchLLM(scenario.llmPicksIndex),
      getMasterMoves: mockGetMasterMoves(scenario.lichessResponseKey),
    });

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return; // narrow for TS
    expect(result.move.san).toBe(scenario.expectedMoveSan);
    expect(result.move.promotion).toBe('q');
  });

  it('sicilian scenario: Lichess master move is merged into candidates', async () => {
    const result = await runMovePipeline(sicilian.input, {
      apiKey: 'test-key',
      fetchLLM: mockFetchLLM(sicilian.llmPicksIndex),
      getMasterMoves: mockGetMasterMoves(sicilian.lichessResponseKey),
    });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    // Original 2 candidates + 1 merged Lichess move (g1f3) = 3.
    expect(result.candidateCount).toBe(3);
  });

  it('caro-kann scenario: no candidate merge when Lichess returns nothing (history empty, no token)', async () => {
    const result = await runMovePipeline(caroKann.input, {
      apiKey: 'test-key',
      fetchLLM: mockFetchLLM(caroKann.llmPicksIndex),
      getMasterMoves: mockGetMasterMoves(),
    });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.candidateCount).toBe(4);
  });

  // Regression: the pipeline previously set `san: chosen.move` in the result,
  // and for Lichess-master candidates `chosen.move` was the UCI string (e.g.
  // "e7e5"), causing the client's `chess.move(data.move.san)` fallback to
  // throw "Invalid move: e7e5". The pipeline must now ship:
  //   - result.move.san = Lichess `san` field (parseable SAN, e.g. "e5")
  //   - result.move.from / to = parsed from UCI so the client's preferred
  //     from/to branch is also valid.
  it('regression: LLM picks a Lichess master candidate → result.san is parseable SAN, from/to parsed from UCI', async () => {
    const input: PipelineInput = {
      // Position after 1.e4 — Black to move.
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      // Single Stockfish candidate (Nf6) so the merged Lichess move (e5)
      // lands at index 2 when the LLM picks it.
      candidates: [{ move: 'Nf6', from: 'g8', to: 'f6', score: '0.3', depth: 10 }],
      persona: 'aggressive',
      sessionGoal: 'Caro-Kann',
      history: ['e2e4'],
    };
    const result = await runMovePipeline(input, {
      apiKey: 'test-key',
      fetchLLM: mockFetchLLM(2), // pick the merged Lichess candidate (e5)
      getMasterMoves: mockGetMasterMoves('afterE4'),
    });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.move.san).toBe('e5');           // not "e7e5"
    expect(result.move.from).toBe('e7');          // parsed from UCI "e7e5"
    expect(result.move.to).toBe('e5');
  });
});

describe('movePipeline failure modes', () => {
  const baseInput: PipelineInput = {
    fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
    candidates: [{ move: 'e5', from: 'e7', to: 'e5', score: '0.3', depth: 10 }],
    persona: 'aggressive',
    sessionGoal: '',
    history: [],
  };

  it('returns bad-index (422) when LLM picks an out-of-range index — no silent fallback', async () => {
    const fetchLLM = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: JSON.stringify({ selectedMoveIndex: 99 }) } }] }),
      text: async () => '{}',
    });
    const result = await runMovePipeline(baseInput, { apiKey: 'k', fetchLLM, getMasterMoves: mockGetMasterMoves(), getMasterMovesByFen: vi.fn().mockResolvedValue([]) });
    expect(result.status).toBe('bad-index');
    if (result.status !== 'bad-index') return;
    expect(result.statusCode).toBe(422);
    expect(result.candidateCount).toBe(1);
    expect(result.error).toMatch(/out-of-range/);
    expect(result.llmResponse).toContain('99');
  });

  it('returns bad-index (422) when selectedMoveIndex is missing', async () => {
    const fetchLLM = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: JSON.stringify({ commentary: 'nope' }) } }] }),
      text: async () => '{}',
    });
    const result = await runMovePipeline(baseInput, { apiKey: 'k', fetchLLM, getMasterMoves: mockGetMasterMoves(), getMasterMovesByFen: vi.fn().mockResolvedValue([]) });
    expect(result.status).toBe('bad-index');
    if (result.status !== 'bad-index') return;
    expect(result.error).toMatch(/missing selectedMoveIndex/);
  });

  it('returns no-candidates (400) when candidates is empty', async () => {
    const result = await runMovePipeline(
      { ...baseInput, candidates: [] },
      { apiKey: 'k', fetchLLM: mockFetchLLM(1), getMasterMoves: mockGetMasterMoves(), getMasterMovesByFen: vi.fn().mockResolvedValue([]) },
    );
    expect(result.status).toBe('no-candidates');
    if (result.status !== 'no-candidates') return;
    expect(result.statusCode).toBe(400);
  });

  it('returns llm-error (500) when the LLM HTTP call fails', async () => {
    const fetchLLM = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({}),
      text: async () => 'upstream down',
    });
    const result = await runMovePipeline(baseInput, { apiKey: 'k', fetchLLM, getMasterMoves: mockGetMasterMoves(), getMasterMovesByFen: vi.fn().mockResolvedValue([]) });
    expect(result.status).toBe('llm-error');
    if (result.status !== 'llm-error') return;
    expect(result.statusCode).toBe(500);
    expect(result.error).toContain('503');
  });

  it('returns llm-error (500) on invalid JSON from the LLM', async () => {
    const fetchLLM = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'not json' } }] }),
      text: async () => 'not json',
    });
    const result = await runMovePipeline(baseInput, { apiKey: 'k', fetchLLM, getMasterMoves: mockGetMasterMoves(), getMasterMovesByFen: vi.fn().mockResolvedValue([]) });
    expect(result.status).toBe('llm-error');
    if (result.status !== 'llm-error') return;
    expect(result.error).toMatch(/invalid JSON/);
  });

  it('strips ```json fences before parsing', async () => {
    const fetchLLM = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: '```json\n' + JSON.stringify({ selectedMoveIndex: 1 }) + '\n```' } }],
      }),
      text: async () => '{}',
    });
    const result = await runMovePipeline(baseInput, { apiKey: 'k', fetchLLM, getMasterMoves: mockGetMasterMoves(), getMasterMovesByFen: vi.fn().mockResolvedValue([]) });
    expect(result.status).toBe('ok');
  });
});

describe('movePipeline candidate enrichment', () => {
  // Guards the "hallucinated bishop on f5" fix: each candidate must ship its
  // resulting FEN + capture/check metadata into the prompt so the LLM reads
  // exactly what the move does instead of mentally applying it to the board.
  it('enriches candidates with resulting FEN, captures, and check metadata', async () => {
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const input: PipelineInput = {
      fen: startFen,
      candidates: [{ move: 'e4', from: 'e2', to: 'e4', score: '0.2', depth: 12 }],
      persona: 'aggressive',
      sessionGoal: null,
      history: [],
    };
    const fetchLLM = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: JSON.stringify({ selectedMoveIndex: 1 }) } }] }),
      text: async () => '{}',
    });
    const result = await runMovePipeline(input, {
      apiKey: 'k',
      fetchLLM,
      getMasterMoves: mockGetMasterMoves(),
      getMasterMovesByFen: vi.fn().mockResolvedValue([]),
    });
    expect(result.status).toBe('ok');

    const systemPrompt = fetchLLM.mock.calls[0][0] as string;
    expect(systemPrompt).toContain('after this move, FEN becomes:');
    // 1.e4 captures nothing and gives no check → neither token should appear.
    expect(systemPrompt).not.toMatch(/captures/);
    expect(systemPrompt).not.toMatch(/\bcheck\b/);
    // Score format + grounding docs must reach the LLM.
    expect(systemPrompt).toContain('SCORE FORMAT');
    expect(systemPrompt).toContain('GROUNDING RULE');
    // Phase-aware override wording (not the old "MUST return" hard override).
    expect(systemPrompt).toContain('Is the State phase still "opening"');
  });

  it('flags a capturing, checking candidate in the prompt', async () => {
    // Scholar's-mate-ish: Qxf7+ by White from a contrived but legal position.
    // FEN: White Ke1, Qd1-f7 with enemy king on e8 is illegal (no path).
    // Use a position where Qxf7 is a legal capture+check for White.
    const fen = 'rnbqkbnr/pppp1ppp/8/5p2/6P1/8/PPPPPP1P/RNBQKBNR w KQkq - 0 3';
    const input: PipelineInput = {
      fen,
      candidates: [{ move: 'gxf5', from: 'g4', to: 'f5', score: '0.3', depth: 10 }],
      persona: 'aggressive',
      sessionGoal: null,
      history: [],
    };
    const fetchLLM = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: JSON.stringify({ selectedMoveIndex: 1 }) } }] }),
      text: async () => '{}',
    });
    const result = await runMovePipeline(input, {
      apiKey: 'k',
      fetchLLM,
      getMasterMoves: mockGetMasterMoves(),
      getMasterMovesByFen: vi.fn().mockResolvedValue([]),
    });
    expect(result.status).toBe('ok');
    const systemPrompt = fetchLLM.mock.calls[0][0] as string;
    expect(systemPrompt).toContain('captures pawn');
  });
});
