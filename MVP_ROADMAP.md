# MVP SaaS Review & Roadmap

Reviewed: 2026-07-02, against commit `4805879`. Verification state at review time:
`npm run verify` green (115 tests / 16 files, 0 lint errors), deployed at
https://player2-drab.vercel.app.

This document is written to be executed by an implementation agent. Read the
**How to work** section before starting any task. Tasks are ordered — do not
start a later phase while an earlier phase has unchecked P0/P1 tasks.

---

## Verdict

**The direction is right.** The product (LLM chess coach with a consultation
phase, opening-aware play, and coaching commentary) is differentiated — the moat
is the coaching UX, not engine strength. The engineering discipline is well above
hackathon grade: real test harness, scenario pipeline, RLS, migrations, dev-guard
against prod, token-usage telemetry. `ENGINE_SAAS_PLAN.md` correctly identifies
LLM spend (not Stockfish compute) as the thing to gate.

**But it is not launchable today.** The blocking gaps, in order of severity:

1. **The LLM endpoints are effectively open to the internet** (§F1, §F2). Anyone
   can burn your LLM budget with `curl`. This alone forbids sharing the URL.
2. **The entire SaaS layer is unimplemented**: no `plan` column, no gating, no
   payments, no pricing/landing page. `ENGINE_SAAS_PLAN.md` is a good plan with
   zero lines of code behind it.
3. **Core game-lifecycle bugs**: games are never marked won/lost/drawn (§F6),
   and the session goal is silently lost on page refresh (§F7).

**Distance to MVP:** roughly **3–5 weeks** of focused work, with a meaningful
checkpoint much earlier: after Phases 0–2 (~2 weeks) you can launch a
**free-only beta** safely (gated, secured, correct), and add billing (Phase 3)
while beta users play.

**Strategic flags** (decisions, not defects — the human owner should confirm):

- **Free tier = 1 lifetime game** is a very tight acquisition funnel. It is the
  right *cost backstop*, but consider whether the marketing free tier should be
  "1 game per week" or "3 lifetime games" before launch. The gating code in
  Phase 1 should keep the limit in one constant so this is a one-line change.
- **percy.network (home server) as the production engine** is acceptable for MVP
  only because the chess-api.com fallback exists and the plan keeps it. Do not
  remove the fallback path.
- **Until Stripe exists, "paid" has no meaning.** Free-only beta first is the
  recommended sequencing (Phase 3 is deliberately after the beta checkpoint).

---

## What is already strong — do not redo

- `npm run verify` gate, 115 passing tests, scenario-driven move pipeline
  (`src/lib/pipeline/`), Playwright E2E, centralized fixtures.
- Decomposed architecture: `ChessGame.tsx` orchestrator + hooks + presentational
  components, all under the 250-line rule.
- RLS on all tables; migrations are the source of truth.
- `llm_usage` telemetry table + `npm run usage:stats`.
- Local-dev safety: dev-guard blocks pointing at prod, seeded local Supabase.
- `ENGINE_SAAS_PLAN.md` — Phase 1 below *is* that plan; follow it, don't
  redesign it.

---

## Findings

Severity: **P0** = blocks any public exposure. **P1** = blocks charging money /
core correctness. **P2** = should fix before or shortly after launch.

### F1 (P0) — `/api/move` is completely unauthenticated
`src/app/api/move/route.ts` has no auth check of any kind. Every call makes an
LLM completion request. Anyone with the URL can drain the LLM budget in a loop.
It also trusts client-supplied `candidates`/`fen` blindly (prompt-injection
surface — low priority, but auth is mandatory).

### F2 (P0) — `/api/chat` checks token *presence*, never *validity*
`src/app/api/chat/route.ts:11-17` only checks that an `Authorization: Bearer`
header exists. The consultation path (`gameId === 'consultation'`) never touches
Supabase with that token, so `Authorization: Bearer anything` gets a free LLM
call. The game-chat path is incidentally protected by RLS on the insert, but the
JWT itself is never verified on either path.

