import type { PersistOutcome } from './persistSurvey';
import {
  subscribeToTable,
  type ConnectionMode,
  type SubscribeHandle,
} from './realtimeSubscription';
import { getSupabase } from './supabase';
import { errorMessage, isOnline, OfflineError, withRetry } from './withRetry';

export type { ConnectionMode, SubscribeHandle };

export const CART_IDLE_MS = 10 * 60_000;

export type CartItemStatus = 'pending' | 'rated' | 'skipped';

export interface CartItem {
  id: string;
  variationId: string;
  position: number;
  status: CartItemStatus;
  size: string;
  title: string;
  brand: string;
  colorLabel: string;
  imagePath: string;
  unitPrice: number;
}

export interface FittingRoomCart {
  id: string;
  createdAt: string;
  lastActivityAt: string;
  finishedAt: string | null;
  fittingRoom: number;
  sessionToken: string;
  items: CartItem[];
}

export type CartOutcome =
  | { status: 'ok'; cart: FittingRoomCart | null }
  | { status: 'unavailable'; reason: 'not_configured' }
  | { status: 'error'; message: string };

export type RoomCartsOutcome =
  | { status: 'ok'; carts: FittingRoomCart[] }
  | { status: 'unavailable'; reason: 'not_configured' }
  | { status: 'error'; message: string };

interface ApiCartRow {
  cart_id: string;
  created_at: string;
  last_activity_at: string;
  finished_at: string | null;
  fitting_room: number;
  session_token: string;
  item_id: string;
  variation_id: string;
  position: number;
  status: CartItemStatus;
  size: string;
  title: string;
  brand: string;
  color_label: string;
  image_path: string;
  unit_price: number;
}

function rowsToCarts(rows: ApiCartRow[]): FittingRoomCart[] {
  const byId = new Map<string, FittingRoomCart>();

  for (const raw of rows) {
    let cart = byId.get(raw.cart_id);
    if (!cart) {
      cart = {
        id: raw.cart_id,
        createdAt: raw.created_at,
        lastActivityAt: raw.last_activity_at,
        finishedAt: raw.finished_at,
        fittingRoom: Number(raw.fitting_room),
        sessionToken: raw.session_token,
        items: [],
      };
      byId.set(raw.cart_id, cart);
    }
    cart.items.push({
      id: raw.item_id,
      variationId: raw.variation_id,
      position: Number(raw.position),
      status: raw.status,
      size: raw.size,
      title: raw.title,
      brand: raw.brand,
      colorLabel: raw.color_label,
      imagePath: raw.image_path,
      unitPrice: Number(raw.unit_price),
    });
  }

  for (const cart of byId.values()) {
    cart.items.sort((a, b) => a.position - b.position);
  }

  return [...byId.values()].sort((a, b) => a.fittingRoom - b.fittingRoom);
}

