import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requestAIMove } from './moveClient';

const { mockGetSession } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getSession: mockGetSession },
  },
}));

describe('requestAIMove', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'current-session-token' } },
      error: null,
    });
  });

  it('sends the current Supabase session token to /api/move', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response());
    vi.stubGlobal('fetch', fetchMock);
    const body = { fen: 'test-fen', candidates: [] };

    await requestAIMove(body);

    expect(mockGetSession).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith('/api/move', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer current-session-token',
      },
      body: JSON.stringify(body),
    });
  });

  it('does not call /api/move without a current session token', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(requestAIMove({})).rejects.toThrow('Authentication required');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