### F3 (P0) — `profiles` leaks every user's email address
`handle_new_user()` (`supabase/migrations/20260629000101_init_schema.sql:23-29`)
sets `username = email` when no username metadata exists (the Google OAuth flow
provides none), and the RLS policy (`20260629000103_rls_policies.sql:7-8`) makes
profiles `SELECT`-able by **everyone** (`USING (true)`, including `anon`). Any
visitor can enumerate all user emails. This is a privacy incident waiting to
happen (and a GDPR problem the moment you have EU users).

### F4 (P0) — No rate limiting anywhere
Even with auth fixed, one authenticated user in a loop can burn unbounded LLM
budget. `ENGINE_SAAS_PLAN.md §Paid-tier rate limiting` already specifies the
fix (in-memory 30 calls/min/user).

### F5 (P1) — Engine still runs browser → `wss://chess-api.com/v1`
`src/hooks/useChessGame.ts:78`. Known; this is exactly what ENGINE_SAAS_PLAN
migrates. Free third-party dependency called from the client, no SLA, can't be
swapped without a client deploy.

### F6 (P1) — Games are never marked won/lost/drawn
No code path ever writes `white_win` / `black_win` / `draw` to `games.status`.
On checkmate, `makeAIMove` just returns (`useChessGame.ts:56`); nothing updates
the DB or the UI. Consequences: no end-of-game experience at all (the app just
goes quiet), stale `ongoing` games are restored on next visit, and the planned
free-tier game counting has no notion of a completed game.

### F7 (P1) — `session_goal` is read but never stored (column doesn't exist)
`useGamePersistence.ts` restore and `ChessGame.tsx:82-85` read
`game.session_goal`, but **no migration creates that column** and nothing writes
it. On refresh, the coach silently forgets the session goal — the core premise
of the consultation phase. (Supabase returns rows without the column; the check
is always falsy, so it fails silently.)

### F8 (P1) — `llm_usage.user_id` is always NULL
`logLLMUsage` accepts `userId` but neither route passes it. Per-user cost
attribution — the number the whole free/paid model depends on — is impossible.
Fix falls out of F1/F2 (once routes verify the JWT they have the user id).

### F9 (P1) — No billing, no plan, no gating, no landing page, no legal
The entire commercial layer is absent: `profiles.plan`, the three gates
(ENGINE_SAAS_PLAN A/B/C), Stripe, a pricing/landing page, Terms of Service and
Privacy Policy (required for Google OAuth consent verification and for taking
payments).

### F10 (P2) — Error UX is `alert()` and `console.error`
`useChessGame.ts:206,220`, `useAuth.ts:40,44`, chat errors are swallowed with
only a console log (`useCoachChat.ts:219-221`). Fine for a hackathon, not for
paying users.

### F11 (P2) — No production observability
No error monitoring (Sentry or similar), no analytics. When a beta user hits a
bug you will never know.

### F12 (P2) — Preview deployments share production env vars
Known (AGENTS.md). Minimum fix: disable preview deployments or give previews a
separate `LLM_API_KEY` with a low provider-side spend cap.

### F14 (P1) — `SUPABASE_SERVICE_ROLE_KEY` is not set in Vercel production
Discovered 2026-07-02 via `vercel env pull --environment=production`: prod has
only `LLM_*` and the two public Supabase vars. Consequences in prod today:
`logLLMUsage` silently no-ops (the `llm_usage` table is empty — no cost data),
and `/api/chat`'s assistant-message insert falls back to the anon key
(`route.ts:236`), so RLS rejects it and assistant replies are never persisted
(the error is logged and swallowed). AGENTS.md lists the key as required; it
was simply never added.

### F13 (P2) — Misc hardening
- `next.config.ts` is empty: no security headers (CSP, X-Frame-Options, etc.).
- `llm_usage` migration grants `SELECT` to `anon, authenticated`; RLS with no
  policies makes it inert, but revoke the grant anyway (defense in depth).
- `useAuth.ts:7` types the user as `ReturnType<typeof Object>` — use
  `User | null` from `@supabase/supabase-js`.
- Auth callback (`src/app/auth/callback/route.ts`) bounces the OAuth code back
  to the client instead of doing a server-side PKCE exchange via
  `@supabase/ssr`. Works, but fragile; fix opportunistically.

---

## How to work (rules for the implementing agent)

1. Read `AGENTS.md` first. Its Verification Protocol and Dangerous Zones
   override anything here if they conflict.
