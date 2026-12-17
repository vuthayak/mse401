import type { ScaleRatings } from '../types/survey';
import { getSupabase } from './supabase';
import { OfflineError, TimeoutError, withRetry } from './withRetry';

export interface RecommendedItem {
  itemId: string;
  styleId: string;
  title: string;
  brand: string;
  size: string;
  colorLabel: string;
  materialLabel: string;
  apparelType: string;
  price: number;
  imagePath: string;
  reasons: string[];
  matchedRules: string[];
  inStock: number;
}

type CurrentItem = Pick<RecommendedItem, 'itemId' | 'title' | 'brand' | 'size' | 'price' | 'imagePath'>;

export interface RecommendationResult {
  currentItem: CurrentItem;
  items: RecommendedItem[];
  strategy: 'heuristic';
  latencyMs: number;
}

export type RecommendationOutcome =
  | { status: 'ok'; result: RecommendationResult }
  | { status: 'unavailable'; reason: 'not_configured' }
  | { status: 'error'; message: string };

interface CatalogRow {
  item_id: string;
  title: string;
  brand: string;
  size: string;
  price: number;
  image_path: string;
}

interface Match extends CatalogRow {
  style_id: string;
  color_label: string;
  material_label: string;
  apparel_type: string;
  reasons: string[];
  matched_rules: string[];
  in_stock: number;
}

interface RecommendationRows {
  current_item: CatalogRow;
  recommendations: Match[];
}

function toItem(row: CatalogRow): CurrentItem {
  return {
    itemId: row.item_id,
    title: row.title,
    brand: row.brand,
    size: row.size,
    price: Number(row.price),
    imagePath: row.image_path,
  };
}

interface RecommendParams {
  selectedItemId: string;
  /** A reloaded kiosk has only the tried variation. The matcher accepts null preferences. */
  ratings: ScaleRatings | null;
  signal?: AbortSignal;
}

/** Only the variation and ratings leave the kiosk for matching. */
export async function fetchRecommendations({
  selectedItemId,
  ratings,
  signal,
}: RecommendParams): Promise<RecommendationOutcome> {
  const supabase = getSupabase();
  if (!supabase) return { status: 'unavailable', reason: 'not_configured' };

  const started = performance.now();
  try {
    const rows = await withRetry(
      async (attemptSignal) => {
        const { data, error } = await supabase
          .rpc('recommend_items', {
            p_variation_id: selectedItemId,
            p_fabric: ratings?.fabric ?? null,
            p_fit: ratings?.fit ?? null,
            p_colour: ratings?.colour ?? null,
            p_price: ratings?.price ?? null,
          })
          .abortSignal(attemptSignal);
        if (error) throw error;
        return data as RecommendationRows | null;
      },
      // Two short attempts plus at most 500 ms of backoff for the five-second target.
      { signal, timeoutMs: 2_000, maxAttempts: 2 },
    );

    if (!rows || rows.current_item?.item_id !== selectedItemId) {
      return { status: 'error', message: 'This item is unavailable in the catalog.' };
    }
    const items = rows.recommendations
      .filter((row) => row.in_stock > 0 && row.item_id !== selectedItemId)
      .slice(0, 3)
      .map((row) => ({
        ...toItem(row),
        styleId: row.style_id,
        colorLabel: row.color_label,
        materialLabel: row.material_label,
        apparelType: row.apparel_type,
        reasons: row.reasons,
        matchedRules: row.matched_rules,
        inStock: row.in_stock,
      }));

    return {
      status: 'ok',
      result: {
        currentItem: toItem(rows.current_item),
        items,
        strategy: 'heuristic',
        latencyMs: Math.round(performance.now() - started),
      },
    };
  } catch (error) {
    if (signal?.aborted) return { status: 'error', message: 'Request cancelled.' };
    if (import.meta.env.DEV) console.error('recommend_items_error', error);
    return {
      status: 'error',
      message: error instanceof TimeoutError
        ? 'Checking alternatives took too long.'
        : error instanceof OfflineError
          ? 'No connection. Alternatives are unavailable offline.'
          : 'Could not check alternatives right now.',
    };
  }
}
