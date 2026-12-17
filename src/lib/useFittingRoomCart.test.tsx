import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCart } from '../test/fixtures';
import {
  CART_IDLE_MS,
  fetchActiveCart,
  finishCart,
  setCartItemStatus,
  subscribeToCarts,
  touchCartActivity,
  type CartOutcome,
} from './carts';
import type { PersistOutcome } from './persistSurvey';
import { getSessionToken } from './session';
import { useFittingRoomCart } from './useFittingRoomCart';

vi.mock('./carts', async (importOriginal) => ({
  ...await importOriginal<typeof import('./carts')>(),
  fetchActiveCart: vi.fn(),
  finishCart: vi.fn(),
  setCartItemStatus: vi.fn(),
  subscribeToCarts: vi.fn(),
  touchCartActivity: vi.fn(),
}));

const cart = makeCart();
const saved = { status: 'saved', recordId: cart.id } as const;
const offline = { status: 'error', message: 'Connection lost' } as const;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(cart.lastActivityAt));
  vi.mocked(fetchActiveCart).mockResolvedValue({ status: 'ok', cart });
  vi.mocked(subscribeToCarts).mockReturnValue({ unsubscribe: vi.fn() });
});

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

async function openCart() {
  const { result } = renderHook(() => useFittingRoomCart(cart.fittingRoom));
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(result.current.status).toBe('ready');
  expect(getSessionToken()).toBe(cart.sessionToken);
  return result;
}

describe('useFittingRoomCart', () => {
  it('sends an idle extension immediately and refreshes the deadline', async () => {
    const result = await openCart();
    vi.mocked(touchCartActivity).mockResolvedValueOnce(saved);
    const extended = makeCart({lastActivityAt: new Date(Date.now() + 2000).toISOString()});
    vi.mocked(fetchActiveCart).mockResolvedValueOnce({ status: 'ok', cart: extended });
    await act(async () => {
      result.current.touchActivity();
      result.current.touchActivity(true);
    });
    expect(touchCartActivity).toHaveBeenCalledWith(cart.id);
    expect(result.current.cart?.lastActivityAt).toBe(extended.lastActivityAt);
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(touchCartActivity).toHaveBeenCalledOnce();
  });

  it('only marks an item after the status update succeeds', async () => {
    const result = await openCart();
    vi.mocked(setCartItemStatus).mockResolvedValueOnce(offline).mockResolvedValueOnce(saved);
    const mark = () => result.current.markItemStatus(cart.items[0].id, 'rated');
    await act(async () => { expect(await mark()).toBe(false); });
    expect(result.current.cart?.items[0].status).toBe('pending');
    expect(result.current.error).toBe(offline.message);
    await act(async () => { expect(await mark()).toBe(true); });
    expect(result.current.cart?.items[0].status).toBe('rated');
    expect(result.current.error).toBeNull();
  });

  it('retains the session on failed finish and clears it after confirmation', async () => {
    const result = await openCart();
    vi.mocked(finishCart).mockResolvedValueOnce(offline).mockResolvedValueOnce(saved);
    await act(async () => { expect(await result.current.finish()).toBe(false); });
    expect(result.current.cart).toEqual(cart);
    expect(getSessionToken()).toBe(cart.sessionToken);
    vi.mocked(fetchActiveCart).mockResolvedValue({ status: 'ok', cart: null });
    await act(async () => { expect(await result.current.finish()).toBe(true); });
    expect(result.current.cart).toBeNull();
    expect(result.current.status).toBe('empty');
    expect(getSessionToken()).not.toBe(cart.sessionToken);
  });

  it('preserves the cart through a failed refresh and clears the error on recovery', async () => {
    const result = await openCart();
    vi.mocked(fetchActiveCart).mockResolvedValueOnce(offline);
    await act(async () => { result.current.reload(); });
    expect(result.current).toMatchObject({ status: 'ready', cart, error: offline.message });
    expect(getSessionToken()).toBe(cart.sessionToken);
    await act(async () => { result.current.reload(); });
    expect(result.current.error).toBeNull();
  });

  it('does not undo a confirmed rating when an older refresh completes', async () => {
    const result = await openCart();
    let complete!: (value: CartOutcome) => void;
    const stale = new Promise<CartOutcome>((resolve) => { complete = resolve; });
    const rated = makeCart({
      items: [{ ...cart.items[0], status: 'rated' }],
    });
    vi.mocked(fetchActiveCart)
      .mockReturnValueOnce(stale)
      .mockResolvedValue({ status: 'ok', cart: rated });
    vi.mocked(setCartItemStatus).mockResolvedValueOnce(saved);

    act(() => { result.current.reload(); });
    expect(fetchActiveCart).toHaveBeenCalledTimes(2);
    await act(async () => {
      expect(await result.current.markItemStatus(cart.items[0].id, 'rated')).toBe(true);
    });
    expect(result.current.cart?.items[0].status).toBe('rated');
    await act(async () => { complete({ status: 'ok', cart }); });
    expect(fetchActiveCart).toHaveBeenCalledTimes(3);
    expect(result.current.cart?.items[0].status).toBe('rated');
  });

  it('hides an idle cart and clears its token even when the refresh is offline', async () => {
    const result = await openCart();
    vi.mocked(fetchActiveCart).mockResolvedValue(offline);
    await act(async () => { await vi.advanceTimersByTimeAsync(CART_IDLE_MS - 1); });
    expect(result.current.cart).toEqual(cart);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_001); });
    expect(result.current.cart).toBeNull();
    expect(getSessionToken()).not.toBe(cart.sessionToken);
    expect(fetchActiveCart).toHaveBeenCalledTimes(2);
  });

  it.each(['rate', 'finish'])('ignores a late %s result when the room is reassigned', async (action) => {
    const result = await openCart();
    let complete!: (value: PersistOutcome) => void;
    const delayed = new Promise<PersistOutcome>((resolve) => { complete = resolve; });
    if (action === 'rate') vi.mocked(setCartItemStatus).mockReturnValueOnce(delayed);
    else vi.mocked(finishCart).mockReturnValueOnce(delayed);

    result.current.touchActivity();
    const pending = action === 'rate'
      ? result.current.markItemStatus(cart.items[0].id, 'rated')
      : result.current.finish();
    const next = makeCart({ id: 'cart-2', sessionToken: 'next-session' });
    vi.mocked(fetchActiveCart).mockResolvedValue({ status: 'ok', cart: next });
    await act(async () => { vi.mocked(subscribeToCarts).mock.calls[0][0].onChange(); });
    await act(async () => {
      complete(saved);
      expect(await pending).toBe(false);
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(result.current.cart).toEqual(next);
    expect(getSessionToken()).toBe(next.sessionToken);
    expect(touchCartActivity).not.toHaveBeenCalled();
  });
});
