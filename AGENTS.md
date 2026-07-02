# Project Instructions: Player 2

## Documentation
- **AGENTS.md** - Update this file with commands and rules specific to this project
- **ARCHITECTURE.md**
- **ENGINEERING_PLAN.md** - Architecture, testing harness, and deployment strategy (Phases 1-5 complete)
- **DYNAMIC_FEN_PLAN.md**
- **ENGINE_SAAS_PLAN.md** - Plan (not yet implemented) for moving Stockfish off the public chess-api.com WebSocket onto a self-hosted worker on percy.network, plus free/paid SaaS gating. Covers engine-worker/, /api/engine, /api/games, plan column on profiles, and RLS backstop.
- **MVP_ROADMAP.md** - Full-repo MVP SaaS review (2026-07-02) + phased, agent-executable roadmap to launch. Findings F1–F14 (P0 security holes → P2 polish), Phases 0–4 with per-task acceptance criteria and checkboxes. Check boxes off as tasks complete; Phase 1 defers to ENGINE_SAAS_PLAN.md as its spec.
- **GTM_PLAN.md** - Go-to-market plan (2026-07-02): positioning, $8/mo pricing, measured unit economics (~2¢ LLM cost/game), phased cost budget (~$1/mo beta → ~$60/mo launched), Cerebras provider decision (gpt-oss-120b + OpenRouter hedge), launch channels, metrics/kill criteria. Business decisions live here; build tasks live in MVP_ROADMAP.md.
- **Update all Docs**  - When asked to update all docs, all .md files
- Add new md files to this list so you know to read them

## Project Setup
- **Project Path**: `/Users/connor/Repos/cerebras-hackathon/player2`
- **Tech Stack**: Next.js (App Router), TypeScript, Tailwind CSS, Supabase.
- **Key Libraries**: 
  - `chess.js`: Handles chess game logic, move validation, and FEN/PGN generation.
  - `cm-chessboard`: Provides the visual chessboard UI. Lacks official types — `src/types/cm-chessboard.d.ts` is a shim.

## Development Commands
- **Run Development Server**: `npm run dev`
- **Build Project**: `npm run build`
- **Run Tests**: `npm run test`
- **Watch Tests**: `npm run test:watch`
- **Run Scenario Tests (move pipeline)**: `npm run test:scenarios`
- **Run E2E (opt-in, needs local Supabase)**: `npm run test:e2e`
- **Reset local DB**: `npm run db:reset` (→ `supabase db reset`)
- **LLM usage stats**: `npm run usage:stats [-- --since=24h|7d|all]` — queries the local `llm_usage` table for per-route / per-game / per-turn token averages. Uses `SUPABASE_SERVICE_ROLE_KEY` from `.env.local`.
- **Typecheck**: `npm run typecheck`
- **Lint**: `npm run lint`
- **Verify (all-in-one gate)**: `npm run verify` — runs typecheck + lint + test (unit/component/scenario). Run this before declaring any task complete. E2E is NOT included.
- **Supabase**: Use the Supabase MCP Server

## Verification Protocol (for agents)
Before completing any task:
1. `npm run verify` (typecheck + lint + unit/component/scenario tests)
2. If touching DB: ensure local Supabase is running and `.env.local` points at `http://127.0.0.1:54321` (the `npm run dev` guard enforces this — see README "Local dev never hits production"), then `npm run db:reset && npm run test:e2e`
3. If touching UI: smoke-test the relevant flow in the browser via `npm run dev`
Never: skip a test, weaken an assertion, or commit with a failing `verify`. Fix the root cause.