2. One task per branch/PR. Run `npm run verify` before declaring any task done.
   If the task touches the DB: `npm run db:reset && npm run test:e2e` against
   local Supabase. If it touches UI: smoke-test in `npm run dev`.
3. RLS changes go in **new** migrations; never edit an applied migration.
   Keep `supabase/rls.sql` (reference copy) in sync.
4. Never weaken or skip a failing test. Fix root causes.
5. Check the box here (`[ ]` → `[x]`) when a task's acceptance criteria pass,
   and update `AGENTS.md` Current Progress for milestone-level items.
6. Items marked **HUMAN** need the repo owner (Vercel env vars, Stripe
   dashboard, percy.network shell access, Google OAuth console). Stop and ask;
   do not attempt workarounds.

---

## Phase 0 — Stop the bleeding (security & cost) · ~1–2 days

Goal: it becomes safe for the URL to be public. No product changes.

### [ ] T0.1 Authenticate `/api/move` (fixes F1, half of F8)
**Files:** `src/app/api/move/route.ts`, `src/hooks/useChessGame.ts`, tests.
- In the route, read `Authorization: Bearer <jwt>`; 401 if absent. Verify it:
  create an anon-key `@supabase/supabase-js` client and call
  `await client.auth.getUser(token)`; 401 if error or no user. (This is a
  network call to Supabase Auth — acceptable at MVP volume; `@supabase/supabase-js`
  is edge-compatible so `runtime = 'edge'` can stay.)
- Pass `userId: user.id` into `logLLMUsage`.
- In `useChessGame.makeAIMove`, get the session token
  (`supabase.auth.getSession()`, same pattern as `useCoachChat.ts:95-96`) and
  send the header. If no session, surface the existing "couldn't respond" path.
- **Tests:** route/pipeline tests: 401 with no/invalid token (mock
  `auth.getUser`), 200 path passes userId to usage logging. Update any scenario
  tests that call the route.
- **Accept:** `curl -X POST /api/move` without a valid JWT → 401, and no LLM
  fetch is made (assert the LLM mock was not called).

### [ ] T0.2 Verify the JWT in `/api/chat` (fixes F2, rest of F8)
**Files:** `src/app/api/chat/route.ts`, `src/app/api/chat/route.test.ts`.
- Immediately after extracting the token, verify via `auth.getUser(token)`;
  401 on failure — **before** any LLM call, on both consultation and game paths.
- Pass `userId` to both `logLLMUsage` calls.
- **Accept:** consultation request with `Bearer garbage` → 401, LLM mock not
  called. Valid token → unchanged behavior. `llm_usage.user_id` populated
  (assert insert payload in the mock).

### [ ] T0.3 In-memory LLM rate limiter (fixes F4)
**Files:** new `src/lib/llmRateLimit.ts` + test; wire into `/api/chat` and
`/api/move`.
- Implement exactly as ENGINE_SAAS_PLAN §Paid-tier: `Map<userId, number[]>`
  of timestamps within 60s, pruned per call. Limit 30/min (single constant;
  plan-aware limits arrive in Phase 1). Over limit → 429
  `{ error: 'RATE_LIMITED' }`, no LLM call.
- Note: `/api/move` is edge runtime — a module-level Map works per-isolate,
  which matches the plan's "per-instance, defensive only" intent.
- **Tests:** pure-function tests (under/at/over limit, pruning, per-user
  isolation); route tests for the 429.
- **Accept:** 31st call within a minute for one user → 429; different user
  unaffected.

### [ ] T0.4 Stop leaking user emails (fixes F3) — **touches Dangerous Zone (RLS)**
**Files:** new migration `supabase/migrations/<ts>_fix_profile_privacy.sql`,
update `supabase/rls.sql` reference copy.
- New migration (do not edit existing ones):
  1. Replace the trigger function: username = email **local part** +
     4 random hex chars (e.g. `connor-a3f9`), with a uniqueness retry loop or
     `ON CONFLICT`-safe generation.
  2. Backfill: `UPDATE profiles SET username = <derived> WHERE username LIKE '%@%'`.
  3. Tighten SELECT policy: drop "Profiles are viewable by everyone"; create
     `FOR SELECT USING (is_bot = true OR auth.uid() = id)`. (The app only ever
     reads the Coach bot profile and, implicitly, self — verify with a grep for
     `.from('profiles')` before merging.)
