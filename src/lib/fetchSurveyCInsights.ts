import { getSupabase } from './supabase';
import type { AttributeKey, IntentDecision } from '../types/survey';
import { errorMessage, withRetry } from './withRetry';

/**
 * One aggregated fact from get_survey_c_insights_rows().
 * Grain: (UTC day, selected_item, intent). Not an individual survey response.
 */
export interface SurveyCInsightRow {
  created_at: string;
  selected_item: string;
  intent: IntentDecision;
  response_count: number;
  /** Current catalog price in CAD, null when the variation no longer exists. */
  unit_price: number | null;
  sum_fabric: number;
  /** Sum of fit health scores (1, 3, 5, 3, 1), never raw fit directions. */
  sum_fit: number;
  sum_colour: number;
  sum_price: number;
  unhappy_fabric: number;
  unhappy_fit: number;
  unhappy_colour: number;
  unhappy_price: number;
  happy_fabric: number;
  happy_fit: number;
  happy_colour: number;
  happy_price: number;
}

export type FetchSurveyCInsightsOutcome =
  | { status: 'ok'; rows: SurveyCInsightRow[] }
  | { status: 'skipped'; reason: 'not_configured' }
  | { status: 'error'; message: string };

function toNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function normalizeRow(raw: Record<string, unknown>): SurveyCInsightRow {
  const total = toNumber(raw.response_count);
  const fitIssues = toNumber(raw.unhappy_fit);
  const justRight = toNumber(raw.happy_fit);
  // The legacy RPC counted tight ratings as strengths. Even its counts and
  // sum can look valid (all 5s), so require the new health column.
  if (
    raw.sum_fit_health == null ||
    raw.unit_price === undefined ||
    total <= 0 ||
    fitIssues + justRight !== total
  ) {
    throw new Error('Incompatible survey aggregates. Update the insights RPC.');
  }
  const unitPrice = raw.unit_price === null ? null : Number(raw.unit_price);
  if (unitPrice !== null && (!Number.isFinite(unitPrice) || unitPrice <= 0)) {
    throw new Error('Invalid catalog price in survey aggregates.');
  }
  if (raw.intent !== 'YES' && raw.intent !== 'NO') {
    throw new Error('Invalid purchase intent in survey aggregates.');
  }
  return {
    created_at: String(raw.created_at),
    selected_item: String(raw.selected_item),
    intent: raw.intent,
    response_count: total,
    unit_price: unitPrice,
    sum_fabric: toNumber(raw.sum_fabric),
    sum_fit: toNumber(raw.sum_fit_health),
    sum_colour: toNumber(raw.sum_colour),
    sum_price: toNumber(raw.sum_price),
    unhappy_fabric: toNumber(raw.unhappy_fabric),
    unhappy_fit: fitIssues,
    unhappy_colour: toNumber(raw.unhappy_colour),
    unhappy_price: toNumber(raw.unhappy_price),
    happy_fabric: toNumber(raw.happy_fabric),
    happy_fit: justRight,
    happy_colour: toNumber(raw.happy_colour),
    happy_price: toNumber(raw.happy_price),
  };
}

export async function fetchSurveyCInsights(
  signal?: AbortSignal,
): Promise<FetchSurveyCInsightsOutcome> {
  const supabase = getSupabase();
  if (!supabase) {
    return { status: 'skipped', reason: 'not_configured' };
  }

  try {
    // PostgREST caps results per request. Use the actual row count, including
    // when a project configures a smaller limit than the requested page size.
    const rows: SurveyCInsightRow[] = [];
    let total: number | null = null;
    do {
      const page = await withRetry(
        async (attemptSignal) => {
          const result = await supabase
            .rpc('get_survey_c_insights_rows', {}, { count: 'exact' })
            .order('created_at')
            .order('selected_item')
            .order('intent')
            .range(rows.length, rows.length + 999)
            .abortSignal(attemptSignal);
          if (result.error) throw result.error;
          return result;
        },
        { signal },
      );
      if (page.count === null || (total !== null && page.count !== total)) {
        throw new Error('Could not verify the complete survey count. Refresh to retry.');
      }
      total = page.count;
      const data = page.data as Record<string, unknown>[];
      if (!data.length && rows.length < total) {
        throw new Error('Incomplete survey data. Refresh to retry.');
      }
      rows.push(...data.map(normalizeRow));
    } while (rows.length < total);
    return { status: 'ok', rows };
  } catch (error) {
    return {
      status: 'error',
      message: errorMessage(error, 'Could not load insights'),
    };
  }
}

export const INSIGHT_ATTRIBUTES: AttributeKey[] = [
  'fabric',
  'fit',
  'colour',
  'price',
];

/** Total underlying survey responses represented by aggregate facts. */
export function totalResponses(rows: SurveyCInsightRow[]): number {
  return rows.reduce((sum, row) => sum + row.response_count, 0);
}

export function sumForAttribute(
  rows: SurveyCInsightRow[],
  key: AttributeKey,
): number {
  return rows.reduce((sum, row) => sum + row[`sum_${key}`], 0);
}

export function unhappyForAttribute(
  rows: SurveyCInsightRow[],
  key: AttributeKey,
): number {
  return rows.reduce((sum, row) => sum + row[`unhappy_${key}`], 0);
}

export function happyForAttribute(
  rows: SurveyCInsightRow[],
  key: AttributeKey,
): number {
  return rows.reduce((sum, row) => sum + row[`happy_${key}`], 0);
}
