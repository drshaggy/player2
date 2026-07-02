# Go-To-Market Plan (Solo Dev, Self-Funded)

Written 2026-07-02. Companion to `MVP_ROADMAP.md` (build plan) — this is the
business plan: positioning, pricing, unit economics, cost budget, LLM provider
decision, launch sequence, and kill/scale criteria.

**Grounding:** token figures below were measured by running the repo's actual
prompt builders (`SYSTEM_PROMPTS.moveSelection` + `generateAsciiBoard` /
`generateSemanticState` with a representative mid-game position and 11
candidates). Production `llm_usage` telemetry is currently **empty** because
`SUPABASE_SERVICE_ROLE_KEY` was never set in Vercel prod (see MVP_ROADMAP
T0.6) — once that's fixed, replace these estimates with `npm run usage:stats`
real numbers.

---

## 1. Product & positioning

**One-liner:** *An AI chess coach that plays against you — tell it what you
want to work on, and it sets the board, plays the line, and explains every move.*

**Who it's for (ICP):** adult improvers, roughly 600–1600 ELO, who:
- are stuck between "free engine says +0.3" (no explanation) and "$40–100/hr
  human coach" (can't afford weekly),
- want *directed practice* ("drill the Caro-Kann", "punish my endgame blunders"),
  not another puzzle app.

