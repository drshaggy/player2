import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { LLM_CONFIG } from '@/lib/config/llm';
import { runMovePipeline, type ChatMessage } from '@/lib/pipeline/movePipeline';
import { logLLMUsage } from '@/lib/llm/usage';

export const runtime = 'edge';

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization');
    const [scheme, token, ...extraParts] = authHeader?.trim().split(/\s+/) ?? [];

    if (scheme?.toLowerCase() !== 'bearer' || !token || extraParts.length > 0) {
      return NextResponse.json({ error: 'Authentication token required' }, { status: 401 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) {
      return NextResponse.json({ error: 'Supabase Auth not configured' }, { status: 500 });
    }

    const authClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);

    if (authError || !user) {
      return NextResponse.json({ error: 'Invalid authentication token' }, { status: 401 });
    }

    const body = await req.json();
    const { fen, candidates, persona = 'aggressive', messages = [], sessionGoal, history = '' } = body;
    const API_KEY = process.env.LLM_API_KEY;

    if (!API_KEY) {
      return NextResponse.json({ error: 'LLM_API_KEY not configured' }, { status: 500 });
    }

    console.log('Calling LLM at endpoint:', LLM_CONFIG.endpoint);

    const result = await runMovePipeline(
      { fen, candidates, persona, messages, sessionGoal, history },
      {
        apiKey: API_KEY,
        fetchLLM: async (_systemPrompt: string, llmMessages: ChatMessage[]) => {
          const res = await fetch(LLM_CONFIG.endpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${API_KEY}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: LLM_CONFIG.model,
              messages: llmMessages,
              response_format: { type: 'json_object' },
            }),
          });
          // Persist token usage (fire-and-forget; non-fatal if it fails).
          // Clone so the pipeline can still await .json() downstream.
          try {
            const clone = res.clone();
            const data = await clone.json();
            if (data?.usage) {
              logLLMUsage({
                route: '/api/move',
                model: LLM_CONFIG.model,
                usage: data.usage,
                gameId: typeof body.gameId === 'string' ? body.gameId : null,
                userId: user.id,
              });
            }
          } catch {
            // ignore — telemetry must not break the move pipeline
          }
          return res;
        },
      },
    );

    switch (result.status) {
      case 'ok':
        return NextResponse.json({ move: result.move, commentary: result.commentary });
      case 'no-candidates':
        return NextResponse.json({ error: result.error }, { status: 400 });
      case 'bad-index':
        console.error(`Bad LLM index (${result.candidateCount} candidates):`, result.llmResponse);
        return NextResponse.json(
          { error: result.error, llmResponse: result.llmResponse, candidateCount: result.candidateCount },
          { status: 422 },
        );
      case 'llm-error':
        console.error('LLM error in /api/move:', result.error);
        return NextResponse.json({ error: result.error }, { status: 500 });
    }
  } catch (error: unknown) {
    console.error('Error in /api/move:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal Server Error' }, { status: 500 });
  }
}
