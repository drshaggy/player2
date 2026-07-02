import { Chess, type Move } from 'chess.js';
import { getMasterOpeningMoves, type LichessMove } from '@/lib/services/lichess';

export type OpeningSpine = {
  name: string;
  sans: string[];
};

export type LinePosition = {
  /** Human-readable label, e.g. "Start of opening" or "After move 4 (Black's reply)". */
  label: string;
  /** Full 6-field FEN, side-to-move guaranteed 'w'. */
  fen: string;
  /** SAN moves from the standard starting position to this position.
   *  Lets the client replay the game so chess.js history is populated. */
  line: string[];
  /** Game count for the move that led here (undefined for the start position). */
  games?: number;
};

export type PopularLine = {
  /** The detected opening's name (from the registry). */
  openingName: string;
  /** White-to-move positions along the most popular master line, shallowest first.
   *  [0] is the start of the opening (spine tip); each later entry is one
   *  Black reply deeper into the line. */
  positions: LinePosition[];
};

/**
 * Flat registry of named openings → seed SAN path from the start position.
 *
 * This is NOT an opening theory "book" (no continuations, no in-game move
 * selection). It exists only so the consultation flow can:
 *   1. detect when the user mentions an opening by free-text name
 *      ("caro kann", "italian game"), and
 *   2. seed the Lichess masters explorer with the seed moves needed to reach
 *      the opening's defining position.
 *
 * Once a spine is matched, `findPopularLine` walks Lichess alone — this
 * registry contributes no further moves. The seed paths are intentionally
 * short (just enough to reach the opening's defining pawn structure / piece
 * placement); Lichess provides the continuation line.
 *
 * The full opening tree previously lived in `src/lib/openingBook.ts`; that
 * module is removed and all in-game opening context now comes from Lichess.
 */
