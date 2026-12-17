import { CATALOG_LEVEL_SINGULAR, leafItemIds, type CatalogNode } from './catalogTaxonomy';
import { periodLabel, type ExportSheet } from './exportInsights';
import type { SurveyCInsightRow } from './fetchSurveyCInsights';
import {
  MIN_INTENT_GAP,
  MIN_INTENT_RESPONSES,
  compareIntent,
  comparisonProductGroups,
  sharePercent,
  type IntentComparison,
} from './intentComparison';
import {
  VALUE_NOTE,
  productReport,
  revenueFor,
  rowsInPeriod,
  volumeOverTime,
  type InsightsPeriod,
  type Revenue,
} from './storeInsights';
import { ATTRIBUTE_DISPLAY } from './surveyCInsights';

interface Scope {
  name: string;
  level: string;
  comparison: IntentComparison;
  value: Revenue;
}

function summarizeScope(rows: SurveyCInsightRow[], node?: CatalogNode): Scope {
  if (node) {
    const ids = new Set(leafItemIds(node));
    rows = rows.filter((row) => ids.has(row.selected_item));
  }
  return {
    name: node?.label ?? 'Store',
    level: node ? CATALOG_LEVEL_SINGULAR[node.level] : 'All products',
    comparison: compareIntent(rows),
    value: revenueFor(rows),
  };
}

function scopesFor(rows: SurveyCInsightRow[], node?: CatalogNode): Scope[] {
  if (node) {
    const children = node.children.map((child) => summarizeScope(rows, child));
    if (node.level !== 'sku') {
      children.sort(({ comparison: a }, { comparison: b }) => b.yes + b.no - a.yes - a.no);
    }
    return [summarizeScope(rows, node), ...children];
  }

  const report = productReport(rows);
  const { ranked, limited } = comparisonProductGroups(rows, report);
  return [
    summarizeScope(rows),
    ...[...ranked, ...limited].map((product) => ({
      name: product.node.label,
      level: 'Product',
      comparison: product.comparison,
      value: { realized: product.realizedRevenue, unrealized: product.unrealizedRevenue },
    })),
    ...report.categories.map((category) => summarizeScope(rows, category.node)),
  ];
}

function points(gap: number | null | undefined) {
  return gap == null ? '' : (Math.sign(gap) * Math.round(Math.abs(gap) * 10)) / 10;
}

function percent(count: number, total: number) {
  return total ? `${points(sharePercent(count, total))}%` : '';
}

function summaryRow({ name, level, comparison, value }: Scope) {
  const { yes, no, eligible, strengths, issues } = comparison;
  const fallback = !yes && !no ? 'No feedback' : !eligible ? 'Limited feedback' : '';
  return [
    name,
    level,
    yes + no,
    yes,
    no,
    percent(yes, yes + no),
    strengths.map((a) => ATTRIBUTE_DISPLAY[a.attribute]).join(' & ') ||
      fallback ||
      'No clear strength',
    points(strengths[0]?.strengthGap),
    issues.map((a) => ATTRIBUTE_DISPLAY[a.attribute]).join(' & ') || fallback || 'No clear issue',
    points(issues[0]?.issueGap),
    value.realized,
    value.unrealized,
  ];
}

function attributeRows({ name, comparison }: Scope) {
  const { yes, no, eligible, attributes } = comparison;
  if (!yes && !no) return [];
  return attributes.map((a) => [
    name,
    ATTRIBUTE_DISPLAY[a.attribute],
    percent(a.yes.positive, yes),
    percent(a.no.positive, no),
    eligible ? points(a.strengthGap) : '',
    percent(a.no.negative, no),
    percent(a.yes.negative, yes),
    eligible ? points(a.issueGap) : '',
    yes,
    a.yes.positive,
    a.yes.neutral,
    a.yes.negative,
    no,
    a.no.positive,
    a.no.neutral,
    a.no.negative,
  ]);
}

/** Keep the comparison export separate so legacy issue counts never appear as new ratings. */
export function buildComparisonSheets(
  rows: SurveyCInsightRow[],
  path: CatalogNode[],
  period: InsightsPeriod,
  asOf: Date,
): ExportSheet[] {
  const scoped = rowsInPeriod(rows, period, asOf);
  const scopes = scopesFor(scoped, path.at(-1));
  const metadata = [
    ['Period', periodLabel(period), 'Through (UTC)', asOf.toISOString().slice(0, 10)],
    ['Selection', path.map((node) => node.label).join(' / ') || 'Store overview'],
  ];
  const sheets: ExportSheet[] = [
    {
      name: 'Intent comparison',
      rows: [
        ...metadata,
        [
          'Yes and No refer to plans to buy the item today. Purchase intent is the share of Yes responses.',
        ],
        [
          'The first row covers the whole selection. Totals overlap across levels, so only add rows at the same level.',
        ],
        [
          `Comparisons require at least ${MIN_INTENT_RESPONSES} Yes and ${MIN_INTENT_RESPONSES} No responses. The largest gap must reach ${MIN_INTENT_GAP} percentage points before rounding. Ties share the lead.`,
        ],
        [
          'Strength gap = % positive among Yes minus % positive among No. Issue gap = % negative among No minus % negative among Yes.',
        ],
        [
          'These differences describe associations with purchase intent. They cannot establish what caused a decision.',
        ],
        [VALUE_NOTE],
        [],
        [
          'Name',
          'Level',
          'Try-ons',
          'Yes responses',
          'No responses',
          'Purchase intent',
          'Top strength',
          'Strength gap (percentage points)',
          'Top issue',
          'Issue gap (percentage points)',
          'Est. Yes value (CAD)',
          'Est. No value (CAD)',
        ],
        ...scopes.map(summaryRow),
      ],
    },
    {
      name: 'Attribute ratings',
      rows: [
        ...metadata,
        [
          'Each percentage uses all responses in the named group, including neutral ratings. A blank rate means the group has no responses.',
        ],
        [
          'Fit is positive for just right, neutral for slightly loose or tight, and negative for too loose or tight.',
        ],
        [
          'For fabric, colour and price, ratings of 4–5 are positive, 3 is neutral and 1–2 are negative.',
        ],
        [],
        [
          'Name',
          'Attribute',
          'Positive among Yes',
          'Positive among No',
          'Yes minus No (percentage points)',
          'Negative among No',
          'Negative among Yes',
          'No minus Yes (percentage points)',
          'Yes responses',
          'Positive Yes count',
          'Neutral Yes count',
          'Negative Yes count',
          'No responses',
          'Positive No count',
          'Neutral No count',
          'Negative No count',
        ],
        ...scopes.flatMap(attributeRows),
      ],
    },
  ];

  if (!path.length) {
    const { granularity, buckets } = volumeOverTime(scoped, period, asOf);
    sheets.push({
      name: 'Try-on volume',
      rows: [
        ...metadata,
        ['Group by', granularity],
        [],
        ['Bucket start (UTC)', 'Try-ons', 'Yes responses', 'No responses', 'Purchase intent'],
        ...buckets.map((b) => [
          b.key,
          b.tryOns,
          b.conversions,
          b.tryOns - b.conversions,
          percent(b.conversions, b.tryOns),
        ]),
      ],
    });
  }
  return sheets;
}
