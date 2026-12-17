import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, MotionConfig } from 'motion/react';
import {
  fetchRoomRequests,
  setRequestStatus,
  subscribeToRequests,
  type AttendantRequest,
  type ConnectionMode,
  type RequestStatus,
} from '../../lib/attendantQueue';
import {
  cartExpiresInMs,
  clearRoomCart,
  fetchRoomCarts,
  subscribeToCarts,
  type FittingRoomCart,
} from '../../lib/carts';
import {
  emptyDwellIndex,
  fetchDwellStats,
  type DwellStatsIndex,
} from '../../lib/dwellTime';
import { FITTING_ROOM_MAX, FITTING_ROOM_MIN } from '../../lib/fittingRoom';
import { usePrefersReducedMotion } from '../../lib/motion';
import { CheckInPanel } from './CheckInPanel';
import { RequestCard, type ExitDirection } from './RequestCard';
import { RoomCartCard } from './RoomCartCard';
import { RoomStrip, type RoomFilter } from './RoomStrip';

const RECENT_LIMIT = 8;
const TICK_MS = 1000;

function exitForStatus(status: RequestStatus): ExitDirection {
  if (status === 'fulfilled') return 'right';
  if (status === 'cancelled') return 'left';
  return null;
}

function connectionLabel(mode: ConnectionMode): string {
  if (mode === 'live') return 'Live';
  if (mode === 'polling') return 'Polling';
  if (mode === 'offline') return 'Offline';
  return 'Connecting';
}

function haptic(reducedMotion: boolean) {
  if (reducedMotion) return;
  try {
    navigator.vibrate?.(10);
  } catch {
    // Vibration API is best-effort.
  }
}

