import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeToCarts } from './carts';
import { getSupabase } from './supabase';

vi.mock('./supabase', () => ({ getSupabase: vi.fn() }));

const onChange = vi.fn();
const onConnectionChange = vi.fn();
let event: () => void;
let connection: (status: string) => void;
const channel = {
  on: vi.fn((_: string, _config: object, callback: () => void) => {
    event = callback;
    return channel;
  }),
  subscribe: vi.fn((callback: typeof connection) => {
    connection = callback;
    return channel;
  }),
};
const removeChannel = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(getSupabase).mockReturnValue({
    channel: () => channel, removeChannel,
  } as unknown as ReturnType<typeof getSupabase>);
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('room subscriptions', () => {
  it('filters the kiosk to one room and coalesces changes from the same transaction', () => {
    const handle = subscribeToCarts({ fittingRoom: 3, onChange, onConnectionChange });
    expect(channel.on).toHaveBeenCalledExactlyOnceWith('postgres_changes',
      expect.objectContaining({ table: 'fitting_room_carts', filter: 'fitting_room=eq.3' }),
      expect.any(Function));
    connection('SUBSCRIBED');
    event();
    event();
    vi.advanceTimersByTime(100);
    expect(onChange).toHaveBeenCalledTimes(1);
    event();
    handle.unsubscribe();
    vi.advanceTimersByTime(15_000);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(removeChannel).toHaveBeenCalledWith(channel);
  });

  it('polls while disconnected, refreshes on reconnect, then stops polling', () => {
    const handle = subscribeToCarts({ onChange, onConnectionChange });
    vi.advanceTimersByTime(9_100);
    expect(onConnectionChange).toHaveBeenLastCalledWith('polling');
    expect(onChange).toHaveBeenCalledTimes(1);
    connection('SUBSCRIBED');
    vi.advanceTimersByTime(10_000);
    expect(onConnectionChange).toHaveBeenLastCalledWith('live');
    expect(onChange).toHaveBeenCalledTimes(2);
    connection('CHANNEL_ERROR');
    vi.advanceTimersByTime(4_100);
    expect(onChange).toHaveBeenCalledTimes(3);
    handle.unsubscribe();
  });

  it('skips background reads and refreshes immediately on return', () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const handle = subscribeToCarts({ onChange, onConnectionChange });
    vi.advanceTimersByTime(10_000);
    expect(onChange).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(100);
    expect(onChange).toHaveBeenCalledTimes(1);
    handle.unsubscribe();
  });
});