/** Check-in is stable across page reloads and shopper activity. */
export function formatTimeInRoom(createdAt: string, nowMs: number): string {
  const elapsed = nowMs - Date.parse(createdAt);
  if (!Number.isFinite(elapsed)) return '—';
  const totalSeconds = Math.max(0, Math.floor(elapsed / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${hours ? `${hours}h ` : ''}${minutes}m ${seconds}s`;
}

/** Milliseconds until a cart auto-clears from idle (clamped ≥ 0). */
export function cartExpiresInMs(
  lastActivityAt: string,
  nowMs = Date.now(),
): number {
  const last = Date.parse(lastActivityAt);
  if (!Number.isFinite(last)) return 0;
  return Math.max(0, last + CART_IDLE_MS - nowMs);
}

export function formatExpiresIn(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'expiring';
  const totalSeconds = Math.ceil(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.ceil(totalSeconds / 60);
  return `${minutes} min`;
}

export async function fetchActiveCart(
  fittingRoom: number,
  storeId = 'kw-flagship',
  signal?: AbortSignal,
): Promise<CartOutcome> {
  const result = await readCarts(storeId, signal, fittingRoom);
  return result.status === 'ok'
    ? { status: 'ok', cart: result.carts[0] ?? null }
    : result;
}

export function fetchRoomCarts(
  storeId = 'kw-flagship',
  signal?: AbortSignal,
): Promise<RoomCartsOutcome> {
  return readCarts(storeId, signal);
}

async function readCarts(
  storeId: string,
  signal?: AbortSignal,
  room?: number,
): Promise<RoomCartsOutcome> {
  const supabase = getSupabase();
  if (!supabase) return { status: 'unavailable', reason: 'not_configured' };

  try {
    const rows = await withRetry(async (attemptSignal) => {
      const query = room === undefined
        ? supabase.rpc('get_room_carts', { p_store_id: storeId })
        : supabase.rpc('get_active_cart', { p_store_id: storeId, p_fitting_room: room });
      const { data, error } = await query.abortSignal(attemptSignal);
      if (error) throw error;
      return data as ApiCartRow[] | null;
    }, { signal });
    return { status: 'ok', carts: rowsToCarts(rows ?? []) };
  } catch (error) {
    return { status: 'error', message: errorMessage(error, 'Could not load carts') };
  }
}

type CartWrite =
  | { rpc: 'assign_cart'; args: {
      p_fitting_room: number; p_store_id: string; p_session_token: string; p_variation_ids: string[];
    } }
  | { rpc: 'clear_cart' | 'finish_cart' | 'touch_cart_activity'; args: { p_cart_id: string } }
  | { rpc: 'set_cart_item_status'; args: { p_item_id: string; p_status: CartItemStatus } };

async function writeCart(operation: CartWrite): Promise<PersistOutcome> {
  const supabase = getSupabase();
  if (!supabase) return { status: 'skipped', reason: 'not_configured' };
  if (!isOnline()) return { status: 'error', message: new OfflineError().message };

  try {
    const recordId = await withRetry(async (signal) => {
      const { data, error } = await supabase
        .rpc(operation.rpc, operation.args)
        .abortSignal(signal);
      if (error) throw error;
      if (!data) throw new Error('This visit is no longer active.');
      if (operation.rpc === 'assign_cart') return data as string;
      return operation.rpc === 'set_cart_item_status'
        ? operation.args.p_item_id
        : operation.args.p_cart_id;
    });
    return { status: 'saved', recordId };
  } catch (error) {
    return { status: 'error', message: errorMessage(error, 'Could not update cart') };
  }
}

export function assignCart(params: {
  fittingRoom: number;
  variationIds: string[];
  sessionToken: string;
  storeId?: string;
}): Promise<PersistOutcome> {
  return writeCart({
    rpc: 'assign_cart',
    args: {
      p_fitting_room: params.fittingRoom,
      p_store_id: params.storeId ?? 'kw-flagship',
      p_session_token: params.sessionToken,
      p_variation_ids: params.variationIds,
    },
  });
}

export function clearRoomCart(cartId: string): Promise<PersistOutcome> {
  return writeCart({ rpc: 'clear_cart', args: { p_cart_id: cartId } });
}

export function finishCart(cartId: string): Promise<PersistOutcome> {
  return writeCart({ rpc: 'finish_cart', args: { p_cart_id: cartId } });
}

export function touchCartActivity(cartId: string): Promise<PersistOutcome> {
  return writeCart({ rpc: 'touch_cart_activity', args: { p_cart_id: cartId } });
}

export function setCartItemStatus(itemId: string, status: CartItemStatus): Promise<PersistOutcome> {
  return writeCart({ rpc: 'set_cart_item_status', args: { p_item_id: itemId, p_status: status } });
}

// Assigning items and changing their status also updates the parent cart
// in the same transaction. A single filtered subscription covers both.
export function subscribeToCarts(options: {
  fittingRoom?: number;
  onChange: () => void;
  onConnectionChange: (mode: ConnectionMode) => void;
}): SubscribeHandle {
  const room = options.fittingRoom;
  return subscribeToTable({
    channel: `fitting-room-carts-${room ?? 'all'}`,
    table: 'fitting_room_carts',
    filter: room ? `fitting_room=eq.${room}` : undefined,
    onChange: options.onChange,
    onConnectionChange: options.onConnectionChange,
  });
}