- **Accept:** `npm run db:reset && npm run test:e2e` green; as the seeded test
  user, `select username from profiles` returns no strings containing `@`
  belonging to other users; Coach profile still loads in the app
  (`useGamePersistence.fetchCoach`).
- **HUMAN:** apply migration to prod Supabase after merge; confirm no prod
  usernames contain `@` afterwards.

### [ ] T0.5 Revoke stray `llm_usage` grant (part of F13)
**Files:** new migration.
- `REVOKE SELECT ON public.llm_usage FROM anon, authenticated;`
- **Accept:** `db:reset` green; `usage:stats` script (service role) still works.

### [ ] T0.6 Set `SUPABASE_SERVICE_ROLE_KEY` in Vercel production (fixes F14) — **HUMAN**
- Copy the service-role key from the Supabase dashboard (project
  `zdfscobeyhohhvgylhbh`) into Vercel → Production env; redeploy.
- **Accept:** play one game in prod; `llm_usage` rows appear (run the stats
  script against prod) and assistant chat messages persist in `game_chat`
  across a refresh.

---

## Phase 1 — Engine migration + free-tier gating · ~1 week

**This phase is `ENGINE_SAAS_PLAN.md`, implemented in its stated order (steps
1–10).** That doc is the spec — endpoint contracts, env vars, cache and
concurrency decisions, test list. Do not redesign; only the deltas below are
new information:

### [ ] T1.1 `profiles.plan` migration (plan step 1)
As specced (`plan text not null default 'free' check (plan in ('free','paid'))`).

### [ ] T1.2 `engine-worker/` scaffold (plan step 2)
As specced. Keep it out of the Next.js build (own `package.json`/`tsconfig`;
confirm `npm run build` at repo root still succeeds and vitest doesn't pick up
its tests unless configured to).

### [ ] T1.3 `/api/engine` route (plan step 3)
As specced, **plus** the Phase-0 additions: JWT verification (same helper as
T0.1 — extract a shared `src/lib/auth/verifyRequest.ts` once two routes need
it) and the T0.3 rate limiter.

### [ ] T1.4 Client swap WS → `/api/engine` (plan step 4)
As specced (`useChessGame.ts` WebSocket block → fetch). Keep the existing
fallback-candidates logic (book moves → legal moves) exactly as is — it is the
resilience path when the engine and chess-api are both down.

### [ ] T1.5 `/api/games` route — Gate A (plan step 5)
As specced, with one addition: **route both client insert paths through it** —
`useGamePersistence.createGame` *and* the lazy game-creation inside
`saveGameMove` (`useGamePersistence.ts:66-86`), otherwise the gate is trivially
bypassed by the app's own second code path. On 402 `FREE_TIER_LIMIT`, surface
an upgrade message in the chat panel (static assistant message is fine).
- Put the free-game limit in one exported constant (`FREE_TIER_GAME_LIMIT = 1`)
  so the strategic-flag decision above is a one-line change.

### [ ] T1.6 `/api/chat` pre-check — Gate B (plan step 6)
As specced (free user at limit → static upgrade response, zero LLM calls).

### [ ] T1.7 RLS INSERT backstop — Gate C (plan step 7) — **Dangerous Zone**
As specced. Applied last, after A and B are deployed and tested, to avoid
locking users out mid-rollout.

### [ ] T1.8 Deploy (plan steps 8–10) — **HUMAN**
Percy worker install + systemd + nginx; Vercel env (`ENGINE_URL`, `ENGINE_KEY`);
docs update. Agent prepares everything (runbook in `engine-worker/README.md`);
human executes on percy.network and in the Vercel dashboard.

---

## Phase 2 — Game lifecycle correctness · ~2–3 days

Goal: the product is *correct* end-to-end. **Beta checkpoint at the end of this
phase** — safe to invite free users.