const OPENING_NAMES: readonly OpeningSpine[] = [
  { name: "King's Pawn Opening",       sans: ['e4'] },
  { name: 'Open Game',                  sans: ['e4', 'e5'] },
  { name: "King's Knight Opening",     sans: ['e4', 'e5', 'Nf3'] },
  { name: 'Common response',            sans: ['e4', 'e5', 'Nf3', 'Nc6'] },
  { name: 'Ruy Lopez',                  sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'] },
  { name: 'Morphy Defense',             sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'] },
  { name: 'Berlin Defense',             sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6'] },
  { name: 'Italian Game',               sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'] },
  { name: 'Giuoco Piano',               sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'] },
  { name: 'Two Knights Defense',        sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'] },
  { name: 'Sicilian Defense',           sans: ['e4', 'c5'] },
  { name: 'Open Sicilian',              sans: ['e4', 'c5', 'Nf3'] },
  { name: 'Najdorf/Dragon setup',       sans: ['e4', 'c5', 'Nf3', 'd6'] },
  { name: 'Classical Sicilian',         sans: ['e4', 'c5', 'Nf3', 'Nc6'] },
  { name: 'Caro-Kann Defense',          sans: ['e4', 'c6'] },
  { name: 'Main Line',                  sans: ['e4', 'c6', 'd4'] },
  { name: 'Caro-Kann Response',         sans: ['e4', 'c6', 'd4', 'd5'] },
  { name: "Queen's Pawn Opening",      sans: ['d4'] },
  { name: 'Indian Defenses',            sans: ['d4', 'Nf6'] },
  { name: 'Main line',                  sans: ['d4', 'Nf6', 'c4'] },
  { name: 'Nimzo-Indian setup',         sans: ['d4', 'Nf6', 'c4', 'e6'] },
  { name: "King's Indian Defense",     sans: ['d4', 'Nf6', 'c4', 'g6'] },
  { name: 'Closed Game',                sans: ['d4', 'd5'] },
  { name: "Queen's Gambit",             sans: ['d4', 'd5', 'c4'] },
  { name: "Queen's Gambit Declined",    sans: ['d4', 'd5', 'c4', 'e6'] },
  { name: 'Slav Defense',               sans: ['d4', 'd5', 'c4', 'c6'] },
];

// Trailing category words stripped from an opening name to derive its
// distinctive "head" (e.g. "Caro-Kann Defense" -> "Caro-Kann"). Used so a
// partial mention like "play caro kann" (without the word "Defense") still
// matches.
const CATEGORY_STOPWORDS = new Set([
  'defense', 'opening', 'game', 'gambit', 'setup', 'line', 'response',
  'declined', 'accepted',
]);

// Single-word heads that are too generic to match on their own (they'd fire
// on unrelated messages). A node whose only head key is one of these must be
// matched via its full name instead.
const GENERIC_SINGLE_WORDS = new Set([
  'open', 'main', 'common', 'closed', 'line', 'response', 'setup',
  'game', 'gambit', 'defense', 'opening',
]);

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function headKeys(name: string): string[] {
  // "/" separates alternatives (e.g. "Najdorf/Dragon setup").
  const alts = name.split('/').map(s => s.trim()).filter(Boolean);
  const keys: string[] = [];
  for (const alt of alts) {
    const tokens = alt.toLowerCase().split(/\s+/);
    while (tokens.length > 1 && CATEGORY_STOPWORDS.has(tokens[tokens.length - 1])) {
      tokens.pop();
    }
    const head = normalize(tokens.join(' '));
    if (head && !GENERIC_SINGLE_WORDS.has(head)) {
      keys.push(head);
    }
  }
  return keys;
}

function keysForName(name: string): string[] {
  const keys = new Set<string>();
  const full = normalize(name);
  if (full) keys.add(full);
  for (const h of headKeys(name)) keys.add(h);
  return [...keys];
}

/**
 * Detects whether the user's consultation message mentions a known opening
 * from the name registry, and returns the SAN path ("spine") from the start
 * position to that opening's defining position.
 *
 * Matching is deliberately fuzzy: the full normalized name is tried first
 * (e.g. "sicilian defense"), then a "head" with category words stripped so
 * "caro kann" matches "Caro-Kann Defense". The longest matched key wins,
 * ties broken by the deepest spine (e.g. "Caro-Kann Response" at 4 plies
 * beats "Caro-Kann Defense" at 2 plies when both match "caro-kann" — deeper
 * is closer to the user's requested "middle game").
 */
export function detectMentionedOpening(message: string): OpeningSpine | null {
  const msg = normalize(message);
  if (!msg) return null;

  let best: { spine: OpeningSpine; matchedKeyLen: number } | null = null;
  for (const spine of OPENING_NAMES) {
    const keys = keysForName(spine.name);
    for (const key of keys) {
      if (msg.includes(key)) {
        const better =
          !best ||
          key.length > best.matchedKeyLen ||
          (key.length === best.matchedKeyLen && spine.sans.length > best.spine.sans.length);
        if (better) best = { spine, matchedKeyLen: key.length };
      }
    }
  }
  return best ? best.spine : null;
}

function toUci(mv: Move): string {
  return mv.from + mv.to + (mv.promotion ? mv.promotion : '');
}

export type FindPopularLineDeps = {
  getMasterMoves?: typeof getMasterOpeningMoves;
  maxPlies?: number;
  minGames?: number;
};

/**
 * Builds a menu of White-to-move positions along the most popular master
 * line for the given opening spine, so the LLM (not this module) can decide
 * how deep to start based on the player's phrasing.
 *
 * The spine is played from the start position; the resulting tip is the
 * "start of opening" position (enforced White-to-move). Then the Lichess
 * masters explorer is queried repeatedly, following the top move by total
 * game count until the line peters out (<minGames), the explorer returns no
 * moves, or maxPlies plies have been followed. After each Black reply the
 * position is again White-to-move and is added to the menu as a deeper
 * starting point.
 *
 * Returns null if the spine is invalid. If Lichess is unavailable, the menu
 * contains just the start-of-opening position.
 */
export async function findPopularLine(
  spine: OpeningSpine,
  deps: FindPopularLineDeps = {},
): Promise<PopularLine | null> {
  const {
    getMasterMoves = getMasterOpeningMoves,
    maxPlies = 14,
    minGames = 20,
  } = deps;

  const game = new Chess();
  const uci: string[] = [];
  const spineSans: string[] = [];
  for (const san of spine.sans) {
    let mv: Move;
    try {
      mv = game.move(san);
    } catch {
      return null;
    }
    uci.push(toUci(mv));
    spineSans.push(san);
  }

  const positions: LinePosition[] = [];

  // Spine tip. If it's Black to move, drop back plies until White to move.
  // (Most book spines already end on White to move, but be defensive.)
  let trim = 0;
  while (game.fen().split(' ')[1] === 'b' && spineSans.length - trim > 0) {
    game.undo();
    trim++;
  }
  if (game.fen().split(' ')[1] !== 'w') return null;
  const tipSans = spineSans.slice(0, spineSans.length - trim);
  positions.push({ label: 'Start of opening', fen: game.fen(), line: tipSans });

  // Continue from the tip and follow the popular line, recording a
  // White-to-move position after each Black reply.
  let followed = 0;
  let moveNumber = spine.sans.length;
  let lineSans = [...tipSans];
  while (followed < maxPlies) {
    const playParam = uci.join(',');
    const moves: LichessMove[] = await getMasterMoves(playParam, 5);
    if (moves.length === 0) break;
    const top = [...moves].sort((a, b) => b.total - a.total)[0];
    if (top.total < minGames) break;
    let mv: Move;
    try {
      mv = game.move(top.san);
    } catch {
      break;
    }
    uci.push(toUci(mv));
    moveNumber++;
    followed++;
    lineSans = [...lineSans, top.san];

    // After White's move it's Black to move (not playable). After Black's
    // reply it's White to move again — record that as a deeper option.
    if (game.fen().split(' ')[1] === 'w') {
      positions.push({
        label: `After move ${moveNumber} (Black's reply)`,
        fen: game.fen(),
        line: [...lineSans],
        games: top.total,
      });
    }
  }

  return { openingName: spine.name, positions };
}