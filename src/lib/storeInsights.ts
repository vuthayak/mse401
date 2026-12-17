import type { AttributeKey } from '../types/survey';
import {
  CATALOG_TAXONOMY,
  ancestryLabel,
  catalogHref,
  entriesAtLevel,
  leafItemIds,
  type CatalogEntry,
  type CatalogNode,
} from './catalogTaxonomy';
import {
  INSIGHT_ATTRIBUTES,
  happyForAttribute,
  sumForAttribute,
  totalResponses,
  unhappyForAttribute,
  type SurveyCInsightRow,
} from './fetchSurveyCInsights';
import { ATTRIBUTE_DISPLAY, summarizeItemSubset } from './surveyCInsights';

export const LOW_SAMPLE_TRY_ONS = 5;

const currency = new Intl.NumberFormat('en-CA', {
  style: 'currency',
  currency: 'CAD',
});

export function formatCurrency(value: number): string {
  return currency.format(value).replace(/\.00$/, '');
}

function roundPct(n: number): number {
  return Math.round(n * 1000) / 10;
}

/** Reporting periods shared by the dashboard, catalog details and exports. */
export type InsightsPeriod = '7d' | '1m' | '3m' | 'all';

export const PERIOD_OPTIONS: ReadonlyArray<{
  id: InsightsPeriod;
  label: string;
}> = [
  { id: '7d', label: '7 days' },
  { id: '1m', label: '30 days' },
  { id: '3m', label: '90 days' },
  { id: 'all', label: 'All time' },
];

export const DEFAULT_PERIOD: InsightsPeriod = 'all';

/** Lowercase phrasing for KPI hints. */
export const PERIOD_HINTS: Record<InsightsPeriod, string> = {
  '7d': 'past 7 days',
  '1m': 'past 30 days',
  '3m': 'past 90 days',
  all: 'all time',
};

export function rowsInPeriod(
  rows: SurveyCInsightRow[],
  period: InsightsPeriod,
  now = new Date(),
): SurveyCInsightRow[] {
  const start = periodCutoff(period, now)?.getTime() ?? -Infinity;
  const end = now.getTime();
  return rows.filter((row) => {
    const timestamp = Date.parse(row.created_at);
    return timestamp >= start && timestamp <= end;
  });
}

export interface Revenue {
  realized: number;
  unrealized: number;
}

/** Estimated list value by purchase intent. Each response represents one unit. */
export function revenueFor(rows: SurveyCInsightRow[]): Revenue {
  let realized = 0;
  let unrealized = 0;

  for (const row of rows) {
    if (row.unit_price == null) continue;
    const cents = Math.round(row.unit_price * 100);
    const price = cents * row.response_count;
    if (row.intent === 'YES') {
      realized += price;
    } else {
      unrealized += price;
    }
  }

  return { realized: realized / 100, unrealized: unrealized / 100 };
}

export interface AttributeDriver {
  attribute: AttributeKey;
  /** Share of the rows flagging this attribute (0–100). */
  share: number;
}

/**
 * Rank by frequency, breaking ties with the unrounded health score.
 * Every attribute uses the same denominator within the intent group.
 */
function rankDrivers(
  rows: SurveyCInsightRow[],
  kind: 'strength' | 'issue',
): AttributeDriver[] {
  const total = totalResponses(rows);
  if (total === 0) return [];

  const count = kind === 'strength' ? happyForAttribute : unhappyForAttribute;
  return INSIGHT_ATTRIBUTES.map((attribute) => ({
    attribute,
    matches: count(rows, attribute),
    score: sumForAttribute(rows, attribute),
  }))
    .filter(({ matches }) => matches > 0)
    .sort((a, b) =>
      b.matches - a.matches ||
      (kind === 'strength' ? b.score - a.score : a.score - b.score),
    )
    .map(({ attribute, matches }) => ({
      attribute,
      share: roundPct(matches / total),
    }));
}

export function rankedRejections(rows: SurveyCInsightRow[]): AttributeDriver[] {
  return rankDrivers(rows.filter((row) => row.intent === 'NO'), 'issue');
}

/** Include unflagged attributes last so health reports still cover all four. */
export function attributeHealthOrder(rejections: AttributeDriver[]): AttributeKey[] {
  const ranked = rejections.map(({ attribute }) => attribute);
  return [...ranked, ...INSIGHT_ATTRIBUTES.filter((key) => !ranked.includes(key))];
}

export function primaryRejectionReason(
  rows: SurveyCInsightRow[],
): AttributeDriver | null {
  return rankedRejections(rows)[0] ?? null;
}