### [ ] T2.1 Game-over detection and result persistence (fixes F6)
**Files:** `src/hooks/useChessGame.ts`, `src/lib/utils/boardInput.ts`,
`src/hooks/useGamePersistence.ts`, `src/components/` (small banner), tests.
- Add a pure helper `getGameResult(chess): 'white_win' | 'black_win' | 'draw' | null`
  in `src/lib/utils/chess.ts` (checkmate → winner by `turn()`; `isDraw()` →
  draw). Exhaustive collocated tests using `FENS` fixtures (add
  checkmate/stalemate FENs to `src/__fixtures__/fens.ts`).
- After **any** applied move (player input handler and AI move), if the game is
  over: update `games.status` with the result (extend a persistence function;
  reuse the `finishGame` update pattern), disable further board input
  (`board.disableMoveInput()`), and show a result banner with a "New Game"
  affordance. The coach should also say something — a static message is fine
  for MVP (no LLM call needed).
- `restoreGame` already filters `status = 'ongoing'`, so finished games stop
  being resurrected once statuses are written. Also stop `makeAIMove`'s silent
  `return` on game over — that branch should trigger the same end-of-game flow.
- **Accept:** scenario/component tests for checkmate-by-player,
  checkmate-by-AI, stalemate; E2E smoke still green; manual: play a fool's-mate
  in `npm run dev`, see banner, refresh, game does not restore.

### [ ] T2.2 Persist `session_goal` (fixes F7)
**Files:** new migration (`alter table games add column session_goal text`),
`useGamePersistence.ts` (`createGame` and the lazy insert in `saveGameMove`
must write it — accept the goal as a parameter or read `sessionGoalRef`), tests.
- **Accept:** E2E consultation flow → transition → refresh → goal restored
  (extend `tests/e2e/consultation-flow.spec.ts`); unit test that createGame
  payload includes `session_goal`.

### [ ] T2.3 Replace `alert()` with in-UI feedback (fixes F10)
**Files:** hooks + a small `Toast`/banner component (or reuse ChatPanel: post a
distinguishable system-styled message).
- Replace the two `alert()`s in `useChessGame`, the two in `useAuth`, and
  surface swallowed chat errors (`useCoachChat` catch) as a visible "Coach
  couldn't respond — try again" message.
- **Accept:** component test that the error state renders; no `alert(` left in
  `src/` (grep).

### 🏁 Beta checkpoint
Public URL + free tier is now defensible: authenticated, rate-limited,
plan-gated, correct game lifecycle. Recommend inviting real users **here**,
before building billing.

---

## Phase 3 — Billing (Stripe) · ~3–5 days

**HUMAN prerequisite:** Stripe account, a single Price (monthly subscription),
keys into Vercel env (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
`STRIPE_PRICE_ID`), plus `NEXT_PUBLIC_SITE_URL`.

### [ ] T3.1 Checkout: `src/app/api/billing/checkout/route.ts`
- Auth (shared verify helper) → create Stripe Checkout Session
  (`mode: 'subscription'`, `client_reference_id: user.id`,
  `customer_email` from the JWT) → return the session URL. Store nothing yet.
- Client: "Upgrade" button wherever `FREE_TIER_LIMIT` / upgrade prompts surface
  (ChatPanel message + a persistent badge next to AuthBadge for free users).

### [ ] T3.2 Webhook: `src/app/api/billing/webhook/route.ts`
- Verify signature with `stripe.webhooks.constructEvent` (raw body — read
  `req.text()`, not `req.json()`). Handle:
  `checkout.session.completed` → service-role update `profiles.plan = 'paid'`
  (user id from `client_reference_id`; also store `stripe_customer_id` — add
  the column in a migration);
  `customer.subscription.deleted` → `plan = 'free'` (lookup by
  `stripe_customer_id`).
  Return 200 fast; log and 200 unhandled event types.
- **Tests:** mock Stripe SDK; assert signature rejection (400), plan flips on
  both events, idempotency (same event twice → same end state).

### [ ] T3.3 Customer portal: `src/app/api/billing/portal/route.ts`
- Auth → `billingPortal.sessions.create` for the stored customer id → URL.
  "Manage subscription" link for paid users.

### [ ] T3.4 E2E-ish verification — **HUMAN in the loop**
- Stripe test mode + `stripe listen --forward-to localhost:3000/api/billing/webhook`;
  run one full upgrade → play >1 game → cancel → gate re-engages. Document the
  runbook in this file when done.

