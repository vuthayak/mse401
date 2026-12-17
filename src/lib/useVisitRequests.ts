import { useCallback, useEffect, useRef, useState } from 'react';
import type { ItemRequestKind } from './itemRequests';
import { subscribeToTable } from './realtimeSubscription';
import { getSupabase } from './supabase';
import { withRetry } from './withRetry';

export interface VisitRequest {
  id: string;
  variationId: string;
  sourceSurveyItemId: string;
  size: string;
  requestKind: ItemRequestKind;
  status: 'pending' | 'fulfilled' | 'cancelled';
}

export type SentRequest = Omit<VisitRequest, 'id' | 'status'> & { title: string };
export type ShopperRequest = Omit<VisitRequest, 'id'> & { id?: string; title?: string };
const empty: VisitRequest[] = [];

export function useVisitRequests(sessionToken?: string) {
  const [snapshot, setSnapshot] = useState<{ token: string; rows: VisitRequest[] }>();
  // A saved request stays visible during navigation and refreshes. Server status wins.
  const [sent, setSent] = useState<{ token?: string; items: Record<string, SentRequest> }>({
    items: {},
  });
  const active = useRef<{ token: string; read: () => void } | null>(null);
  const refresh = useCallback(() => {
    if (active.current?.token === sessionToken) active.current?.read();
  }, [sessionToken]);

  useEffect(() => {
    setSnapshot(undefined);
    setSent({ token: sessionToken, items: {} });
    if (!sessionToken) return;
    const client = getSupabase();
    if (!client) {
      setSnapshot({ token: sessionToken, rows: [] });
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let reading = false;
    let queued = false;

    // Combine changes arriving during a read into one follow-up query.
    const read = async () => {
      if (signal.aborted) return;
      if (reading) {
        queued = true;
        return;
      }
      reading = true;
      try {
        const rows = await withRetry(
          async (attemptSignal) => {
            const { data, error } = await client
              .from('item_requests')
              .select('id,variation_id,source_survey_item_id,size,request_kind,status')
              .eq('session_token', sessionToken)
              .abortSignal(attemptSignal);
            if (error) throw error;
            return (data ?? []).map((row) => ({
              id: row.id,
              variationId: row.variation_id,
              sourceSurveyItemId: row.source_survey_item_id,
              size: row.size,
              requestKind: row.request_kind,
              status: row.status,
            }));
          },
          { signal, timeoutMs: 2500, maxAttempts: 2 },
        );
        if (!signal.aborted) setSnapshot({ token: sessionToken, rows });
      } catch {
        // Keep the last confirmed state until refresh or reconnect.
      } finally {
        reading = false;
        if (queued) {
          queued = false;
          void read();
        }
      }
    };

    active.current = { token: sessionToken, read };
    const subscription = subscribeToTable({
      channel: `visit-requests-${sessionToken}`,
      table: 'item_requests',
      filter: `session_token=eq.${sessionToken}`,
      onChange: read,
      onConnectionChange: () => {},
    });
    void read();
    return () => {
      active.current = null;
      controller.abort();
      subscription.unsubscribe();
    };
  }, [sessionToken]);

  const trackRequest = useCallback(
    (request: SentRequest) => {
      setSent((prev) =>
        prev.token === sessionToken
          ? { token: sessionToken, items: { ...prev.items, [request.variationId]: request } }
          : prev,
      );
      refresh();
    },
    [refresh, sessionToken],
  );

  const local = sent.token === sessionToken ? sent.items : {};
  const rows = snapshot && snapshot.token === sessionToken ? snapshot.rows : empty;
  const requests: ShopperRequest[] = rows.map((row) => ({
    ...row,
    title: local[row.variationId]?.title,
  }));
  for (const request of Object.values(local)) {
    if (!rows.some((row) => row.variationId === request.variationId)) {
      requests.push({ ...request, status: 'pending' });
    }
  }
  // A reload or failed initial read is not proof that the queue is empty.
  const unchecked = !!sessionToken && snapshot?.token !== sessionToken;
  return { requests, refresh, trackRequest, unchecked };
}