export function primaryStrength(
  rows: SurveyCInsightRow[],
): AttributeDriver | null {
  const intended = rows.filter((row) => row.intent === 'YES');
  return rankDrivers(intended, 'strength')[0] ?? null;
}

export function rejectionDetail(driver: AttributeDriver | null): string {
  if (!driver) return 'No issues flagged in “No” responses';
  const description = driver.attribute === 'fit'
    ? 'reported a loose or tight fit'
    : 'rated it 1 or 2';
  return `${driver.share}% of “No” responses ${description}`;
}

export const VALUE_NOTE =
  'Each try-on represents one survey response. Estimates use one unit at the current CAD list price and exclude items without a price. Sales are unverified.';

export const HEALTH_NOTE =
  'Fit scores 5 for just right, 3 for slightly loose or tight, and 1 for too loose or tight. Any fit mismatch counts as an issue. Other ratings count as issues at 1 or 2.';

/**
 * Playbook mapping a driver attribute to a merchandising next step. These are
 * heuristics over survey signal, not learned recommendations.
 */
const WEAKNESS_ACTIONS: Record<AttributeKey, string> = {
  fabric: 'Ask shoppers what they would change about the fabric.',
  fit: 'Check which sizes shoppers find too loose or too tight.',
  colour: 'Compare feedback across colours before changing the selection.',
  price: 'Compare the price with similar items in the store.',
};

const STRENGTH_ACTIONS: Record<AttributeKey, string> = {
  fabric: 'Highlight how the fabric feels on the product sign.',
  fit: 'Check that popular sizes are in stock.',
  colour: 'Feature well-rated colours on the rack.',
  price: 'Check how customers rate the price of similar items.',
};

export function suggestedAction(
  driver: AttributeDriver | null,
  kind: 'top' | 'worst',
  tryOns: number,
): string {
  if (tryOns < LOW_SAMPLE_TRY_ONS) {
    return 'Collect more responses before making changes.';
  }
  if (!driver) {
    return kind === 'top'
      ? 'Keep tracking what shoppers like.'
      : 'Ask shoppers what held them back.';
  }
  return kind === 'top'
    ? STRENGTH_ACTIONS[driver.attribute]
    : WEAKNESS_ACTIONS[driver.attribute];
}

export interface StoreExecutiveMetrics {
  tryOns: number;
  conversions: number;
  conversionRate: number;
  realizedRevenue: number;
  unrealizedRevenue: number;
  primaryRejection: AttributeDriver | null;
}

/** Computes over the facts it is given — filter with `rowsInPeriod` first. */
export function storeExecutiveMetrics(
  rows: SurveyCInsightRow[],
): StoreExecutiveMetrics {
  const tryOns = totalResponses(rows);
  const conversions = totalResponses(rows.filter((row) => row.intent === 'YES'));
  const revenue = revenueFor(rows);

  return {
    tryOns,
    conversions,
    conversionRate: tryOns === 0 ? 0 : roundPct(conversions / tryOns),
    realizedRevenue: revenue.realized,
    unrealizedRevenue: revenue.unrealized,
    primaryRejection: primaryRejectionReason(rows),
  };
}

export interface SkuPerformance {
  node: CatalogNode;
  href: string;
  categoryLabel: string;
  tryOns: number;
  conversions: number;
  conversionRate: number;
  realizedRevenue: number;
  unrealizedRevenue: number;
  rejectionReason: AttributeDriver | null;
  strengthDriver: AttributeDriver | null;
}

function skuPerformance(
  entry: CatalogEntry,
  skuRows: SurveyCInsightRow[],
): SkuPerformance {
  const tryOns = totalResponses(skuRows);
  const conversions = totalResponses(
    skuRows.filter((row) => row.intent === 'YES'),
  );
  const revenue = revenueFor(skuRows);

  return {
    node: entry.node,
    href: catalogHref(entry.path),
    categoryLabel: ancestryLabel(entry.path),
    tryOns,
    conversions,
    conversionRate: tryOns === 0 ? 0 : roundPct(conversions / tryOns),
    realizedRevenue: revenue.realized,
    unrealizedRevenue: revenue.unrealized,
    rejectionReason: primaryRejectionReason(skuRows),
    strengthDriver: primaryStrength(skuRows),
  };
}

export interface SkuPerformanceSplit {
  top: SkuPerformance[];
  worst: SkuPerformance[];
  /** Store-wide conversion (0–100) across the same rows, used as the split line. */
  storeConversionRate: number;
}

