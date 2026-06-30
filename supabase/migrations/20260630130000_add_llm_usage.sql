-- Track per-call LLM token usage for cost monitoring / optimisation.
-- Server-side telemetry only: rows are inserted by the service role from
-- API routes; no client-side INSERT policy is granted.
CREATE TABLE public.llm_usage (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  route TEXT NOT NULL CHECK (route IN ('/api/move', '/api/chat')),
  model TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL,
  completion_tokens INTEGER NOT NULL,
  total_tokens INTEGER NOT NULL,
  game_id UUID REFERENCES public.games(id) ON DELETE SET NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

-- Time-series lookup for stats scripts
CREATE INDEX idx_llm_usage_created_at ON public.llm_usage(created_at DESC);
-- Per-game rollups
CREATE INDEX idx_llm_usage_game_id ON public.llm_usage(game_id);
-- Per-route filtering
CREATE INDEX idx_llm_usage_route ON public.llm_usage(route);

-- RLS: enable but grant no client policies — service role bypasses RLS.
-- Players cannot read raw usage rows (server telemetry); the stats script
-- uses the service role to aggregate.
ALTER TABLE public.llm_usage ENABLE ROW LEVEL SECURITY;

-- Grant read for the stats script / dashboard (service role only via RLS bypass)
GRANT SELECT ON public.llm_usage TO anon, authenticated;