---

## Phase 4 — Productization & launch · ~1 week

### [ ] T4.1 Landing + pricing page
- `src/app/page.tsx` currently drops straight into the app. Split: `/` =
  marketing page (what it is, screenshot/demo, pricing table free vs. paid,
  CTA → sign in) for signed-out visitors; the game lives at `/play` (or `/`
  when authenticated — pick one, keep it simple). Keep `force-dynamic`
  constraints in mind (see AGENTS.md Known Build Fixes).
- Use the `frontend-design` guidance; this is the first thing prospects see.

### [ ] T4.2 Legal pages — **HUMAN reviews content**
- `/terms` and `/privacy` static pages (template-based is fine to start); link
  from landing footer and from the Google OAuth consent screen config. Privacy
  policy must mention: Supabase (auth/data), LLM provider (chat content is sent
  to it), Stripe (payments), what's stored (games, moves, chat, token usage).

### [ ] T4.3 Observability (fixes F11)
- Sentry (`@sentry/nextjs`) for client + server routes, and Vercel Analytics.
  **HUMAN:** Sentry project + DSN env var.
- Add a `/api/health` route (checks Supabase reachable, `ENGINE_URL` reachable)
  for uptime monitoring; **HUMAN** points an uptime monitor at it.

### [ ] T4.4 Security headers & misc hardening (rest of F13) — **Dangerous Zone (`next.config.ts`)**
- Add standard headers (CSP allowing Supabase + Stripe + Sentry origins,
  `X-Frame-Options: DENY`, `Referrer-Policy`, etc.). Type the `useAuth` user as
  `User | null`. Consider the `@supabase/ssr` PKCE callback fix if OAuth flakes.
- **Accept:** `npm run build` green; OAuth login, Stripe checkout, and the app
  itself still work with CSP enabled (smoke-test — CSP breakage is silent).

### [ ] T4.5 Preview env isolation (fixes F12) — **HUMAN**
- Minimum: separate low-cap `LLM_API_KEY` for Preview env in Vercel, or turn
  preview deployments off entirely.

### [ ] T4.6 Mobile pass
- The three-column flex layout (`ChessGame.tsx:106`) stacks on `md:` but has
  never been the focus. Test at 390px width: board sizing, chat usability,
  move history collapse. Fix the worst; perfection not required for MVP.

### [ ] T4.7 Launch checklist (final gate)
- [ ] `npm run verify` + `npm run test:e2e` green on `main`.
- [ ] All P0/P1 findings above closed.
- [ ] Prod migrations applied; RLS gates verified against prod with a throwaway
      account (create 2nd game as free user → blocked; email not visible in
      `profiles`).
- [ ] `curl` checks against prod: `/api/move`, `/api/chat`, `/api/engine`
      without JWT → 401; 31 rapid calls → 429.
- [ ] Stripe live-mode keys in Vercel; one real upgrade tested and refunded.
- [ ] Sentry receiving events from prod; uptime monitor green.
- [ ] LLM provider spend alert configured (**HUMAN**, provider dashboard).
- [ ] Update `AGENTS.md` Current Progress + this file's checkboxes.

---

## Explicitly deferred (do not build for MVP)

- Multiplayer / human-vs-human (schema supports it; product doesn't need it).
- Multiple concurrent games per user, game-history browser UI.
- Redis / cross-instance rate limiting (per ENGINE_SAAS_PLAN: only if abuse).
- Staging Supabase tier (already deferred in ENGINEERING_PLAN §4.4).
- Streaming LLM responses, ELO/difficulty settings, more personas, i18n.
- Native Stockfish-in-Vercel (wasm) — percy + fallback is enough for MVP.

## Rough effort map

| Phase | Scope | Estimate |
|---|---|---|
| 0 | Auth, rate limit, email leak | 1–2 days |
| 1 | Engine worker + proxy + gating (ENGINE_SAAS_PLAN) | ~1 week |
| 2 | Game lifecycle correctness → **free beta** | 2–3 days |
| 3 | Stripe billing | 3–5 days |
| 4 | Landing, legal, observability, hardening → **launch** | ~1 week |

Total: **~3–5 weeks** part-time-founder pace; free beta possible at ~2 weeks.