function rankByIntent(kind: 'top' | 'worst') {
  return (a: SkuPerformance, b: SkuPerformance) => {
    const aLow = a.tryOns < LOW_SAMPLE_TRY_ONS;
    const bLow = b.tryOns < LOW_SAMPLE_TRY_ONS;
    if (aLow !== bLow) return aLow ? 1 : -1;

    // Compare exact rates before breaking ties by response count.
    const difference = a.conversions * b.tryOns - b.conversions * a.tryOns;
    return (kind === 'top' ? -difference : difference) || b.tryOns - a.tryOns;
  };
}

/** Rank all rated styles in the supplied period, optionally limiting each group. */
export function skuPerformanceSplit(
  rows: SurveyCInsightRow[],
  limit?: number,
): SkuPerformanceSplit {
  const byItem = new Map<string, SurveyCInsightRow[]>();
  for (const row of rows) {
    const group = byItem.get(row.selected_item);
    if (group) group.push(row);
    else byItem.set(row.selected_item, [row]);
  }
  const all = entriesAtLevel('sku')
    .map((entry) => skuPerformance(
      entry,
      leafItemIds(entry.node).flatMap((id) => byItem.get(id) ?? []),
    ))
    .filter((perf) => perf.tryOns > 0);

  const storeTryOns = totalResponses(rows);
  const storeConversions = totalResponses(
    rows.filter((row) => row.intent === 'YES'),
  );
  const storeConversionRate =
    storeTryOns === 0 ? 0 : roundPct(storeConversions / storeTryOns);

  const top: SkuPerformance[] = [];
  const worst: SkuPerformance[] = [];
  for (const perf of all) {
    // Keep all-No periods in the issue group even though every rate equals 0%.
    if (
      perf.conversions > 0 &&
      perf.conversions * storeTryOns >= storeConversions * perf.tryOns
    ) {
      top.push(perf);
    } else {
      worst.push(perf);
    }
  }

  return {
    top: top.sort(rankByIntent('top')).slice(0, limit),
    worst: worst.sort(rankByIntent('worst')).slice(0, limit),
    storeConversionRate,
  };
}

/** Keep the on-screen comparison and exported sections in the same order. */
export function productReport(rows: SurveyCInsightRow[]) {
  const split = skuPerformanceSplit(rows);
  const products = [...split.top, ...split.worst];
  const categories = CATALOG_TAXONOMY.map((node) => ({
    node, stats: summarizeItemSubset(rows, leafItemIds(node)),
  })).sort((a, b) => b.stats.responses - a.stats.responses);
  return {
    storeConversionRate: split.storeConversionRate,
    productCount: products.length,
    top: split.top.filter((product) => product.tryOns >= LOW_SAMPLE_TRY_ONS),
    worst: split.worst.filter((product) => product.tryOns >= LOW_SAMPLE_TRY_ONS),
    limited: products.filter((product) => product.tryOns < LOW_SAMPLE_TRY_ONS)
      .sort((a, b) => b.tryOns - a.tryOns),
    categories,
  };
}

export function driverLabel(driver: AttributeDriver | null): string {
  return driver ? ATTRIBUTE_DISPLAY[driver.attribute] : '—';
}

export type VolumeGranularity = 'day' | 'week' | 'month';

export interface VolumeBucket {
  /** Bucket start as YYYY-MM-DD (UTC). */
  key: string;
  label: string;
  tryOns: number;
  conversions: number;
  /** Purchase intent rate within the bucket (0–100). */
  conversionRate: number;
}

export interface VolumeSeries {
  period: InsightsPeriod;
  granularity: VolumeGranularity;
  buckets: VolumeBucket[];
  /** Axis ceiling — evenly divisible so try-on ticks land on equal integer steps. */
  maxTryOns: number;
  /** Axis ceiling for conversion % (at least 100, or a round step above the peak). */
  maxConversionRate: number;
}

const MS_DAY = 24 * 60 * 60 * 1000;

function utcDayStart(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function addUtcDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_DAY);
}

function formatDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Monday-start week key in UTC. */
function weekStartKey(date: Date): string {
  const day = utcDayStart(date);
  const dow = day.getUTCDay(); // 0 Sun … 6 Sat
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  return formatDayKey(addUtcDays(day, mondayOffset));
}

function monthStartKey(date: Date): string {
  return formatDayKey(
    new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)),
  );
}

export function periodCutoff(period: InsightsPeriod, now: Date): Date | null {
  const today = utcDayStart(now);
  switch (period) {
    case '7d':
      return addUtcDays(today, -6);
    case '1m':
      return addUtcDays(today, -29);
    case '3m':
      return addUtcDays(today, -89);
    case 'all':
      return null;
  }
}

