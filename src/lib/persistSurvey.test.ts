import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SurveyCResponse } from '../types/survey';
import { persistSurveyCResponse } from './persistSurvey';

const abortSignal = vi.fn();
const insert = vi.fn(() => ({ abortSignal }));

vi.mock('./supabase', () => ({
  getSupabase: () => ({ from: () => ({ insert }) }),
}));

const record: SurveyCResponse = {
  id: 'd4ac0ca2-938b-4ccb-a131-235e6a00c771',
  session_token: 'cart-session',
  selected_item: 'nike-windrunner-black-m',
  fabric: 4,
  fit: 3,
  colour: 5,
  price: 2,
  intent: 'NO',
};

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('survey insert retries', () => {
  it('accepts a duplicate response ID after a lost acknowledgement', async () => {
    vi.useFakeTimers();
    abortSignal
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        error: {
          code: '23505',
          message: 'duplicate key value violates unique constraint "survey_c_responses_pkey"',
        },
      });

    const result = persistSurveyCResponse(record);
    await vi.runAllTimersAsync();

    expect(await result).toEqual({ status: 'saved', recordId: record.id });
    expect(insert.mock.calls).toEqual([[record], [record]]);
  });

  it('does not report other unique violations as successful saves', async () => {
    abortSignal.mockResolvedValueOnce({
      error: {
        code: '23505',
        message: 'duplicate key value violates unique constraint "another_key"',
      },
    });
    expect(await persistSurveyCResponse(record)).toMatchObject({ status: 'error' });
    expect(insert).toHaveBeenCalledOnce();
  });

  it('stops retrying after the cart changes', async () => {
    const controller = new AbortController();
    abortSignal.mockImplementationOnce((signal: AbortSignal) => {
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new TypeError('Failed to fetch')));
      });
    });
    const result = persistSurveyCResponse(record, controller.signal);
    controller.abort();

    expect(await result).toMatchObject({ status: 'error' });
    expect(insert).toHaveBeenCalledOnce();
  });
});
