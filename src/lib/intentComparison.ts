import type { AttributeKey } from '../types/survey';
import { leafItemIds } from './catalogTaxonomy';
import {
  INSIGHT_ATTRIBUTES,
  happyForAttribute,
  sumForAttribute,
  totalResponses,
  unhappyForAttribute,
  type SurveyCInsightRow,
} from './fetchSurveyCInsights';
import { productReport, type SkuPerformance } from './storeInsights';

// Display thresholds for each intent group and the difference in percentage points.
export const MIN_INTENT_RESPONSES = 5;
export const MIN_INTENT_GAP = 10;

export interface RatingCounts {
  positive: number;
  neutral: number;
  negative: number;
}

export interface AttributeComparison {
  attribute: AttributeKey;
  yes: RatingCounts;
  no: RatingCounts;
  /** Positive share among Yes minus positive share among No, in percentage points. */
  strengthGap: number | null;
  /** Negative share among No minus negative share among Yes, in percentage points. */
  issueGap: number | null;
}

export interface IntentComparison {
  yes: number;
  no: number;
  eligible: boolean;
  attributes: AttributeComparison[];
  strengths: AttributeComparison[];
  issues: AttributeComparison[];
}

export function sharePercent(count: number, total: number): number | null {
  return total ? (100 * count) / total : null;
}

function countRatings(
  rows: SurveyCInsightRow[],
  total: number,
  attribute: AttributeKey,
): RatingCounts {
  const positive = happyForAttribute(rows, attribute);
  // The SQL fit health sum scores a perfect fit 5, a slight mismatch 3 and
  // an extreme 1. Therefore sum = 3 * total + 2 * positive - 2 * negative.
  const negative =
    attribute === 'fit'
      ? (3 * total + 2 * positive - sumForAttribute(rows, 'fit')) / 2
      : unhappyForAttribute(rows, attribute);
  return { positive, neutral: total - positive - negative, negative };
}

/** Compare submitted item ratings in the supplied period and catalog scope. */
export function compareIntent(rows: SurveyCInsightRow[]): IntentComparison {
  const yesRows = rows.filter((row) => row.intent === 'YES');
  const noRows = rows.filter((row) => row.intent === 'NO');
  const yes = totalResponses(yesRows);
  const no = totalResponses(noRows);
  const eligible = yes >= MIN_INTENT_RESPONSES && no >= MIN_INTENT_RESPONSES;
  const attributes = INSIGHT_ATTRIBUTES.map((attribute) => {
    const y = countRatings(yesRows, yes, attribute);
    const n = countRatings(noRows, no, attribute);
    // Use one common denominator so exact ties survive and rounding stays in the UI.
    return {
      attribute,
      yes: y,
      no: n,
      strengthGap: sharePercent(y.positive * no - n.positive * yes, yes * no),
      issueGap: sharePercent(n.negative * yes - y.negative * no, yes * no),
    };
  });

  function leaders(key: 'strengthGap' | 'issueGap') {
    if (!eligible) return [];
    const largest = Math.max(...attributes.map((a) => a[key] ?? 0));
    return largest >= MIN_INTENT_GAP ? attributes.filter((a) => a[key] === largest) : [];
  }

  return {
    yes,
    no,
    eligible,
    attributes,
    strengths: leaders('strengthGap'),
    issues: leaders('issueGap'),
  };
}

export type ComparisonProduct = SkuPerformance & { comparison: IntentComparison };

/** Keep the dashboard and CSV in the same order. Use the same scoped rows for both arguments. */
export function comparisonProductGroups(rows: SurveyCInsightRow[], report = productReport(rows)) {
  const byItem = new Map<string, SurveyCInsightRow[]>();
  for (const row of rows) {
    const group = byItem.get(row.selected_item);
    if (group) group.push(row);
    else byItem.set(row.selected_item, [row]);
  }

  const ranked: ComparisonProduct[] = [];
  const limited: ComparisonProduct[] = [];
  for (const product of [...report.top, ...report.worst, ...report.limited]) {
    const comparison = compareIntent(
      leafItemIds(product.node).flatMap((id) => byItem.get(id) ?? []),
    );
    const group = comparison.eligible ? ranked : limited;
    group.push({ ...product, comparison });
  }
  ranked.sort((a, b) => b.conversions * a.tryOns - a.conversions * b.tryOns || b.tryOns - a.tryOns);
  limited.sort((a, b) => b.tryOns - a.tryOns);
  return { ranked, limited };
}
