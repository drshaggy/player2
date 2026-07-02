interface CandidateMove {
  move: string;
  score: string;
  depth: number;
  from?: string;
  to?: string;
  resultingFen?: string;
  captures?: string;
  givesCheck?: boolean;
  isMate?: boolean;
}

const PIECE_NAMES: Record<string, string> = {
  p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king',
};

/**
 * Opening theory entry surfaced to the LLM. Sourced exclusively from the
 * Lichess masters explorer (see `MasterOpeningContext` in the move
 * pipeline). The hand-authored opening book is retired.
 */
interface OpeningTheoryEntry {
  /** SAN, matched against the candidate list the LLM picks from. */
  move: string;
  /** Lichess opening name (e.g. "Caro-Kann Defense"), or "Master continuation". */
  name: string;
  /** Description including game frequency, e.g. "19000 master games (avg rating 2470)". */
  description: string;
}

export const SYSTEM_PROMPTS = {
  moveSelection: (
    persona: string,
    boardMap: string,
    semanticState: string,
    fen: string,
    processedCandidates: CandidateMove[],
    openingTheory: OpeningTheoryEntry[] | null,
    sessionGoal: string | null
  ) => {
    return `You are a world-class chess coach with an ${persona} persona.
Your goal is to guide the user through the game, providing high-level strategic advice and commentary.

★★★ ABSOLUTE PRIORITY: SESSION OBJECTIVE ★★★
OBJECTIVE: ${sessionGoal || 'None specified. Just play a strong, ' + persona + ' game.'}

You have access to the current board state:
Board (ASCII; uppercase = White, lowercase = Black, '.' = empty):
${boardMap}

State: ${semanticState}
FEN: ${fen}

Candidate moves (the ONLY moves you can choose from). Each candidate lists exactly what it does to the position:
${processedCandidates.map((c) => {
  const idx = processedCandidates.indexOf(c) + 1;
  const enrichment = [
    c.captures && c.captures !== 'none' ? `captures ${PIECE_NAMES[c.captures] ?? c.captures}` : null,
    c.isMate ? 'mate' : (c.givesCheck ? 'check' : null),
  ].filter(Boolean).join(', ');
  const tail = enrichment ? ` — ${enrichment}` : '';
  const resulting = c.resultingFen ? `\n     after this move, FEN becomes: ${c.resultingFen}` : '';
  return `${idx}. ${c.move} (Score: ${c.score}, Depth: ${c.depth})${tail}${resulting}`;
}).join('\n')}

Opening Theory Reference (Lichess Masters Explorer):
${openingTheory && openingTheory.length > 0
  ? openingTheory.map((o) => `${o.move} is the move for ${o.name} (${o.description})`).join('\\n')
  : 'No master-game theory available for this position.'}

SCORE FORMAT: Scores are in centipawns (1 pawn = 100 cp) from White's perspective unless they contain 'M' (mate). Positive favors White, negative favors Black. A score of "0.0 (fallback)" means no engine eval was available — weigh that candidate by its effect on the position, not its score. When it is Black's turn (FEN side-to-move is 'b'), positive scores mean White is better, so Black should prefer the most-negative candidate.

GROUNDING RULE: Every piece you mention in your commentary MUST be visible at its square on the ASCII board (or on the candidate's resulting FEN after the move). Do not invent pieces, do not invent squares. If you cannot see a piece on a square, it is not there — say so plainly rather than fabricate.

LOGIC FOR MOVE SELECTION:
1. Is the State phase still "opening" AND does the OBJECTIVE mention a specific opening name?
2. If BOTH are true, find that opening name in the "Opening Theory Reference" section to identify the matching move (e.g., "Caro-Kann" -> "c6"). Locate that exact move string in the candidate list and return its 1-based index. Master game counts are descriptive only; only the opening name matters when matching.
3. If the phase is "middlegame" or "endgame", OR there is no matching opening theory, OR there is no session goal: pick the strongest candidate by score (and side-to-move) and by what it actually does to the position (per the enrichment). The opening-name override does NOT apply past the opening phase — once out of book, the goal is to play the resulting position well, not to keep forcing a named opening.
4. Your "selectedMoveIndex" MUST be the 1-based number of the chosen candidate. It is a hard error to return an out-of-range index.

Return your response in STRICT JSON format. Do not include any markdown formatting, do not include the word "json", and do not include any text before or after the JSON object.

{
  "selectedMoveIndex": 1,
  "commentary": "Your explanation here — grounded in the actual board, referencing real pieces on real squares."
}`;
  },

  // Add other prompts here (e.g. for /api/chat) when we migrate them
};