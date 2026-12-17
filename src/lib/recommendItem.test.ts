import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchRecommendations } from './recommendItem';
import { getSupabase } from './supabase';

vi.mock('./supabase', () => ({ getSupabase: vi.fn() }));

const input = {
  selectedItemId: 'jacket-m',
  ratings: { fabric: 5, fit: 4, colour: 3, price: 3 },
} as const;
const jacket = {
  item_id: 'jacket-m', style_id: 'jacket', title: 'Windbreaker', brand: 'Nike',
  size: 'M', color_label: 'Black', material_label: 'Nylon', apparel_type: 'Jackets',
  image_path: 'items/jacket.png', price: 120,
};
const match = {
  ...jacket, item_id: 'jacket-l', size: 'L', in_stock: 2,
  reasons: ['One size up from M.'], matched_rules: ['size_swap'],
};
const abortSignal = vi.fn();
const rpc = vi.fn(() => ({ abortSignal }));

beforeEach(() => {
  vi.mocked(getSupabase).mockReturnValue({ rpc } as unknown as ReturnType<typeof getSupabase>);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  abortSignal.mockReset();
});

describe('recommendations', () => {
  it('sends only the variation and ratings and keeps the ranked in-stock alternatives', async () => {
    abortSignal.mockResolvedValue({
      data: {
        current_item: jacket,
        recommendations: [
          { ...match, item_id: 'empty', in_stock: 0 },
          { ...match, item_id: jacket.item_id },
          match,
        ],
      },
      error: null,
    });
    const result = await fetchRecommendations(input);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('recommend_items', {
      p_variation_id: jacket.item_id, p_fabric: 5, p_fit: 4, p_colour: 3, p_price: 3,
    });
    expect(result).toMatchObject({
      status: 'ok',
      result: {
        currentItem: { itemId: jacket.item_id },
        items: [{ itemId: 'jacket-l', inStock: 2, reasons: match.reasons }],
      },
    });
  });

  it('requests item-only matches without inventing ratings after a reload', async () => {
    abortSignal.mockResolvedValue({ data: { current_item: jacket, recommendations: [] } });
    await fetchRecommendations({ selectedItemId: jacket.item_id, ratings: null });
    expect(rpc).toHaveBeenCalledExactlyOnceWith('recommend_items', {
      p_variation_id: jacket.item_id, p_fabric: null, p_fit: null, p_colour: null, p_price: null,
    });
  });

  it('distinguishes no appropriate stock from a missing catalog item', async () => {
    abortSignal.mockResolvedValueOnce({ data: { current_item: jacket, recommendations: [] } })
      .mockResolvedValueOnce({ data: null });
    await expect(fetchRecommendations(input)).resolves.toMatchObject({
      status: 'ok', result: { items: [] },
    });
    await expect(fetchRecommendations(input)).resolves.toMatchObject({ status: 'error' });
  });

  it('does not contact a service without Supabase configuration', async () => {
    vi.mocked(getSupabase).mockReturnValue(null);
    await expect(fetchRecommendations(input)).resolves.toMatchObject({ status: 'unavailable' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('bounds both slow attempts within the five-second display target', async () => {
    vi.useFakeTimers();
    abortSignal.mockImplementation((signal: AbortSignal) => new Promise(resolve => {
      signal.addEventListener('abort', () => resolve({ error: { message: 'aborted' } }));
    }));
    const call = fetchRecommendations(input);
    await vi.advanceTimersByTimeAsync(4_501);
    expect(abortSignal).toHaveBeenCalledTimes(2);
    await expect(call).resolves.toMatchObject({ status: 'error', message: expect.stringMatching(/too long/) });
  });

  it('cancels without retrying when a different shopper takes the room', async () => {
    const stop = new AbortController();
    abortSignal.mockImplementation((signal: AbortSignal) => new Promise(resolve => {
      signal.addEventListener('abort', () => resolve({ error: { message: 'failed to fetch' } }));
    }));
    const call = fetchRecommendations({ ...input, signal: stop.signal });
    stop.abort();
    await expect(call).resolves.toMatchObject({ status: 'error', message: 'Request cancelled.' });
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