// Realtime events and the four-second fallback can outpace a slow connection.
// Finish a pending read, then catch up once. Explicit actions can invalidate it.
function useRefresh(read: (signal: AbortSignal) => Promise<void>) {
  const current = useRef(read);
  const active = useRef<AbortController | null>(null);
  const queued = useRef(false);
  useEffect(() => { current.current = read; }, [read]);
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  return useCallback(async (invalidate = false) => {
    if (active.current && !invalidate) {
      queued.current = true;
      return;
    }
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    try {
      do {
        queued.current = false;
        await current.current(controller.signal);
      } while (!controller.signal.aborted && queued.current);
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, []);
}

export function AttendantScreen() {
  const reducedMotion = usePrefersReducedMotion();
  const [requests, setRequests] = useState<AttendantRequest[]>([]);
  const [carts, setCarts] = useState<FittingRoomCart[]>([]);
  const [dwellIndex, setDwellIndex] =
    useState<DwellStatsIndex>(emptyDwellIndex);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cartLoadError, setCartLoadError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [cartsLoaded, setCartsLoaded] = useState(false);
  const [requestsLoaded, setRequestsLoaded] = useState(false);
  const [connection, setConnection] = useState<ConnectionMode>('connecting');
  const [roomFilter, setRoomFilter] = useState<RoomFilter>('all');
  const [now, setNow] = useState(() => Date.now());
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [clearingRooms, setClearingRooms] = useState<Record<number, boolean>>(
    {},
  );
  const [clearErrors, setClearErrors] = useState<Record<number, string>>({});
  const [exitDirs, setExitDirs] = useState<Record<string, ExitDirection>>({});
  const [enterDirs, setEnterDirs] = useState<Record<string, ExitDirection>>({});
  const [announce, setAnnounce] = useState('');
  const knownIds = useRef<Set<string> | null>(null);

  const loadDwellStats = useRefresh(async (signal) => {
    const outcome = await fetchDwellStats('kw-flagship', signal);
    if (signal.aborted) return;

    // Dwell stats are best-effort — never block carts on failure.
    if (outcome.status === 'ok') {
      setDwellIndex(outcome.index);
    }
  });

  const loadCarts = useRefresh(async (signal) => {
    const outcome = await fetchRoomCarts('kw-flagship', signal);
    if (signal.aborted) return;

    if (outcome.status === 'unavailable') {
      setUnavailable(true);
      setCartLoadError(null);
      return;
    }
    if (outcome.status === 'error') {
      setCartLoadError(outcome.message);
      return;
    }

    setCartLoadError(null);
    setCartsLoaded(true);
    setCarts(outcome.carts);
  });

  const refresh = useRefresh(async (signal) => {
    const outcome = await fetchRoomRequests('kw-flagship', signal);
    if (signal.aborted) return;

    if (outcome.status === 'unavailable') {
      setUnavailable(true);
      setLoadError(null);
      return;
    }
    if (outcome.status === 'error') {
      setLoadError(outcome.message);
      return;
    }

    setLoadError(null);

    const next = outcome.requests;
    const previousIds = knownIds.current;
    if (previousIds) {
      const arrivals = next.filter(
        (r) => r.status === 'pending' && !previousIds.has(r.id),
      );
      if (arrivals.length > 0) {
        const first = arrivals[0];
        setAnnounce(
          arrivals.length === 1
            ? `New request in fitting room ${first.fittingRoom}: ${first.title}, size ${first.size}`
            : `${arrivals.length} new requests`,
        );
        for (const a of arrivals) {
          setEnterDirs((prev) => ({ ...prev, [a.id]: null }));
        }
      }
    }

    knownIds.current = new Set(next.map((r) => r.id));
    setRequestsLoaded(true);
    setRequests(next);
  });

  useEffect(() => {
    document.title = 'Fitting Room Attendant';
  }, []);

  useEffect(() => {
    void loadCarts();
    const requestsHandle = subscribeToRequests({
      onChange: () => {
        void refresh();
      },
      onConnectionChange: setConnection,
    });
    const cartsHandle = subscribeToCarts({
      onChange: () => void loadCarts(),
      onConnectionChange: () => {
        // Connection badge stays on the requests subscription.
      },
    });
    return () => {
      requestsHandle.unsubscribe();
      cartsHandle.unsubscribe();
    };
  }, [refresh, loadCarts]);

  // Dropped visits affect both the open queue and completed dwell statistics.
  const visitIds = carts.map((cart) => cart.id).join(',');
  useEffect(() => {
    void loadDwellStats();
    void refresh(true);
  }, [visitIds, loadDwellStats, refresh]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  // Idle expiry is performed on read, including when no kiosk is connected.
  useEffect(() => {
    if (!carts.length) return;
    const next = Math.min(...carts.map((cart) => cartExpiresInMs(cart.lastActivityAt)));
    const timer = setTimeout(() => void loadCarts(), Math.max(4_000, next + 100));
    return () => clearTimeout(timer);
  }, [carts, loadCarts]);

  const pending = useMemo(
    () => requests.filter((r) => r.status === 'pending'),
    [requests],
  );

  const handled = useMemo(() => {
    return requests
      .filter((r) => r.status !== 'pending')
      .slice()
      .sort((a, b) => {
        const aAt = Date.parse(a.fulfilledAt ?? a.createdAt);
        const bAt = Date.parse(b.fulfilledAt ?? b.createdAt);
        return bAt - aAt;
      })
      .slice(0, RECENT_LIMIT);
  }, [requests]);

  const roomCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (let r = FITTING_ROOM_MIN; r <= FITTING_ROOM_MAX; r += 1) {
      counts[r] = 0;
    }
    for (const req of pending) {
      counts[req.fittingRoom] = (counts[req.fittingRoom] ?? 0) + 1;
    }
    return counts;
  }, [pending]);

  const cartCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const cart of carts) {
      counts[cart.fittingRoom] = cart.items.length;
    }
    return counts;
  }, [carts]);

  const occupiedRooms = useMemo(() => {
    return new Set(carts.map((c) => c.fittingRoom));
  }, [carts]);

  const visiblePending = useMemo(() => {
    if (roomFilter === 'all') return pending;
    return pending.filter((r) => r.fittingRoom === roomFilter);
  }, [pending, roomFilter]);

  const visibleCarts = useMemo(() => {
    if (roomFilter === 'all') return carts;
    return carts.filter((c) => c.fittingRoom === roomFilter);
  }, [carts, roomFilter]);

  const checkInDefaultRoom = roomFilter === 'all' ? 2 : roomFilter;

  const applyOptimistic = useCallback(
    (id: string, nextStatus: RequestStatus) => {
      setRequests((prev) =>
        prev.map((r) =>
          r.id === id
            ? {
                ...r,
                status: nextStatus,
                fulfilledAt:
                  nextStatus === 'pending' ? null : new Date().toISOString(),
              }
            : r,
        ),
      );
    },
    [],
  );

  const commitStatus = useCallback(
    async (request: AttendantRequest, nextStatus: RequestStatus) => {
      const id = request.id;
      const previous = request.status;
      const exit = exitForStatus(
        nextStatus === 'pending' ? previous : nextStatus,
      );

      setBusyIds((prev) => ({ ...prev, [id]: true }));
      setErrors((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });

      if (nextStatus === 'pending') {
        setEnterDirs((prev) => ({ ...prev, [id]: exit }));
      } else {
        setExitDirs((prev) => ({ ...prev, [id]: exit }));
      }

      applyOptimistic(id, nextStatus);
      haptic(reducedMotion);

      const outcome = await setRequestStatus(id, nextStatus);
      setBusyIds((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });

      if (outcome.status !== 'saved') {
        applyOptimistic(id, previous);
        setErrors((prev) => ({ ...prev, [id]: outcome.status === 'error' ? outcome.message : 'Could not update request.' }));
        setAnnounce(`Could not update ${request.title}. Try again.`);
        haptic(reducedMotion);
        return;
      }

      if (nextStatus === 'fulfilled') {
        setAnnounce(
          `Delivered ${request.title} to fitting room ${request.fittingRoom}.`,
        );
      } else if (nextStatus === 'cancelled') {
        setAnnounce(
          `Marked ${request.title} out of stock for fitting room ${request.fittingRoom}.`,
        );
      } else {
        setAnnounce(
          `Restored ${request.title} to fitting room ${request.fittingRoom}.`,
        );
      }
    },
    [applyOptimistic, reducedMotion],
  );

  const handleClearRoom = useCallback(
    async (room: number) => {
      const visit = carts.find((c) => c.fittingRoom === room);
      if (!visit) return;
      setClearingRooms((prev) => ({ ...prev, [room]: true }));
      setClearErrors((prev) => {
        const next = { ...prev };
        delete next[room];
        return next;
      });
      haptic(reducedMotion);

      const outcome = await clearRoomCart(visit.id);
      setClearingRooms((prev) => {
        const next = { ...prev };
        delete next[room];
        return next;
      });

      if (outcome.status === 'error') {
        setClearErrors((prev) => ({ ...prev, [room]: outcome.message }));
        setAnnounce(`Could not clear room ${room}. Try again.`);
        haptic(reducedMotion);
        return;
      }
      if (outcome.status === 'skipped') {
        setClearErrors((prev) => ({
          ...prev,
          [room]: 'Could not clear room — Supabase is not configured.',
        }));
        return;
      }

      setCarts((prev) => prev.filter((c) => c.id !== visit.id));
      setAnnounce(`Cleared cart for fitting room ${room}.`);
      void loadCarts(true);
    },
    [carts, loadCarts, reducedMotion],
  );

  const pendingCount = pending.length;
  const queueReady = requestsLoaded && !loadError && !unavailable;
  const cartsReady = cartsLoaded && !cartLoadError && !unavailable;
  const queueSummary = unavailable || loadError
    ? 'Queue unavailable'
    : !requestsLoaded
      ? 'Loading requests…'
      : pendingCount === 0
        ? 'No open requests'
        : `${pendingCount} open request${pendingCount === 1 ? '' : 's'}`;

  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'user'}>
      <div className="app-shell attendant-shell">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <div
          className="visually-hidden"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {announce}
        </div>

        <header className="attendant-header">
          <div className="attendant-header-inner">
            <div>
              <p className="attendant-eyebrow">KW Flagship</p>
              <h1 className="attendant-title">Fitting Room Attendant</h1>
              <p className="attendant-subtitle">{queueSummary}</p>
            </div>
            <div className="attendant-header-actions">
              {!unavailable && (
                <span
                  className={`attendant-connection attendant-connection--${connection}`}
                  title={connectionLabel(connection)}
                >
                  <span className="attendant-connection-dot" aria-hidden="true" />
                  {connectionLabel(connection)}
                </span>
              )}
              <Link to="/" className="attendant-back">
                ← Home
              </Link>
            </div>
          </div>
        </header>

        <main id="main-content" className="attendant-main" tabIndex={-1}>
          {queueReady && cartsReady && (
            <RoomStrip
              counts={roomCounts}
              cartCounts={cartCounts}
              occupiedRooms={occupiedRooms}
              selected={roomFilter}
              onSelect={setRoomFilter}
              reducedMotion={reducedMotion}
            />
          )}

          <CheckInPanel
            defaultRoom={checkInDefaultRoom}
            onAssigned={() => {
              setAnnounce('Cart assigned to fitting room.');
              void loadCarts(true);
            }}
            disabled={!cartsReady}
          />

          {unavailable && (
            <p className="attendant-banner" role="status">
              Supabase is not configured. Requests will not appear until
              credentials are set.
            </p>
          )}

          {loadError && (
            <p className="attendant-banner attendant-banner--error" role="alert">
              {loadError}{' '}
              <button
                type="button"
                className="attendant-retry"
                onClick={() => void refresh()}
              >
                Retry
              </button>
            </p>
          )}

          {cartLoadError && (
            <p className="attendant-banner attendant-banner--error" role="alert">
              {cartLoadError}{' '}
              <button
                type="button"
                className="attendant-retry"
                onClick={() => void loadCarts()}
              >
                Retry
              </button>
            </p>
          )}

          <section className="attendant-carts" aria-label="Room carts">
            <h2 className="attendant-section-title">Room carts</h2>
            {visibleCarts.length === 0 ? cartsReady && (
              <p className="attendant-empty">
                No active carts
                {roomFilter === 'all'
                  ? ' — all rooms are empty.'
                  : ` in room ${roomFilter}.`}
              </p>
            ) : (
              <ul className="attendant-carts-list">
                {visibleCarts.map((cart) => (
                  <li key={cart.id}>
                    <RoomCartCard
                      cart={cart}
                      now={now}
                      clearing={Boolean(clearingRooms[cart.fittingRoom])}
                      error={clearErrors[cart.fittingRoom] ?? null}
                      roomDwell={dwellIndex.byRoom.get(cart.fittingRoom) ?? null}
                      itemDwellByVariation={dwellIndex.byItem}
                      onClear={(room) => void handleClearRoom(room)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            className="attendant-queue"
            aria-label="Open fitting-room requests"
          >
            {visiblePending.length === 0 ? queueReady && (
              <p className="attendant-empty">
                No open requests
                {roomFilter === 'all'
                  ? ' across all rooms.'
                  : ` in room ${roomFilter}.`}
              </p>
            ) : (
              <ul className="attendant-list">
                <AnimatePresence initial={false} mode="popLayout">
                  {visiblePending.map((request) => (
                    <RequestCard
                      key={request.id}
                      request={request}
                      now={now}
                      busy={Boolean(busyIds[request.id])}
                      error={errors[request.id] ?? null}
                      exitDirection={exitDirs[request.id] ?? null}
                      enterDirection={enterDirs[request.id] ?? null}
                      reducedMotion={reducedMotion}
                      onDelivered={() =>
                        void commitStatus(request, 'fulfilled')
                      }
                      onOutOfStock={() =>
                        void commitStatus(request, 'cancelled')
                      }
                    />
                  ))}
                </AnimatePresence>
              </ul>
            )}
          </section>

          {handled.length > 0 && (
            <section
              className="attendant-recent"
              aria-label="Recently handled requests"
            >
              <h2 className="attendant-section-title">Recently handled</h2>
              <ul className="attendant-list">
                <AnimatePresence initial={false} mode="popLayout">
                  {handled.map((request) => (
                    <RequestCard
                      key={request.id}
                      request={request}
                      now={now}
                      busy={Boolean(busyIds[request.id])}
                      error={errors[request.id] ?? null}
                      exitDirection={exitDirs[request.id] ?? null}
                      enterDirection={enterDirs[request.id] ?? null}
                      reducedMotion={reducedMotion}
                      mode="handled"
                      onDelivered={() => undefined}
                      onOutOfStock={() => undefined}
                      onUndo={() => void commitStatus(request, 'pending')}
                    />
                  ))}
                </AnimatePresence>
              </ul>
            </section>
          )}
        </main>
      </div>
    </MotionConfig>
  );
}