**Differentiation** (what competitors don't do):
- **Consultation-first**: the session starts with a conversation about your
  goal; the coach sets up the exact position (opening line from the Lichess
  masters DB) and plays it against you.
- **Coaching during play**: every AI move comes with natural-language reasoning;
  you can ask questions mid-game.
- Chess.com bots play, but don't coach. Aimchess/Chessable analyze/teach, but
  don't *play you*. DecodeChess explains, but doesn't run goal-driven sessions.

**Positioning sentence for the landing page:**
> "Practice with purpose. Player 2 is the sparring partner that listens —
> name an opening or a weakness, and it builds the session around it."

---

## 2. Pricing & packaging

Keep it brutally simple: **one free tier, one paid tier.**

| | Free | Pro |
|---|---|---|
| Price | $0 | **$8/mo** or **$59/yr** (early-adopter anchor, ~38% off) |
| Games | limited (see below) | unlimited |
| Engine depth | 12 | 18 |
| Coach chat | during your free game(s) | unlimited |

- **$8/mo rationale:** below chess.com Diamond ($14.99) so it reads as an
  *addition* to their stack, not a replacement; far below any human coaching;
  high enough that 100 subscribers = $800 MRR is a real business signal.
  Solo-dev COGS is ~2¢/game (§3), so price is set by perceived value, not cost.
- **Free-tier flag (repeat of MVP_ROADMAP strategic flag):** the planned
  *1 lifetime game* protects cost but strangles the funnel — a user who plays
  one 10-minute game and hits a paywall has not formed a habit. At ~2¢/game the
  cost argument is weak. **Recommendation: 3 lifetime free games** (still a
  hard, simple gate; `FREE_TIER_GAME_LIMIT = 3`). Revisit with real conversion
  data. Do not build metered/weekly resets for MVP — lifetime count is one
  integer comparison.
- **Payments:** Stripe + Stripe Tax per MVP_ROADMAP Phase 3. *Alternative for a
  solo dev who doesn't want VAT/sales-tax administration:* a merchant of record
  (Paddle or Lemon Squeezy, ~5% + 50¢) files taxes for you. Stripe is cheaper
  (~2.9% + 30¢) but you own tax compliance (Stripe Tax automates calculation,
  not registration). Decision point at Phase 3 — if selling into the EU/UK from
  day one, MoR is the lower-stress choice; the roadmap's route structure is the
  same either way.

---

## 3. Unit economics (measured prompt sizes × verified Cerebras pricing)

### Token cost per game

Measured/derived per-call figures:

| Call type | Prompt (in) | Completion (out) | Per game |
|---|---|---|---|
| `/api/move` (AI move pick + commentary) | ~650 tok (measured 590 system + scaffolding) | ~130 tok | ~40 calls |
| `/api/chat` consultation | ~860 tok (with opening menu) | ~200 tok | ~3 calls |
| `/api/chat` in-game coaching | ~1,000 tok avg (history grows each msg) | ~150 tok | ~10 calls |

**Per-game total: ≈ 39k input + 7.5k output ≈ 46k tokens.**

On Cerebras `gpt-oss-120b` (pay-as-you-go, verified 2026-07: **$0.35/M input,
$0.75/M output**):

> 39k × $0.35/M + 7.5k × $0.75/M ≈ **$0.019 → call it 2¢ per game.**

### What that means

| Scenario | LLM cost |
|---|---|
| Free user (3 lifetime games) | ~6¢, once |
| Typical paid user (8 games/mo) | ~$0.16/mo |
| Heavy paid user (30 games/mo + lots of chat) | ~$0.75/mo |
| 1,000 free signups (worst case, all play 3 games) | ~$60, once |

At $8/mo, even the heavy user is **<10% COGS**. Stripe's ~$0.53/txn on $8 costs
more than the LLM does. The business risk is not unit economics — it's
distribution.

**Cost-control note for the backlog:** the in-game chat path sends the *entire*
`game_chat` history every message (`/api/chat` route, history query). Cap it at
the last ~12 messages when convenient; at 2¢/game it is not urgent.

### Break-even

Fixed costs at launch are ~$56–66/mo (§5) → **~9 paid subscribers covers
everything.** 100 subscribers ≈ $800 MRR ≈ $730/mo net of fees and infra.

---

## 4. LLM provider: Cerebras — yes, with a hedge

**Current state:** prod runs on `opencode.ai/zen` with `deepseek-v4-flash-free`
— a free endpoint with no SLA and no contract. Fine for a hackathon; not a
dependency a paid product can keep. This must change before charging money.

**Why Cerebras fits this product specifically:**
- **Speed is a product feature here, not vanity.** The AI's move + commentary
  happens synchronously between the player's move and the reply; it's the most
  latency-felt moment in the app. Cerebras serves gpt-oss-120b at ~3,000
  tok/s — commentary lands in well under a second. That *feels* like playing a
  person, and it's the demo moment for launch videos.
- **Drop-in:** OpenAI-compatible chat completions; the app already takes
  `LLM_ENDPOINT` + `LLM_MODEL` + `LLM_API_KEY`. Migration is an env-var change,
  zero code.
- **Architecture protects you from model weakness:** the LLM only *picks from
  engine/book/masters candidates* (`runMovePipeline`, 422 on bad index) — chess
  strength comes from Stockfish/Lichess, the LLM supplies judgment + prose. So
  gpt-oss-120b's chess ability is not load-bearing.
- **Costs:** free tier = 1M tokens/day (≈20 games/day) — covers all development
  and private beta *traffic volume*. Self-serve Developer tier from $10 with
  ~10× rate limits for launch.

**The constraint to watch is rate limits, not tokens:** free tier is ~5 req/min
per key — one API key shared across users means two concurrent games can hit
it. Plan: **develop on the free tier; move to the paid Developer tier at public
beta** (rate limit ceiling ~10×; check the current limit against expected
concurrent games — each AI move = 1 request, a concurrent game ≈ 1 req/15–30s).

**Hedge (do this, it's nearly free):** keep the provider abstraction exactly as
generic as it is today. Add a documented fallback config in `.env.example`
comments: OpenRouter (`openai/gpt-oss-120b` is ~the same price there, many
providers behind one API). If Cerebras deprecates a model or rate-limits bite,
recovery is an env-var flip + redeploy. Test the app against both providers
once during Phase 1 so the flip is known-good.

**Model choice on Cerebras:** `gpt-oss-120b` ($0.35/$0.75). GLM-4.7 is ~4×
the price ($2.25/$2.75) and buys nothing for this candidate-picking
architecture. Re-run the eval (play 5 games, judge commentary quality) before
launch; per-game cost at GLM prices would still only be ~10¢ if quality demands it.

---

## 5. Cost budget (all your own money — phased so spend follows validation)

### One-time / annual

| Item | Cost | When |
|---|---|---|
| Domain (e.g. player2.gg / getplayer2.com) | ~$12–30/yr | now |
| Company formation (optional; e.g. UK Ltd £12–50, US LLC $50–500 by state) | optional | before real revenue, not before |
| Everything else | $0 | — |

### Monthly fixed, by phase

| Service | Dev / private beta (now → Phase 2) | Public launch (Phase 4+) | Notes |
|---|---|---|---|
| Vercel | $0 (Hobby) | **$20 (Pro)** | Hobby prohibits commercial use — upgrade the day payments go live, not before |
| Supabase | $0 (free tier) | **$25 (Pro)** | free tier pauses after ~1 wk inactivity + no backups; Pro when strangers' data matters |
| Cerebras | $0 (1M tok/day free) | **~$10 entry, PAYG** | see §4; usage at even 5k games/mo ≈ $100 (that's a *good* problem) |
| Stockfish (percy.network) | ~$0 (own hardware + electricity) | ~$0 | chess-api.com fallback already built |
| Sentry | $0 (free tier) | $0 | 5k errors/mo free is plenty |
| Email | $0 | $0 | Google OAuth only; Stripe sends receipts |
| Stripe | — | ~3% + 30¢/txn (or MoR ~5%) | variable |
| Uptime monitor | $0 (UptimeRobot free) | $0 | |
| **Total fixed** | **~$1/mo** | **~$56–66/mo** | |

### 12-month worst case (product flops, you keep it alive anyway)

~2 months beta ($0) + 10 months launched (~$60/mo) + domain ≈ **~$650/yr
all-in downside**. That is the maximum bet. Upside: 9 subs = free, 100 subs =
~$730/mo net.

### Spend guardrails (set these, they're free)

- Cerebras: usage alert + hard monthly cap in the dashboard ($25 to start).
- Vercel: spend management cap.
- Supabase: free tier hard-stops by itself; on Pro, set spend cap ON.
- The MVP_ROADMAP Phase 0 auth/rate-limit work **is** the real spend guardrail —
  do not launch without it.

---

## 6. Launch sequence (tied to MVP_ROADMAP phases)

### Stage 0 — now (parallel with Phase 0–1 build)
- Buy the domain. Point Vercel at it (prod URL with `vercel.app` in it reads
  as a toy).
- Set `SUPABASE_SERVICE_ROLE_KEY` in Vercel prod (MVP_ROADMAP T0.6) so real
  usage data starts accumulating for the unit-economics model.
- Start a launch list: a one-page "coming soon + email box" is optional; your
  time is better spent on the beta.

### Stage 1 — private beta (~15–30 people, after Phase 2 = beta checkpoint)
- Recruit: friends, your chess club/Discord, 1 post in r/chessbeginners
  ("I built an AI coach that sets up openings and plays them against you —
  looking for 20 testers"). Beginners subs are friendlier to WIP tools than
  r/chess.
- Instrument first: Sentry + basic funnel events (signup → consultation →
  transition → game finished → 2nd game). You cannot interpret a beta without
  the funnel.
- Success bar to proceed: >50% of signups finish a game; >25% come back for a
  second unprompted; commentary quality doesn't get laughed at.

### Stage 2 — public free launch (after Phase 4 landing/legal/observability)
Channels, in order of expected value for this product:
1. **Short video demos** — the consultation → board-sets-itself → instant
   coached reply loop is inherently demoable. 30–60s clips for r/chess,
   X/Twitter chess community, TikTok/Shorts. The Cerebras speed is the hook.
2. **Reddit**: r/chessbeginners, r/chess (read each sub's self-promo rules;
   lead with the story — "solo dev, built an AI sparring coach" — not a sales
   pitch).
3. **Hacker News Show HN**: the architecture story (LLM picks from
   Stockfish/masters candidates, consultation phase, self-hosted engine) is
   genuinely HN-shaped. Weekday morning US time.
4. **Product Hunt**: fine, one morning's effort, don't over-invest.
5. **Lichess forum / chess Discords**: participate, don't spam.

### Stage 3 — paid launch (after Phase 3 billing, ~2–4 weeks of free data)
- Flip billing on with the free tier at 3 games. Grandfather nothing — beta
  users hit the same gate (they had unlimited during beta; that was the reward).
- Email/DM the beta list personally: founder-note + early-adopter annual $59.

### Stage 4 — the compounding channel: programmatic SEO (post-launch)
This is the durable wedge and the repo already has the machinery
(`openingLineFinder.ts` + its `OPENING_NAMES` registry): generate a landing page per
opening — */practice/caro-kann-defense*: "Practice the Caro-Kann against an AI
coach", with the line, a board preview, one-click "start this session".
~50–100 pages targeting "practice [opening] online" long-tail searches that
chess.com/Chessable don't specifically own. Cheap to build off existing code,
compounds for years. **This, not ads, is the growth plan** — paid acquisition
at $8/mo pricing doesn't pencil for a solo dev.

---

## 7. Metrics, milestones, kill/scale criteria

Track from private beta (funnel events + `llm_usage` + Stripe):

| Metric | Healthy | Worrying |
|---|---|---|
| Consultation → game transition | >70% | <40% (consultation is confusing) |
| Signup → finished 1st game | >50% | <25% |
| Week-1 return (2nd session) | >25% | <10% |
| Free → paid conversion | 2–5% | <1% after 500+ free users |
| Churn (monthly, paid) | <8% | >15% |

**Milestones / decision gates:**
- **M1 (beta +4 wks):** retention bar met → proceed to public launch. Missed →
  fix the core loop before spending launch ammunition (you get one Show HN).
- **M2 (paid +8 wks):** ≥20 paid ($160 MRR) → keep going, start SEO stage.
- **M3 (12 months):** ≥$500 MRR → sustainable side business, consider next
  bets (mobile PWA polish, more session types). Under $100 MRR with flat
  growth → the $650/yr downside says you can afford to keep it as a portfolio
  piece, but stop feature investment; the market said no.

---

## 8. Risks

| Risk | Exposure | Mitigation |
|---|---|---|
| LLM budget abuse (open endpoints) | your card | MVP_ROADMAP Phase 0 is mandatory pre-launch; provider hard cap |
| Cerebras model deprecation / rate limits | outage or forced migration | generic OpenAI-compatible config + tested OpenRouter fallback (§4) |
| percy.network (home server) downtime | degraded play (no engine eval) | existing chess-api.com fallback + book/legal-move candidates; uptime monitor on `/api/health` |
| Free-endpoint dependency (opencode.ai) today | silent breakage | migrate to Cerebras during Phase 1, delete the free endpoint from prod env |
| Prompt injection via chat (users making the coach misbehave) | embarrassment > cost | rate limits cap cost; content is 1:1 (not public); revisit if screenshots start circulating |
| Chess.com/Lichess ship the same feature | market squeeze | ship fast, own the "directed practice" niche + SEO pages; a solo dev outruns a roadmap committee for a while |
| Solo-dev burnout / bus factor | product stalls | phased spend means low burn while paused; everything is documented in-repo for agent-assisted development |
| Tax/VAT on digital subscriptions | admin pain, penalties | Stripe Tax or merchant-of-record decision at Phase 3 (§2) |

---

## 9. This week's actions (concrete)

1. Set `SUPABASE_SERVICE_ROLE_KEY` in Vercel prod (T0.6) — telemetry on.
2. Start MVP_ROADMAP Phase 0 (T0.1–T0.5).
3. Create Cerebras account (free tier), point local dev at
   `https://api.cerebras.ai/v1/chat/completions` + `gpt-oss-120b`, play 5
   games, judge commentary quality vs the current DeepSeek endpoint.
4. Buy the domain.
5. Decide the free-tier number (recommendation: 3 lifetime games) so Phase 1
   T1.5 can hardcode the constant.
