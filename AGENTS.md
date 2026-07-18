# Project Instructions: Player 2

## Delivery Source of Truth

The public [Player 2 — MVP Launch](https://github.com/users/drshaggy/projects/5)
GitHub Project is the **single source of truth** for planned work, priority,
scope, acceptance criteria, ownership, dependencies, and delivery status.

- Work only from an issue in that Project carrying the `sol-groomed` label.
- Respect the Project's Phase ordering and each issue's dependency section.
- Move an item from `Todo` to `In Progress` when implementation begins and to
  `Done` only after its PR is merged, its issue is closed, and every acceptance
  criterion and verification step passes.
- `Human` and `Mixed` items require the owner for the steps identified in the
  issue; do not invent workarounds for secrets, dashboards, production access,
  billing verification, legal review, or Dangerous Zone approval.
- Add all newly discovered delivery work to the Project as a `sol-groomed`
  issue with explicit scope and acceptance criteria. Do not create roadmap,
  plan, progress-checklist, or backlog Markdown files in the repository.
- Do not mirror delivery status in `AGENTS.md`, `README.md`, or
  `ARCHITECTURE.md`. Those files document durable rules and the system as it
  currently exists; the GitHub Project documents what happens next.

Useful command:

```bash
gh project item-list 5 --owner drshaggy --limit 100
```

## Autonomous Issue Lifecycle

An instruction to **pick up**, **implement**, or **complete** an Agent-owned
issue authorizes the implementing agent to perform the normal delivery
lifecycle without asking for confirmation at each step: claim the issue,
create a branch, edit files, run verification, commit, push, open a PR, repair
CI failures, address review feedback, squash-merge when permitted, close the
issue, and update its Project status.

This authority does not extend to Human steps, unresolved Mixed-responsibility
steps, Dangerous Zone changes awaiting review, secrets, billing or provider
dashboards, production data/configuration, or bypassing branch protection.

### 1. Select an eligible issue

If an issue number is supplied, use that issue. Otherwise, inspect the Project
and select the next eligible item using all of these rules:

1. Status is `Todo`.
2. It has the `sol-groomed` label.
3. Responsibility is `Agent`.
4. Every dependency named in the issue is closed/`Done`.
5. It belongs to the earliest incomplete Phase, unless the issue explicitly
   permits parallel work.
6. It has no open PR and is not already being implemented by another person or
   agent.

Do not autonomously select `Human` work. Select `Mixed` work only when every
human prerequisite is already recorded as complete and no Dangerous Zone
approval remains. If no issue is eligible, report that fact with the blocking
issue/dependency instead of inventing work.

### 2. Read and claim the issue before editing

Read the entire issue body, acceptance criteria, dependency section, comments,
Project fields, linked PRs, and relevant current repository documentation.
Confirm that the issue is still open, still applicable to the current code, and
has no conflicting implementation in flight.

Useful inspection commands:

```bash
gh issue view <issue-number> --repo drshaggy/player2 --comments
gh pr list --repo drshaggy/player2 --state open
git status --short --branch
```

Then claim the issue before changing code:

- Assign it to the authenticated GitHub user when possible.
- Move its Project item from `Todo` to `In Progress`.
- Keep the canonical task ID and issue number in working notes and the PR.

If the worktree contains unrelated user changes, preserve them. Do not reset,
overwrite, stage, or commit them. Use a separate branch/worktree when necessary
to keep the issue isolated.

### 3. Create an isolated branch

Start from the latest `origin/main` unless the issue explicitly names another
base. Use a descriptive branch such as:

```text
issue/<issue-number>-<short-slug>
```

One branch and one PR should address one issue. Do not mix opportunistic
refactors or unrelated cleanup into the branch.

### 4. Implement the issue contract

The complete issue body is the implementation contract. Implement every scope
item and acceptance criterion, including tests and required documentation.
Inspect the relevant code before editing and fix root causes rather than
symptoms.

- Stay within issue scope unless a small adjacent change is strictly required
  to satisfy an acceptance criterion.
- If materially new work is discovered, create a separate `sol-groomed` issue,
  add it to this Project with Phase/Responsibility/Status fields, and link it
  from the current issue. Do not silently expand the current issue.
- If requirements are obsolete or contradictory, document the evidence on the
  issue and stop before implementing a materially different solution.
- Do not create repository roadmap/progress files. Update permanent docs only
  when the implemented system or permanent operating rules actually change.

### 5. Verify before publishing

Follow the complete Verification Protocol below and every issue-specific test.
Review the final diff for scope, security, accidental secrets, generated files,
and unrelated changes. All acceptance criteria must be demonstrably satisfied.

Do not commit with a failing gate. Do not skip tests, weaken assertions, or
change tests merely to make the branch green.

### 6. Commit and push intentionally

Stage only files belonging to the issue. Create a concise conventional commit
that describes the outcome and references the issue where useful. Push the
dedicated branch to `origin`.

Do not include unrelated dirty-worktree changes, local environment files,
credentials, build output, or temporary artifacts.

### 7. Open a ready-for-review PR

Open a non-draft PR against `main` after local verification passes. The PR must:

- Use a clear outcome-based title.
- Include `Closes #<issue-number>` so merge closes the issue automatically.
- Summarize the implementation and any important design decision.
- List exact verification commands and results.
- Identify migration, deployment, security, rollback, Human, or Dangerous Zone
  considerations.
- Stay linked to the same issue; do not create a duplicate tracking issue.

Keep the Project issue `In Progress` while its PR is open.

### 8. Own CI and review through green

Watch the PR checks. If a check fails, inspect its logs, reproduce the failure
when possible, fix the root cause, rerun local verification, commit, and push.
Do not leave a known failing PR for someone else to diagnose.

Read and address actionable review feedback, including unresolved inline
threads. Re-run proportionate verification after changes and update the PR with
new evidence. Continue until required checks pass and no actionable review
thread remains.

### 9. Merge safely

For an `Agent` issue confined to Safe-to-Touch areas, squash-merge the PR after
all required checks pass and no review is pending. Delete the remote branch.
Never use admin merge, force merge, or any branch-protection bypass.

Do not self-merge when any of these applies:

- GitHub requires an approving reviewer.
- The issue or diff touches a Dangerous Zone requiring human review.
- A Human or Mixed step remains incomplete.
- A migration, production action, legal decision, secret, or billing step
  explicitly requires the owner.

In those cases, leave the green PR ready for review, keep the item `In
Progress`, and add one concise issue/PR note naming the exact remaining human
action. Do not repeatedly ask or work around the gate.

### 10. Close the lifecycle after merge

After merge:

1. Verify the PR is merged into `main`.
2. Verify the linked issue closed through `Closes #...`; close it as completed
   if GitHub did not do so automatically.
3. Move the Project item from `In Progress` to `Done` only now.
4. Add final verification/deployment evidence to the issue when it is not
   already preserved in the PR.
5. Synchronize the local `main` branch with a fast-forward pull only when doing
   so cannot disturb unrelated user work.
6. Report the issue, PR, merge result, verification performed, and any follow-up
   issue created.

A sub-agent owns this entire lifecycle when told to complete an eligible issue;
handing back only a patch, leaving an unpushed branch, or opening a PR without
following its checks is not completion.

## Documentation

- **AGENTS.md** — permanent project rules and agent operating instructions.
- **README.md** — local development, verification, and deployment workflow.
- **ARCHITECTURE.md** — current implemented system architecture.
- **CLAUDE.md** — compatibility pointer to `AGENTS.md`; do not duplicate rules
  there.
- When asked to update all docs, update every existing `.md` file, but do not
  introduce a second delivery tracker.

## Project Setup

- **Project Path**: `/Users/connor/Repos/player2`
- **Tech Stack**: Next.js App Router, TypeScript, Tailwind CSS, Supabase.
- **Key Libraries**:
  - `chess.js`: chess state, validation, FEN, and PGN.
  - `cm-chessboard`: visual board UI. It has no official types; use the shim in
    `src/types/cm-chessboard.d.ts`.

## Development Commands

- **Run Development Server**: `npm run dev`
- **Build Project**: `npm run build`
- **Run Tests**: `npm run test`
- **Watch Tests**: `npm run test:watch`
- **Run Scenario Tests**: `npm run test:scenarios`
- **Run E2E**: `npm run test:e2e` — opt-in; requires local Supabase.
- **Reset Local DB**: `npm run db:reset`
- **LLM Usage Stats**: `npm run usage:stats [-- --since=24h|7d|all]`
- **Typecheck**: `npm run typecheck`
- **Lint**: `npm run lint`
- **Verify**: `npm run verify` — typecheck + lint + unit/component/scenario
  tests. E2E is not included.
- **Supabase**: use the Supabase MCP Server when available.

## Verification Protocol

Before completing any issue:

1. Run `npm run verify`.
2. If the change touches the database, ensure local Supabase is running and
   `.env.local` points to `http://127.0.0.1:54321`, then run
   `npm run db:reset && npm run test:e2e`.
3. If the change touches UI, smoke-test the relevant flow in the browser with
   `npm run dev`.
4. Record verification evidence in the PR or issue before moving the Project
   item to `Done`.

Never skip a test, weaken an assertion, or declare an issue complete with a
failing verification gate. Fix the root cause. If a test is genuinely broken,
escalate to the user instead of changing it merely to pass.

## Testing Conventions

- Pure functions: collocated `*.test.ts` with exhaustive cases.
- API routes: mock boundaries such as LLM, Lichess, engine, and Supabase
  requests; test status codes and response shapes.
- Components: `*.test.tsx` with Testing Library and jest-dom; test behavior,
  not implementation details.
- Move-pipeline behavior belongs in `src/lib/pipeline/movePipeline.ts` and its
  scenario fixtures. Keep `/api/move/route.ts` a thin adapter.
- Fixtures live in `src/__fixtures__/`. Never inline magic FENs in tests; import
  them from `FENS`.
- E2E tests live in `tests/e2e/`, run against local Supabase only, and are
  excluded from Vitest.
- Never mock the module under test; mock its boundaries.

## Safe-to-Touch and Dangerous Zones

- **Safe to iterate**: `src/lib/**`, presentational `src/components/**`,
  `src/hooks/**`, new Supabase migrations, tests, fixtures, and prompts.
- **Dangerous — require human review before changing**:
  - RLS policies. The applied migration history under `supabase/migrations/`
    is authoritative; `supabase/rls.sql` is a synchronized reference copy.
  - `next.config.ts`, `vercel.json`, Vercel project configuration, and
    environment-variable wiring.
  - Existing RLS behavior on `games`; coordinate database and server-side API
    gates in the same Project issue.
  - `supabase/config.toml`.
- No component file should exceed roughly 250 lines. Extract a hook or child
  component when it does.

## Tooling

- Available CLIs include `vercel`, `cloudflare`, `gh`, and `vitest`.
- Prefer `rg` and `rg --files` for repository searches.

## Database Schema

- `profiles`: users and AI bots (`is_bot`, `bot_style`, `difficulty_level`).
- `games`: match state (`current_fen`, `current_turn`, `status`).
- `moves`: chronological game moves.
- `game_chat`: persisted chat messages.
- `llm_usage`: per-call token telemetry.
- Supabase Auth creates profiles through a PostgreSQL trigger.
- Applied migrations are the database source of truth. Add new migrations;
  never edit a migration already applied outside disposable local development.

## Deployment

- **Production URL**: https://player2-drab.vercel.app
- **Required environment variables** are defined in `.env.example`.
- **Production deploy**: `vercel --prod`
- Preview deployments currently share production environment values. Treat
  preview requests as production data and cost until the corresponding GitHub
  Project issue changes that architecture.
- Local development must use local Supabase. The development guard rejects the
  production project unless intentionally overridden.
- On Colima, analytics remains disabled in `supabase/config.toml` because the
  log-forwarder Docker socket mount is incompatible with the VZ runtime.

## Current Architecture Guardrails

- `ChessGame.tsx` is a thin orchestrator over `useAuth`, `useChessGame`,
  `useCoachChat`, and `useGamePersistence`.
- Presentational UI is split into `Board`, `ChatPanel`, `MoveHistory`, and
  `AuthBadge`.
- Opening theory comes only from the Lichess Masters explorer. The
  `OPENING_NAMES` registry is consultation-only name detection and must never
  become an in-game move source.
- The AI pipeline is Lichess Masters theory + Stockfish candidates → LLM move
  selection. A malformed or out-of-range LLM index returns 422; do not add a
  silent fallback.
- Position grounding uses the ASCII board, semantic state, and enriched
  candidate results. Preserve these inputs when changing prompts.
- Consultation-to-game transitions must leave White to move. Enforce this at
  the consultation boundary, not in generic FEN utilities.
- Restore persisted games from `games.current_fen`; do not replay consultation
  games from the standard starting position.
- LLM endpoints require `LLM_ENDPOINT` and `LLM_MODEL`; there is no provider
  default.
- `cm-chessboard` integration requires narrowly scoped lint suppressions for
  untyped events and latest-callback refs. Do not broaden them.