## Testing Conventions
- Pure functions: collocated `*.test.ts`, exhaustive cases.
- API routes: mock `fetch` (LLM + Lichess + Supabase), test status codes and response shapes.
- Components: `*.test.tsx` with Testing Library + jest-dom (matchers registered in `vitest.setup.ts`), test behavior not implementation.
- Move pipeline: scenario-driven via `src/lib/pipeline/` (`movePipeline.ts` + `scenarios/*.json` + `movePipeline.test.ts`). The route (`/api/move/route.ts`) is a thin adapter over `runMovePipeline` — add new pipeline behavior to the extracted module, not the route.
- Fixtures live in `src/__fixtures__/`. Never inline magic FENs in tests — import from `FENS`.
- E2E tests live in `tests/e2e/` and run against local Supabase only. They are excluded from vitest.
- Never mock the module under test — mock at the boundaries (fetch, external services).

## Safe-to-touch vs. Dangerous Zones
- **Safe (iterate freely):** `src/lib/**`, `src/components/**` (presentational components are decomposed), `src/hooks/**`, `supabase/migrations/**`, tests, fixtures, prompts.
- **Dangerous (flag for human review before changing):**
  - RLS policies — source of truth is `supabase/migrations/20260629000103_rls_policies.sql`. The `supabase/rls.sql` reference copy is kept in sync but is NOT the canonical policy set.
  - `next.config.ts`, `vercel.json`, Vercel project config, env var wiring.
  - `ENGINE_URL`, `ENGINE_KEY`, `ENGINE_FALLBACK_WS` — self-hosted Stockfish gateway (see ENGINE_SAAS_PLAN.md). Misconfig breaks `/api/engine`; fallback WS only when `ENGINE_URL` is unset.
  - RLS policies on `games` — the planned free-tier INSERT gate (`free_tier_one_game_max`) is a billing backstop; do not modify without coordinating with `/api/games` server-side check. Source of truth stays `supabase/migrations/20260629000103_rls_policies.sql`.
  - `supabase/config.toml` (local stack config).
- **Component size rule:** No component file should exceed ~250 lines. If it does, extract a hook or a child component. (See ENGINEERING_PLAN §2.1.)

## Tooling
- **CLI Tools Available**: `vercel`, `cloudflare`, `gh`, `vitest`
- When unit tests fail, ALWAYS fix the root cause. Never skip the failing test, or coerce the test to pass. Never change the test, escalate to the user if it is genuinely broken.

## Database Schema
- `profiles`: Users and AI bots (`is_bot` flag, `bot_style`, `difficulty_level`).
- `games`: Current match state (`current_fen`, `current_turn`, `status`).
- `moves`: Chronological move history linked to games.
- `game_chat`: Chat messages linked to games.
- **Auth**: Integrated with Supabase Auth; automatic profile creation via PG trigger.
- **RLS**: Source of truth is `supabase/migrations/20260629000103_rls_policies.sql`.

## Deployment (Vercel)
- **Production URL**: https://player2-drab.vercel.app
- **Required Env Vars** (see `.env.example`):
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `LLM_API_KEY`
  - `LLM_ENDPOINT` (required)
  - `LLM_MODEL` (required)
- **Deployment Command**: `vercel --prod`
- **Preview deployments**: Currently share production env vars. Staging Supabase project planned (Phase 4, ENGINEERING_PLAN §4.4).
- **Known Build Fixes**: 
  - `src/app/page.tsx` uses `export const dynamic = 'force-dynamic'` because `ChessGame` eagerly creates a Supabase client at module load.
  - `cm-chessboard` requires a custom TypeScript declaration file (`src/types/cm-chessboard.d.ts`).
  - `ChessGame.tsx` has a scoped `eslint-disable` for `react-hooks/refs` (the `applyRestoredStateRef` latest-callback pattern). The hook files have scoped `eslint-disable`s for `any`/`exhaustive-deps`/`refs` where cm-chessboard's untyped event handlers and the latest-callback ref pattern require them.
  - **Local Supabase on Colima**: `[analytics] enabled = false` in `supabase/config.toml` — the `vector` log-forwarder container bind-mounts the docker socket, which Colima's VZ runtime cannot support. Analytics (log shipping) is not needed for E2E. Start Colima with `colima start` (socket at `~/.colima/default/docker.sock`); `npx supabase start` then works. For E2E, `.env.local` must point at local Supabase (`http://127.0.0.1:54321`) — back up the prod-pointing `.env.local`, swap, run `npm run db:reset && npm run test:e2e`, then restore.

