# Architecture Document: Player 2

## System Overview
Player 2 is an AI-powered chess coaching application designed to guide users through specific chess openings and strategic goals using a hybrid approach of engine candidates and LLM decision-making.

## Core Components

### 1. AI Move Selection Pipeline
The move selection process follows a strict hierarchy to ensure educational goals take priority over optimal engine play:
`Session Goal` $\rightarrow$ `Lichess Masters Theory` $\rightarrow$ `Stockfish Multi-PV Candidates` $\rightarrow$ `LLM Selection` $\rightarrow$ `Final Move`.

- **Lichess Masters Database** (`src/lib/services/lichess.ts`): the **sole source of opening theory** in the move pipeline. Fetches statistically most-played moves by masters for the current position, merges them into the candidate list (in SAN, with `from`/`to` parsed from UCI so the client's preferred from/to branch is valid), and surfaces the opening name (e.g. "Caro-Kann Defense") + game counts to the LLM via the prompt's "Opening Theory Reference" section. `getMasterOpeningMoves(play)` uses the non-auth-gated UCI move-history parameter; `getMasterMovesByFen(fen)` uses the auth-gated FEN parameter for consultation-FEN games where chess.js history is empty. The hand-authored opening tree that previously lived in `src/lib/openingBook.ts` is **retired** (see `OPENING_NAMES` in the consultation finder for the surviving name-only registry).
- **Stockfish**: Generates a list of legal candidate moves with evaluation scores via the `chess-api.com` WebSocket (in `src/hooks/useChessGame.ts` `makeAIMove`).
- **LLM**: Any OpenAI-compatible chat completions endpoint (configured via `LLM_ENDPOINT` / `LLM_MODEL` env vars — both required, no default). Receives the context and selects the move index based on the session objective. The `/api/move` route enforces index bounds and returns 422 on out-of-range or missing indices (no silent fallback).

### 2. Prompting Strategy
To prevent LLM hallucinations (invented pieces, "knight sac" misreads, fabricated squares) the system gives the LLM a structured, grounded view of the position rather than a raw FEN string:
- **Board + semantic state everywhere**: both `/api/move` (move pipeline) and `/api/chat` (in-game coach commentary) render `generateAsciiBoard(fen)` + `generateSemanticState(fen)` into the system prompt. The in-game chat branch previously sent only `Current FEN: <raw string>` — that was the documented source of the "bishop on f5" hallucination in coach commentary.
- **Candidate enrichment**: `movePipeline.ts#enrichCandidates` applies each candidate to a throwaway `Chess(fen)` and records the resulting FEN, captured piece (full name via `PIECE_NAMES`), and check/mate flags. The prompt renders `Nf5 (Score: …) — captures knight, check` plus the resulting FEN, so the LLM reads exactly what each move does instead of mentally applying it to the ASCII board.
- **GROUNDING RULE**: prompts instruct the LLM that any piece it references must be visible on the ASCII board (or the candidate's resulting FEN); if a piece isn't on a square it is not there.
- **Phase-aware opening override**: the opening-name override ("if goal is Caro-Kann, pick c6") only fires while `State phase is still "opening"`; past opening the LLM picks the strongest candidate so transposed-out-of-book positions don't produce forced theory moves that read as sacrifices.
- **Score format documented**: scores are centipawns from White's perspective (mate if contains 'M'), "0.0 (fallback)" means no engine eval, and sign convention on Black's turn is spelled out.
- **Strict index bounds**: the `/api/move` route returns 422 on out-of-range or missing `selectedMoveIndex` (no silent fallback).
- **Externalized prompts**: prompts live in `src/lib/prompts/index.ts` for manual tweaking without code changes.

### 3. Board Representation
- **ASCII Board** (`generateAsciiBoard`): Converts FEN strings into an ASCII grid for LLM spatial awareness.
- **Semantic State** (`generateSemanticState`): Derives real game phase (opening/middlegame/endgame via move number + major-piece count), material balance (P=1/N=3/B=3/R=5/Q=9 with per-piece diff detail), turn, and piece counts from the FEN. Both live in `src/lib/utils/board.ts`.

## Component Architecture (post-Phase 5 decomposition)
```
src/components/
  ChessGame.tsx      # thin orchestrator (135 lines): owns shared refs, wires hooks
  Board.tsx          # chessboard wrapper, captured pieces, status pill
  ChatPanel.tsx      # message list + input
  MoveHistory.tsx    # paired move list
  AuthBadge.tsx      # login/logout UI
src/hooks/
  useAuth.ts             # session subscription, login, logout
  useChessGame.ts        # board state, AI move loop, board init (211 lines)
  useCoachChat.ts        # chat, consultation phase, /api/chat (209 lines)
  useGamePersistence.ts  # gameId/opponent, saveGameMove, createGame, restoreGame (237 lines)
src/lib/utils/
  chess.ts          # getPieceImage, processFen, computeCapturedPieces
  boardInput.ts     # handleChessInput (cm-chessboard move-input handler)
  board.ts          # generateAsciiBoard, generateSemanticState
```

**Cross-hook wiring:** the orchestrator owns the shared refs (`chessGameRef`, `boardInstanceRef`, `boardRef`, `sessionGoalRef`). Three latest-callback refs break the circular call-order dependency: `setChatMessagesRef` (let `useChessGame.makeAIMove` append AI commentary), `setIsTypingRef` (let `useChessGame.makeAIMove` toggle the "Coach is thinking..." indicator during AI move calculation), and `applyRestoredStateRef` (let `useGamePersistence`'s restore effect sync the other hooks' UI state after FEN load).

## Tech Stack
- **Frontend/Backend**: Next.js (App Router), TypeScript, Tailwind CSS.
- **Database**: Supabase (PostgreSQL).
- **Chess Logic**: `chess.js`, `cm-chessboard` (board UI).
- **Testing**: Vitest (unit/component/scenario, with JSDOM + Testing Library + jest-dom) + Playwright E2E (opt-in, `npm run test:e2e`, against local Supabase). See `ENGINEERING_PLAN.md` Phase 3 for the full harness.

## Key Workflows
- **Goal Alignment**: If a user sets a goal (e.g., "Caro-Kann"), the Lichess masters explorer returns the opening's main-line moves with the opening's name attached (e.g. `c6 is the move for Caro-Kann Defense (19000 master games)`). The LLM matches the goal name against that theory reference, finds the matching move in the candidate list, and selects the index. The hand-authored opening book that previously provided this lookup is retired (see `OPENING_NAMES` for the consultation-only survivor).
- **Consultation Phase**: Before a game starts, the user chats with the coach to set a goal. The coach can suggest a FEN (`SET_FEN:`) or transition to play (`TRANSITION_TO_GAME`).
- **Game Persistence**: Moves, chat, and FEN are persisted to Supabase. On reload, the game is restored by loading `game.current_fen` directly (not replaying SANs — consultation-FEN games can't be replayed from the standard starting position).

## LLM Token Tracking
- Every LLM call in `/api/move` and `/api/chat` (consultation + game-chat paths) parses the OpenAI-compatible `usage` object from the response and inserts a row into `public.llm_usage` via the service role (RLS bypass, fire-and-forget).
- `llm_usage` columns: `route` (`/api/move` | `/api/chat`), `model`, `prompt_tokens`, `completion_tokens`, `total_tokens`, optional `game_id` / `user_id`, `created_at`.
- `src/lib/llm/usage.ts#logLLMUsage` no-ops when `SUPABASE_SERVICE_ROLE_KEY` is unset, so unit tests pass without wiring.
- **Stats script**: `npm run usage:stats [-- --since=24h|7d|all]` queries PostgREST with the service key and prints per-route / per-game / per-turn (AI-move) averages, top-5 games, and per-model breakdown when more than one model has been used. Used to spot which prompts to trim to keep Cerebras token spend in check.
