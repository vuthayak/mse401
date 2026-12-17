import { getSupabase } from './supabase';
import { isOnline } from './withRetry';

export type ConnectionMode = 'live' | 'polling' | 'offline' | 'connecting';

const REALTIME_TIMEOUT_MS = 5000;
const POLL_INTERVAL_MS = 4000;

export interface SubscribeOptions {
  channel: string;
  table: string;
  filter?: string;
  onChange: () => void;
  onConnectionChange: (mode: ConnectionMode) => void;
}

export interface SubscribeHandle {
  unsubscribe: () => void;
}

/** Reconcile missed updates on (re)connect and coalesce a checkout's change events. */
export function subscribeToTable({
  channel: channelName,
  table,
  filter,
  onChange,
  onConnectionChange,
}: SubscribeOptions): SubscribeHandle {
  const supabase = getSupabase();
  if (!supabase) return { unsubscribe() {} };

  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let subscribed = false;
  let cleaned = false;

  const refresh = () => {
    if (cleaned || !isOnline() || document.hidden || refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined;
      if (!cleaned && isOnline() && !document.hidden) onChange();
    }, 75);
  };
  const startPolling = () => {
    if (cleaned || pollTimer || subscribed) return;
    onConnectionChange(isOnline() ? 'polling' : 'offline');
    pollTimer = setInterval(refresh, POLL_INTERVAL_MS);
  };
  const onOnline = () => {
    if (cleaned) return;
    if (!subscribed) startPolling();
    onConnectionChange(subscribed ? 'live' : 'polling');
    refresh();
  };
  const onOffline = () => onConnectionChange('offline');

  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  if (!isOnline()) onOffline();

  const fallbackTimer = setTimeout(startPolling, REALTIME_TIMEOUT_MS);
  const channel = supabase.channel(channelName)
    .on('postgres_changes', { event: '*', schema: 'public', table, filter }, refresh)
    .subscribe((status) => {
      if (cleaned) return;
      subscribed = status === 'SUBSCRIBED';
      if (subscribed) {
        clearTimeout(fallbackTimer);
        clearInterval(pollTimer);
        pollTimer = undefined;
        onConnectionChange(isOnline() ? 'live' : 'offline');
        refresh();
      } else {
        startPolling();
      }
    });

  return {
    unsubscribe() {
      cleaned = true;
      clearTimeout(fallbackTimer);
      clearTimeout(refreshTimer);
      clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      void supabase.removeChannel(channel);
    },
  };
}
