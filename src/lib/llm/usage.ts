import { createClient } from '@supabase/supabase-js';

type LLMUsage = {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
};

type LogUsageInput = {
  route: '/api/move' | '/api/chat';
  model: string;
  usage?: LLMUsage;
  gameId?: string | null;
  userId?: string | null;
};

/**
 * Persist a single LLM call's token usage to the `llm_usage` table.
 *
 * Fire-and-forget: never throws, never blocks the response, no-ops when
 * SUPABASE_SERVICE_ROLE_KEY is unset (so unit tests pass without wiring).
 * Privileged insert via service role bypasses RLS.
 */
export function logLLMUsage({ route, model, usage, gameId, userId }: LogUsageInput): void {
  if (!usage) return;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!serviceKey || !supabaseUrl) return;

  // Fire-and-forget — do not await. Errors are swallowed (telemetry only).
  void (async () => {
    try {
      const admin = createClient(supabaseUrl, serviceKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { error } = await admin.from('llm_usage').insert({
        route,
        model,
        prompt_tokens: usage.prompt_tokens,
        completion_tokens: usage.completion_tokens,
        total_tokens: usage.total_tokens,
        game_id: gameId ?? null,
        user_id: userId ?? null,
      });
      if (error) console.error('[llm_usage] insert failed:', error.message);
    } catch (err) {
      console.error('[llm_usage] insert threw:', err instanceof Error ? err.message : err);
    }
  })();
}