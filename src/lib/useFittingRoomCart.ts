import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cartExpiresInMs,
  fetchActiveCart,
  finishCart,
  setCartItemStatus,
  subscribeToCarts,
  touchCartActivity,
  type CartItemStatus,
  type FittingRoomCart,
} from './carts';
import { resetSession, setSessionToken } from './session';

export type FittingRoomCartStatus = 'loading' | 'ready' | 'empty' | 'error' | 'unavailable';

export interface UseFittingRoomCartResult {
  cart: FittingRoomCart | null;
  status: FittingRoomCartStatus;
  error: string | null;
  reload: () => void;
  markItemStatus: (itemId: string, status: CartItemStatus) => Promise<boolean>;
  finish: () => Promise<boolean>;
  touchActivity: (immediate?: boolean) => void;
}

const TOUCH_DEBOUNCE_MS = 2_000;

/** Keep one room in sync. Never carry an answer or session across visits. */
export function useFittingRoomCart(fittingRoom: number): UseFittingRoomCartResult {
  const [cart, setCart] = useState<FittingRoomCart | null>(null);
  const [status, setStatus] = useState<FittingRoomCartStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const cartId = useRef<string | null>(null);
  const revision = useRef(0);
  const touchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refresh = useRef<() => void>(() => {});
  const reload = useCallback(() => refresh.current(), []);

  const applyCart = useCallback((next: FittingRoomCart | null) => {
    if (cartId.current !== next?.id) clearTimeout(touchTimer.current);
    cartId.current = next?.id ?? null;
    if (next) setSessionToken(next.sessionToken);
    else resetSession();
    setCart(next);
    setStatus(next ? 'ready' : 'empty');
    setError(null);
  }, []);

  useEffect(() => {
    applyCart(null);
    setStatus('loading');
    const controller = new AbortController();
    let loading = false;
    let queued = false;
    // A slow read must get a chance to finish even when polling or receiving
    // bursts of changes. Collapse all intermediate events into one follow-up.
    const load = async () => {
      if (loading) {
        queued = true;
        return;
      }
      loading = true;
      do {
        queued = false;
        const startedAtRevision = revision.current;
        const outcome = await fetchActiveCart(fittingRoom, 'kw-flagship', controller.signal);
        if (controller.signal.aborted) return;
        // A read started before a local write may contain the old status or
        // even a finished visit. The next event or queued read will reconcile it.
        if (startedAtRevision !== revision.current) {
          queued = true;
          continue;
        }
        if (outcome.status === 'unavailable') {
          setStatus('unavailable');
        } else if (outcome.status === 'error') {
          if (!cartId.current) setStatus('error');
          setError(outcome.message);
        } else {
          applyCart(outcome.cart);
        }
      } while (queued);
      loading = false;
    };
    refresh.current = load;
    void load();
    const handle = subscribeToCarts({
      fittingRoom,
      onChange: load,
      onConnectionChange: () => {},
    });

    return () => {
      controller.abort();
      handle.unsubscribe();
      clearTimeout(touchTimer.current);
      cartId.current = null;
      resetSession();
    };
  }, [fittingRoom, applyCart]);

  // Postgres expires carts on read. Make that read even on a quiet live
  // channel, and hide the previous visit immediately if the kiosk is offline.
  useEffect(() => {
    if (!cart) return;
    const timer = setTimeout(() => {
      revision.current++;
      applyCart(null);
      reload();
    }, Math.max(1000, cartExpiresInMs(cart.lastActivityAt) + 100));
    return () => clearTimeout(timer);
  }, [cart?.id, cart?.lastActivityAt, applyCart, reload]);

  const markItemStatus = useCallback(
    async (itemId: string, nextStatus: CartItemStatus) => {
      const id = cartId.current;
      if (!id) return false;
      const outcome = await setCartItemStatus(itemId, nextStatus);
      if (id !== cartId.current) return false;
      if (outcome.status !== 'saved') {
        setError(outcome.status === 'error' ? outcome.message : 'Could not update item.');
        return false;
      }
      revision.current++;
      clearTimeout(touchTimer.current);
      setError(null);
      setCart((prev) => prev?.id === id ? {
        ...prev,
        lastActivityAt: new Date().toISOString(),
        items: prev.items.map((item) =>
          item.id === itemId ? { ...item, status: nextStatus } : item,
        ),
      } : prev);
      return true;
    }, [],
  );

  const finish = useCallback(async () => {
    const id = cartId.current;
    if (!id) return false;
    const outcome = await finishCart(id);
    if (cartId.current && cartId.current !== id) return false;
    if (outcome.status === 'saved') {
      revision.current++;
      applyCart(null);
      reload();
      return true;
    }
    setError(outcome.status === 'error' ? outcome.message : 'Could not finish visit.');
    return false;
  }, [applyCart, reload]);

  const touchActivity = useCallback((immediate = false) => {
    const id = cartId.current;
    if (!id) return;
    clearTimeout(touchTimer.current);
    if (immediate) {
      // The shopper may only have seconds left on the idle warning.
      void touchCartActivity(id).then(() => {
        if (cartId.current === id) reload();
      });
      return;
    }
    touchTimer.current = setTimeout(() => {
      if (cartId.current === id) void touchCartActivity(id);
    }, TOUCH_DEBOUNCE_MS);
  }, [reload]);

  return { cart, status, error, reload, markItemStatus, finish, touchActivity };
}
