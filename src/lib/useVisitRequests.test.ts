import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { subscribeToTable } from './realtimeSubscription';
import { useVisitRequests } from './useVisitRequests';

const query = vi.hoisted(() => ({
  from: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  abortSignal: vi.fn(),
}));
vi.mock('./supabase', () => ({ getSupabase: () => query }));
vi.mock('./realtimeSubscription', () => ({ subscribeToTable: vi.fn() }));

const unsubscribe = vi.fn();
const row = {
  id: 'request',
  variation_id: 'large',
  source_survey_item_id: 'medium',
  size: 'L',
  request_kind: 'size_swap',
  status: 'pending',
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(subscribeToTable).mockReturnValue({ unsubscribe });
  query.abortSignal.mockResolvedValue({ data: [row] });
});

it('reads only visit requests and reconciles status changes and manual refreshes', async () => {
  const { result, unmount } = renderHook(() => useVisitRequests('visit'));
  const refresh = result.current.refresh;
  await waitFor(() =>
    expect(result.current.requests).toEqual([
      {
        id: 'request',
        variationId: 'large',
        sourceSurveyItemId: 'medium',
        size: 'L',
        requestKind: 'size_swap',
        status: 'pending',
      },
    ]),
  );
  expect(query.from).toHaveBeenCalledWith('item_requests');
  expect(query.eq).toHaveBeenCalledWith('session_token', 'visit');
  const subscription = vi.mocked(subscribeToTable).mock.calls[0][0];
  expect(subscription.filter).toBe('session_token=eq.visit');
  query.abortSignal.mockResolvedValue({
    data: [
      { ...row, status: 'fulfilled' },
      {
        ...row,
        id: 'other',
        variation_id: 'other',
        request_kind: 'recommendation',
        status: 'cancelled',
      },
    ],
  });
  await act(async () => subscription.onChange());
  expect(result.current.requests.map((r) => r.status)).toEqual(['fulfilled', 'cancelled']);
  expect(result.current.requests[1].requestKind).toBe('recommendation');
  expect(result.current.refresh).toBe(refresh);
  query.abortSignal.mockResolvedValue({ data: [] });
  await act(async () => refresh());
  expect(result.current.requests).toEqual([]);
  unmount();
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it('discards old responses, clears results on exit, and stays idle without a token', async () => {
  let finish!: (value: unknown) => void;
  query.abortSignal.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { result, rerender } = renderHook((token: string | undefined) => useVisitRequests(token), {
    initialProps: 'old' as string | undefined,
  });
  const staleRefresh = result.current.refresh;
  rerender('new');
  await waitFor(() => expect(result.current.requests).toHaveLength(1));
  await act(async () => finish({ data: [{ ...row, id: 'old' }] }));
  expect(result.current.requests[0].id).toBe('request');
  staleRefresh();
  rerender(undefined);
  result.current.refresh();
  expect(result.current.requests).toEqual([]);
  expect(unsubscribe).toHaveBeenCalledTimes(2);
  expect(query.eq.mock.calls).toEqual([
    ['session_token', 'old'],
    ['session_token', 'new'],
  ]);
});

it('retains saved receipts during a slow refresh and reconciles them with the server', async () => {
  let resolve!: (value: unknown) => void;
  query.abortSignal.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const { result, rerender } = renderHook((token) => useVisitRequests(token), {
    initialProps: 'a',
  });
  expect(result.current.unchecked).toBe(true);
  act(() =>
    result.current.trackRequest({
      sourceSurveyItemId: 'medium',
      variationId: 'large',
      size: 'L',
      requestKind: 'size_swap',
      title: 'Jacket',
    }),
  );
  expect(result.current.requests).toMatchObject([{ status: 'pending', title: 'Jacket' }]);
  query.abortSignal.mockResolvedValueOnce({ data: [{ ...row, status: 'fulfilled' }] });
  await act(async () => resolve({ data: [] }));
  expect(result.current.requests).toMatchObject([{ status: 'fulfilled', title: 'Jacket' }]);
  expect(result.current.unchecked).toBe(false);
  query.abortSignal.mockResolvedValue({ data: [] });
  rerender('b');
  expect(result.current.requests).toEqual([]);
  await waitFor(() => expect(result.current.unchecked).toBe(false));
});
