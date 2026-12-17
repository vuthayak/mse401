import type {
  SurveyAResponse,
  SurveyBResponse,
  SurveyCResponse,
} from '../types/survey';
import { getSupabase } from './supabase';
import { errorMessage, isOnline, OfflineError, withRetry } from './withRetry';

export type PersistOutcome =
  | { status: 'saved'; recordId: string }
  | { status: 'skipped'; reason: 'not_configured' }
  | { status: 'error'; message: string };

type SurveyTable =
  | 'survey_a_responses'
  | 'survey_b_responses'
  | 'survey_c_responses';

async function persistSurveyRow(
  table: SurveyTable,
  record: SurveyAResponse | SurveyBResponse | SurveyCResponse,
  callerSignal?: AbortSignal,
): Promise<PersistOutcome> {
  const supabase = getSupabase();
  if (!supabase) {
    return { status: 'skipped', reason: 'not_configured' };
  }

  if (!isOnline()) {
    return { status: 'error', message: new OfflineError().message };
  }

  try {
    await withRetry(async (signal) => {
      // Tables differ by rating types (scale vs boolean); cast keeps one helper.
      const { error } = await supabase
        .from(table)
        .insert(record as never)
        .abortSignal(signal);

      if (!error) return;
      // A lost acknowledgement can mean this UUID was already inserted.
      // Only the response primary key identifies this particular retry.
      if (
        error.code === '23505' &&
        error.message.includes(`"${table}_pkey"`)
      ) return;
      throw error;
    }, { signal: callerSignal });

    return { status: 'saved', recordId: record.id };
  } catch (error) {
    return {
      status: 'error',
      message: errorMessage(error, 'Could not save response'),
    };
  }
}

export async function persistSurveyAResponse(
  record: SurveyAResponse,
): Promise<PersistOutcome> {
  return persistSurveyRow('survey_a_responses', record);
}

export async function persistSurveyBResponse(
  record: SurveyBResponse,
): Promise<PersistOutcome> {
  return persistSurveyRow('survey_b_responses', record);
}

export async function persistSurveyCResponse(
  record: SurveyCResponse,
  signal?: AbortSignal,
): Promise<PersistOutcome> {
  return persistSurveyRow('survey_c_responses', record, signal);
}