function granularityFor(
  period: InsightsPeriod,
  spanDays: number,
): VolumeGranularity {
  switch (period) {
    case '7d':
      return 'day';
    case '1m':
      // ~30 daily bars stay readable; weekly only if the window somehow balloons.
      return spanDays > 45 ? 'week' : 'day';
    case '3m':
      return 'week';
    case 'all':
      return spanDays > 120 ? 'month' : 'week';
  }
}

function bucketKeyFor(iso: string, granularity: VolumeGranularity): string {
  const date = new Date(iso);
  if (granularity === 'day') return formatDayKey(utcDayStart(date));
  if (granularity === 'week') return weekStartKey(date);
  return monthStartKey(date);
}

function nextBucketStart(key: string, granularity: VolumeGranularity): Date {
  const start = new Date(`${key}T00:00:00.000Z`);
  if (granularity === 'day') return addUtcDays(start, 1);
  if (granularity === 'week') return addUtcDays(start, 7);
  return new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1),
  );
}

function formatBucketLabel(key: string, granularity: VolumeGranularity): string {
  const date = new Date(`${key}T00:00:00.000Z`);
  if (granularity === 'month') {
    return date.toLocaleDateString('en-CA', {
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    });
  }
  return date.toLocaleDateString('en-CA', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function conversionAxisMax(peakRate: number): number {
  if (peakRate <= 0) return 100;
  if (peakRate <= 100) return 100;
  return Math.ceil(peakRate / 10) * 10;
}

/**
 * Axis ceiling for try-on counts: the smallest multiple of `divisions` that
 * is ≥ peak, so ticks land on even integer steps (0, step, 2·step, …).
 */
function evenCountAxisMax(peak: number, divisions = 4): number {
  if (peak <= 0) return divisions;
  const step = Math.max(1, Math.ceil(peak / divisions));
  return step * divisions;
}

/**
 * Buckets try-ons and conversion rate over an adjustable window.
 * Empty buckets are filled so the time axis stays continuous.
 */
export function volumeOverTime(
  rows: SurveyCInsightRow[],
  period: InsightsPeriod = DEFAULT_PERIOD,
  now = new Date(),
): VolumeSeries {
  const cutoff = periodCutoff(period, now);
  const filtered = rowsInPeriod(rows, period, now);

  const today = utcDayStart(now);
  let rangeStart: Date;
  const rangeEnd = today;

  if (cutoff) {
    rangeStart = cutoff;
  } else if (filtered.length === 0) {
    rangeStart = addUtcDays(today, -29);
  } else {
    const first = filtered.reduce(
      (min, row) => Math.min(min, Date.parse(row.created_at)),
      today.getTime(),
    );
    rangeStart = utcDayStart(new Date(first));
  }

  const spanDays = Math.max(
    1,
    Math.round((rangeEnd.getTime() - rangeStart.getTime()) / MS_DAY) + 1,
  );
  const granularity = granularityFor(period, spanDays);

  const startKey = bucketKeyFor(rangeStart.toISOString(), granularity);
  const endKey = bucketKeyFor(rangeEnd.toISOString(), granularity);

  const counts = new Map<string, { tryOns: number; conversions: number }>();
  for (const row of filtered) {
    const key = bucketKeyFor(row.created_at, granularity);
    const existing = counts.get(key) ?? { tryOns: 0, conversions: 0 };
    existing.tryOns += row.response_count;
    if (row.intent === 'YES') existing.conversions += row.response_count;
    counts.set(key, existing);
  }

  const buckets: VolumeBucket[] = [];
  let cursor = startKey;
  // Guard against pathological ranges.
  for (let i = 0; i < 400; i += 1) {
    const tally = counts.get(cursor) ?? { tryOns: 0, conversions: 0 };
    buckets.push({
      key: cursor,
      label: formatBucketLabel(cursor, granularity),
      tryOns: tally.tryOns,
      conversions: tally.conversions,
      conversionRate:
        tally.tryOns === 0
          ? 0
          : roundPct(tally.conversions / tally.tryOns),
    });
    if (cursor === endKey) break;
    cursor = formatDayKey(nextBucketStart(cursor, granularity));
    if (cursor > endKey) break;
  }

  const maxTryOns = Math.max(0, ...buckets.map((b) => b.tryOns));
  const maxConversionRate = Math.max(
    0,
    ...buckets.map((b) => b.conversionRate),
  );

  return {
    period,
    granularity,
    buckets,
    maxTryOns: evenCountAxisMax(maxTryOns),
    maxConversionRate: conversionAxisMax(maxConversionRate),
  };
}