## Architecture Summary (post-Phase 5)
- `ChessGame.tsx` (135 lines) is now a thin orchestrator: owns the shared refs (`chessGameRef`, `boardInstanceRef`, `boardRef`, `sessionGoalRef`) and wires the hooks. The remaining `any`/`react-hooks/refs` disables are scoped to the hook files where cm-chessboard's untyped event handlers and the latest-callback ref pattern require them.
- Hooks extracted: `useAuth`, `useChessGame` (board state, AI move loop, board init), `useCoachChat` (chat, consultation phase, `/api/chat`), `useGamePersistence` (gameId, opponent, saveGameMove, createGame, restoreGame effect).
- Presentational components extracted: `Board`, `ChatPanel`, `MoveHistory`, `AuthBadge`.
- Pure helpers in `src/lib/utils/chess.ts` (`getPieceImage`, `processFen`, `computeCapturedPieces`) and `src/lib/utils/boardInput.ts` (`handleChessInput`, cm-chessboard move-input handler).
- AI pipeline: Lichess masters → Stockfish candidates → LLM pick (with 422 on bad index, no silent fallback). Opening theory is sourced exclusively from the Lichess masters explorer — the hand-authored opening book is retired. The only remnant of the book is `OPENING_NAMES` in `src/lib/consultation/openingLineFinder.ts`, a flat name→seed-SAN-spine registry used by the consultation flow *only* to detect when a user mentions an opening by free-text name ("caro kann", "italian game"); it never returns moves during an actual game.
- `generateSemanticState` is real (phase detection + material balance), not a stub.
- Move pipeline extracted to `src/lib/pipeline/movePipeline.ts` (`runMovePipeline`); `/api/move/route.ts` is a thin NextResponse adapter. Scenario tests in `src/lib/pipeline/scenarios/` + `movePipeline.test.ts`.
- Test fixtures centralized in `src/__fixtures__/` (`fens.ts`, `games.ts`, `lichessResponses.ts`, `llmResponses.ts`).
- Component tests for `Board`, `ChatPanel`, `MoveHistory` (Testing Library + jest-dom, matchers in `vitest.setup.ts`).
- E2E: Playwright (`playwright.config.ts`, `tests/e2e/`), opt-in via `npm run test:e2e`, excluded from vitest.
- **Consultation phase playable-state guard**: the player is always White and moves first. The consultation LLM prompt (`/api/chat/route.ts`) constrains `SET_FEN` to side-to-move `w` (returning a position one ply earlier for naturally-Black-to-move scenarios). The client (`useCoachChat.ts`) additionally auto-calls `makeAIMove()` after the transition-to-game if the loaded FEN has Black to move, so consultation always exits with White to move regardless of LLM behavior. `processFen` is intentionally left generic — side-to-move enforcement lives at the consultation boundary, not the utility.

