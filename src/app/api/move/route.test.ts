import { beforeEach, describe, it, expect, vi } from 'vitest';
import { POST } from '@/app/api/move/route';

const { mockGetUser, mockLogLLMUsage } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockLogLLMUsage: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    auth: { getUser: mockGetUser },
  })),
}));

vi.mock('@/lib/llm/usage', () => ({
  logLLMUsage: mockLogLLMUsage,
}));

vi.mock('@/lib/services/lichess', () => ({
  getMasterOpeningMoves: vi.fn().mockResolvedValue([]),
  getMasterOpeningMovesByFen: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/lib/config/llm', () => ({
  LLM_CONFIG: {
    endpoint: 'https://test-llm.example.com/v1/chat/completions',
    model: 'test-model',
  },
}));

vi.mock('next/server', async () => {
  const actual = await vi.importActual('next/server');
  return {
    ...actual,
    NextResponse: {
      json: (data: unknown, init?: { status?: number }) => ({
        status: init?.status || 200,
        json: async () => data,
      }),
    },
  };
});

const mockLlmResponse = (selectedMoveIndex: number, commentary: string) => ({
  ok: true,
  status: 200,
  json: async () => ({
    choices: [{ message: { content: JSON.stringify({ selectedMoveIndex, commentary }) } }],
  }),
  text: async () => JSON.stringify({ selectedMoveIndex, commentary }),
  clone: () => ({
    json: async () => ({}),
  }),
});

const makeRequest = (payload: unknown, authorization = 'Bearer valid-token') => ({
  headers: new Headers(authorization ? { Authorization: authorization } : {}),
  json: vi.fn().mockResolvedValue(payload),
}) as unknown as Parameters<typeof POST>[0];

describe('Move API Route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.LLM_API_KEY = 'test-key';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test-project.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
    mockGetUser.mockResolvedValue({
      data: { user: { id: 'user-123' } },
      error: null,
    });
  });

  it('returns 401 before reading the body or calling an external service when the JWT is missing', async () => {
    const req = makeRequest({}, '');
    global.fetch = vi.fn();

    const response = await POST(req);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Authentication token required' });
    expect(req.json).not.toHaveBeenCalled();
    expect(mockGetUser).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('returns 401 before reading the body or calling an external service when Supabase rejects the JWT', async () => {
    const req = makeRequest({}, 'Bearer invalid-token');
    mockGetUser.mockResolvedValue({
      data: { user: null },
      error: new Error('invalid JWT'),
    });
    global.fetch = vi.fn();

    const response = await POST(req);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Invalid authentication token' });
    expect(mockGetUser).toHaveBeenCalledWith('invalid-token');
    expect(req.json).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('should handle Caro-Kann Goal Alignment scenario', async () => {
    const payload = {
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      candidates: [
        { move: 'e5', score: '0.3', depth: 10, from: 'e7', to: 'e5' },
        { move: 'c5', score: '0.4', depth: 10, from: 'c7', to: 'c5' },
        { move: 'e6', score: '0.5', depth: 10, from: 'e7', to: 'e6' },
        { move: 'c6', score: '0.1', depth: 10, from: 'c7', to: 'c6' },
      ],
      persona: 'balanced',
      sessionGoal: 'Practice the Caro-Kann Defense',
    };

    global.fetch = vi.fn().mockResolvedValue(mockLlmResponse(1, 'Solid move.'));

    const req = makeRequest(payload);

    const response = await POST(req);
    expect(response.status).toBe(200);

    const data = await response.json();
    expect(data).toHaveProperty('move');
  });

  it('should handle No Goal (Standard Play) scenario', async () => {
    const payload = {
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      candidates: [
        { move: 'e5', score: '0.3', depth: 10, from: 'e7', to: 'e5' },
        { move: 'c5', score: '0.4', depth: 10, from: 'c7', to: 'c5' },
      ],
      persona: 'aggressive',
      sessionGoal: '',
    };

    global.fetch = vi.fn().mockResolvedValue(mockLlmResponse(1, 'Aggressive!'));

    const req = makeRequest(payload);

    const response = await POST(req);
    expect(response.status).toBe(200);

    const data = await response.json();
    expect(data).toHaveProperty('move');
  });

  it('returns 422 with debug payload when LLM returns an out-of-range index', async () => {
    const payload = {
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      candidates: [
        { move: 'e5', score: '0.3', depth: 10, from: 'e7', to: 'e5' },
        { move: 'c5', score: '0.4', depth: 10, from: 'c7', to: 'c5' },
      ],
      persona: 'aggressive',
      sessionGoal: '',
    };

    // LLM picks index 99 — out of range. Must NOT silently fall back to move 1.
    global.fetch = vi.fn().mockResolvedValue(mockLlmResponse(99, 'Bad pick'));

    const req = makeRequest(payload);

    const response = await POST(req);
    expect(response.status).toBe(422);

    const data = await response.json();
    expect(data.error).toMatch(/out-of-range/);
    expect(data.candidateCount).toBe(2);
    expect(data.llmResponse).toContain('99');
  });

  it('returns 422 when LLM response is missing selectedMoveIndex', async () => {
    const payload = {
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      candidates: [{ move: 'e5', score: '0.3', depth: 10, from: 'e7', to: 'e5' }],
      persona: 'aggressive',
      sessionGoal: '',
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ commentary: 'no index here' }) } }],
      }),
      text: async () => JSON.stringify({ commentary: 'no index here' }),
    });

    const req = makeRequest(payload);

    const response = await POST(req);
    expect(response.status).toBe(422);
    const data = await response.json();
    expect(data.error).toMatch(/missing selectedMoveIndex/);
  });

  it('retains the response contract and attributes usage to the authenticated user', async () => {
    const payload = {
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      candidates: [{ move: 'e5', score: '0.3', depth: 10, from: 'e7', to: 'e5' }],
      persona: 'balanced',
      sessionGoal: '',
      gameId: 'game-123',
    };
    const llmPayload = {
      choices: [{ message: { content: JSON.stringify({ selectedMoveIndex: 1, commentary: 'Solid.' }) } }],
      usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
    };
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => llmPayload,
      text: async () => JSON.stringify(llmPayload),
      clone: () => ({ json: async () => llmPayload }),
    });

    const response = await POST(makeRequest(payload));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      move: { from: 'e7', to: 'e5', promotion: 'q', san: 'e5' },
      commentary: 'Solid.',
    });
    expect(mockLogLLMUsage).toHaveBeenCalledWith({
      route: '/api/move',
      model: 'test-model',
      usage: llmPayload.usage,
      gameId: 'game-123',
      userId: 'user-123',
    });
  });
});
