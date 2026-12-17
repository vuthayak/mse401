import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeInsightFact } from '../test/fixtures';
import { fetchSurveyCInsights } from './fetchSurveyCInsights';

// Exercise the real SDK's range, count and response handling without a network.
const http = vi.fn<typeof fetch>();

function page(rows: unknown[], total: number, offset = 0) {
  const range = rows.length ? `${offset}-${offset + rows.length - 1}` : '*';
  return Response.json(rows, { headers: { 'Content-Range': `${range}/${total}` } });
}

const fact = makeInsightFact({
  selected_item: 'nike-windrunner-black-m',
  created_at: '2026-07-27T00:00:00Z',
  intent: 'YES',
  fabric: 4, fit: 3, colour: 3, price: 4,
});
const { sum_fit, ...fields } = fact;
const raw = { ...fields, response_count: '1', sum_fit_health: String(sum_fit) };

beforeEach(() => {
  http.mockReset();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test-only');
  vi.stubGlobal('fetch', http);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('fetchSurveyCInsights', () => {
  it('loads all ordered facts when the server caps a page below the requested size', async () => {
    http.mockResolvedValueOnce(page([raw], 2))
      .mockResolvedValueOnce(page([{ ...raw, selected_item: 'other' }], 2, 1));
    const result = await fetchSurveyCInsights();
    expect(result).toEqual({ status: 'ok', rows: [fact, { ...fact, selected_item: 'other' }] });
    expect(http).toHaveBeenCalledTimes(2);
    for (const [offset, [url, options]] of http.mock.calls.entries()) {
      const rpc = new URL(String(url));
      expect(rpc.pathname).toBe('/rest/v1/rpc/get_survey_c_insights_rows');
      expect(rpc.searchParams.get('order')).toBe('created_at.asc,selected_item.asc,intent.asc');
      expect(rpc.searchParams.get('offset')).toBe(String(offset));
      expect(rpc.searchParams.get('limit')).toBe('1000');
      expect(new Headers(options?.headers).get('Prefer')).toContain('count=exact');
    }
  });

  it('reads decimal prices from the RPC and preserves missing catalog matches', async () => {
    http.mockResolvedValueOnce(page([
      { ...raw, unit_price: '119.85' }, { ...raw, selected_item: 'retired', unit_price: null },
    ], 2));
    expect(await fetchSurveyCInsights()).toEqual({
      status: 'ok',
      rows: [{ ...fact, unit_price: 119.85 }, { ...fact, selected_item: 'retired', unit_price: null }],
    });
  });

  it('accepts a verified empty response', async () => {
    http.mockResolvedValueOnce(page([], 0));
    expect(await fetchSurveyCInsights()).toEqual({ status: 'ok', rows: [] });
  });

  it('rejects legacy fit data even when the directional sum resembles a valid score', async () => {
    http.mockResolvedValueOnce(page([fact], 1));
    expect(await fetchSurveyCInsights()).toMatchObject({ status: 'error', message: expect.stringMatching(/update/i) });
  });

  it('never publishes a partial snapshot on a page error or a changed count', async () => {
    for (const failedPage of [
      Response.json({ message: 'permission denied' }, { status: 403 }),
      page([raw], 3, 1),
      page([], 2),
      Response.json([raw]),
    ]) {
      http.mockResolvedValueOnce(page([raw], 2)).mockResolvedValueOnce(failedPage);
      expect(await fetchSurveyCInsights()).toMatchObject({ status: 'error' });
    }
  });
});