## Current Progress
- [x] Project initialized with Next.js, TS, Tailwind.
- [x] Core chess dependencies installed.
- [x] Implement basic playable board.
- [x] Integrate Stockfish API for AI moves.
- [x] Implement move history and captured pieces display.
- [x] Setup Supabase schema.
- [x] Implement collocated unit tests with Vitest.
- [x] Implement iterative Opening Book lookup to support multi-turn opening goals.
- [x] Integrate Lichess Masters Database for theory-based move suggestions.
- [x] Deployed to Vercel and configured environment variables.
- [x] ENGINEERING_PLAN Phase 1 — Foundations (verify harness, fixed broken tests, lint cleanup).
- [x] ENGINEERING_PLAN Phase 2 — Architecture (real `generateSemanticState`, persona cleanup, 422 on bad index, decomposed `ChessGame.tsx`).
- [x] Unblocked local dev + production build (`.env.local` fix, `force-dynamic`).
- [x] ENGINEERING_PLAN Phase 3 — Testing harness (fixtures, scenario pipeline extracted from route, component tests, Playwright E2E).
- [x] ENGINEERING_PLAN Phase 4 — Deployment isolation (`.env.example` tiers, seed.sql, PR template). Staging backend (step 15) deferred indefinitely — develop against local Supabase.
- [x] ENGINEERING_PLAN Phase 5 — Agent enablement audit (added Safe-to-touch vs. Dangerous Zones, surfaced 250-line component rule in AGENTS.md).
- [x] Extract `useChessGame` / `useCoachChat` / `useGamePersistence` hooks from `ChessGame.tsx` (657 → 135 lines; all extracted files under the 250-line rule).
- [x] Consultation playable-state guard — prompt constrains side-to-move `w`; client auto-plays Black if LLM/user gives a Black-to-move FEN.
- [x] Fix RLS/constraint drift — added missing `games` INSERT policy (client-side game creation was silently blocked); added `'finished'` to `games.status` CHECK constraint (local migration was behind production; `finishGame()` would 400 on "New Game"). Corrected stale RLS migration filename in docs (`20260629100103` → `20260629000103`).
- [x] Fix game restore from persisted FEN — `restoreGame` was calling `chessGame.reset()` + replay SANs, which failed for consultation-FEN games (moves illegal from standard position). Now loads `game.current_fen` directly.
- [x] Fix SET_FEN regex capturing only first FEN field — `[^\s\n\r]+` stopped at first space, leaving `w KQkq - 0 1` leaking into chat. Now matches all 6 FEN fields.
- [x] Show "Coach is thinking..." during AI move — `makeAIMove` toggles `isTyping` via shared ref (same pattern as `setChatMessagesRef`), not just during consultation chat.
- [x] FEN-based opening lookups for consultation games — when history is empty (game started from consultation FEN), `getMasterOpeningMovesByFen` uses Lichess's FEN endpoint. Without this, the LLM got no opening theory context for Caro-Kann etc. (Previously supplemented by a hand-authored `getOpeningMovesByFen` tree traversal, now retired.)
- [x] Remove Cerebras default — `LLM_ENDPOINT` and `LLM_MODEL` are now required (no silent fallback to `api.cerebras.ai` / `gemma-4-31b`). App throws a clear error if unset.
- [x] Consultation opening → most-popular line — when the consultation message mentions a known opening (e.g. "Play caro kann from middle game"), `src/lib/consultation/openingLineFinder.ts` matches it against a flat `OPENING_NAMES` registry of name → seed SAN spine (full name + stripped "head" fallback so partial mentions match) — the registry replaces the formerly hand-authored book tree and contributes no in-game moves. From the matched spine tip it queries the Lichess masters explorer, following the top move by game frequency until the line peters out (max 14 plies / <20 games). It builds a **menu** of White-to-move positions at increasing depth (start of opening, then each Black reply deeper), each carrying the SAN line from the start position, and injects it into the consultation prompt. The **LLM decides** which depth matches the player's intent ("play caro kann" = start, "caro kann middle game" = deep) and emits the chosen FEN verbatim as `SET_FEN`. On `TRANSITION_TO_GAME` the route validates the LLM's FEN against the menu (falls back to the start position if the LLM hallucinated) and passes the chosen position's SAN line (`suggestedLine`) to the client; `useCoachChat` replays those moves from the start position instead of bare `load(fen)` so chess.js history is populated (move history panel, Lichess opening lookups, and move numbering all depend on it). No opening detected / Lichess down → the LLM-driven `SET_FEN` path is unchanged (bare `load(fen)`).
- [x] Fix `makeAIMove` error handling — `undo()` was firing on every error, reverting the **player's** last move when the AI never moved (Stockfish WebSocket timeout, LLM 500). Now `undo()` only runs if the AI move was actually applied (`aiMoveApplied` flag). Pre-move `network`-category errors (e.g. WebSocket timeout) auto-retry once after 2s (`isRetry` guard) so the player isn't left stuck with their move on the board and no way to trigger the AI.
- [x] Stockfish WebSocket fallback — when `wss://chess-api.com/v1` times out or errors, the WebSocket failure is caught by an inner try/catch (does not propagate to the outer error handler). Fallback candidates are built from legal moves (top by SAN sort for determinism) so the pipeline still has something to work with even if Lichess also fails. The pipeline still merges Lichess master moves server-side; this is the absolute last resort (no engine eval + no theory context). UCI history is now sent to `/api/move` so the pipeline can use the non-auth-gated Lichess play-parameter endpoint for master game lookups.
- [x] **LLM token tracking** — `$ npm run usage:stats [-- --since=24h|7d|all]` queries the new `llm_usage` table (`supabase/migrations/20260630130000_add_llm_usage.sql`). Both `/api/move` and `/api/chat` persist each call's `usage` object (route, model, prompt/completion/total tokens, optional `game_id`) via `src/lib/llm/usage.ts#logLLMUsage` — fire-and-forget, no-ops when `SUPABASE_SERVICE_ROLE_KEY` is unset (so unit tests pass). The script reports per-route avg, per-game totals, per-AI-move (turn) avg, top-5 games by tokens, and per-model breakdown if more than one model has been used.
- [x] **llm_usage RLS grant fix** — `supabase/migrations/20260702100000_grant_llm_usage_to_service_role.sql` grants DML on `llm_usage` to `service_role`. The original migration created the table and enabled RLS expecting "service role bypasses RLS", but RLS bypass is not enough — `service_role` also needs explicit `GRANT INSERT`. Without this grant, server-side `logLLMUsage` inserts failed with `permission denied for table llm_usage` (visible in dev stderr after every LLM call).
- [x] **Fix Lichess candidate `san` vs `uci` leak** — `movePipeline.ts` previously set `san: chosen.move` in the result, but for Lichess-master candidates `chosen.move` was the UCI string (e.g. `c7c6`), causing the client's `chess.move(data.move.san)` fallback to throw `Invalid move: c7c6` when the AI picked a master move (most visible after consultation-loaded Caro-Kann games). Lichess candidates now ship `move: m.san` with `from`/`to` parsed from UCI, so every candidate type (Stockfish + Lichess + fallback) produces a parseable SAN in the result.
- [x] **Retire hand-authored opening book — Lichess is the sole source of opening theory** — deleted `src/lib/openingBook.ts` (+ its 13 tests) and refactored every consumer to route through the Lichess masters API:
  - `movePipeline.ts`: dropped the `getBookMovesByFen` injector, the FEN-book fallback (prev. lines 101–110), and the book-move merge loop (prev. lines 165–175). Lichess master moves are now the **only** source of opening theory context. Master entries carry `name` (Lichess opening name like "Caro-Kann Defense", not `undefined`) + `description` (game count + avg rating) so the prompt renders real opening names. Pipeline result `san` is always parseable. Bug context: the LLM previously saw `e7e6 is the move for undefined (undefined)` for Lichess entries and concluded "opening reference doesn't provide a specific Caro-Kann move" — wrong explanation, right move (only by luck), because Lichess names weren't surfaced.
  - `useChessGame.ts`: removed client-side book pre-fetch (`getOpeningMoves` / `getOpeningMovesByFen`). `/api/move` POST body no longer carries `openingContext`; the pipeline builds it server-side from Lichess. WebSocket-failure fallback uses legal moves only (no book), still merges with Lichess server-side.
  - `openingLineFinder.ts`: replaced `OPENING_BOOK`/`OpeningNode` with a flat `OPENING_NAMES` registry (~26 entries: name → seed SAN spine). Detects when the user mentions an opening by name in the consultation chat; once matched, `findPopularLine` walks Lichess alone (as before). The registry contributes **no in-game moves** — only a seed spine for Lichess. `detectMentionedOpening` / `findPopularLine` signatures are unchanged; `openingLineFinder.test.ts` passes without modification.
  - `prompts/index.ts`: param renamed `openingContext → openingTheory`; section label "Opening Book Options Reference" → "Opening Theory Reference (Lichess Masters)". Added a clarification that master game counts are descriptive only — they do NOT override the player's stated goal; only the opening **name** is consulted for goal matching.
  - `route.ts`: dropped `openingContext` from the destructured body (client no longer sends it).
  - Tests: scenario JSONs (`*.json`) drop `openingContext`; `movePipeline.test.ts` drops `openingContext` from all inputs + `getBookMovesByFen` from all dep objects (failure-mode tests now call only `getMasterMoves` / `getMasterMovesByFen`); `route.test.ts` drops `openingContext` from POST payloads (Caro-Kann out-of-range case now asserts `candidateCount === 2` instead of 3, since the FEN-book no longer injects Caro-Kann moves into the candidate list); `prompts.test.ts` renamed the param. `npm run verify` → 103/103 pass.
- [ ] **ENGINE_SAAS_PLAN** — self-host Stockfish on percy.network (`engine-worker/`), Vercel proxy at `/api/engine`, free/paid gating via `profiles.plan` (default `free`), 1-game-per-account lifetime limit enforced at `/api/games` (A) + `/api/chat` pre-check (B) + RLS INSERT backstop (C). No Redis — in-process FEN cache on worker, in-memory LLM burst limiter on Vercel. See `ENGINE_SAAS_PLAN.md`.
- [x] **Fix LLM position hallucinations (commentary invented a bishop on f5, knight-sac moves)** — root cause was an information/format gap, not a broken info chain:
  - **In-game chat prompt** (`/api/chat` standard-game branch) previously handed the LLM only a raw `Current FEN: <string>` line; the move pipeline got a full ASCII board but chat did not. Now it gets `generateAsciiBoard(fen)` + `generateSemanticState(fen)` + a GROUNDING clause saying "if you can't see a piece on a square it is not there." This was the most likely source of the "bishop on f5" hallucination in move commentary.
  - **Candidate enrichment** — `movePipeline.ts` now imports `chess.js` and, for each candidate, applies it to a throwaway `Chess(fen)` instance to record `resultingFen`, `captures` (full piece name via `PIECE_NAMES`), and `givesCheck` / `isMate`. The prompt renders `Nf5 (Score: …) — captures knight, check` plus the resulting FEN, so the LLM reads exactly what each move does instead of mentally applying it to the ASCII board (the documented failure mode behind invented pieces in its reasoning). `enrichCandidates` is non-fatal: malformed candidates simply fall back to the bare move line.
  - **Phase-aware opening override** — the move prompt's STRICT LOGIC was previously "if goal mentions Caro-Kann and c6 is candidate #5, you MUST return 5" unconditionally, which forced a theory move even after the position had transposed out of book (looked like a knight sac). Now the override only fires when "State phase is still 'opening' AND the goal names a matching opening in the Opening Theory Reference." Past the opening phase it picks the strongest candidate by score/side-to-move/enrichment.
  - **Score format documented** — the prompt now states scores are centipawns from White's perspective (mate if contains 'M'), that "0.0 (fallback)" means no engine eval, and how to read signs when it's Black's turn.
  - Tests: 2 new `movePipeline.test.ts` cases asserting enrichment lands in the prompt (`after this move, FEN becomes:`, `captures pawn`, `SCORE FORMAT`, `GROUNDING RULE`, `Is the State phase still "opening"`). `npm run verify` → 105/105 pass. warnings unchanged (pre-existing `<img>` lints in Board/AuthBadge).
