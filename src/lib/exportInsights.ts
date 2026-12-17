import {
  CATALOG_DEPTH_HEADINGS,
  CATALOG_LEVEL_PLURAL,
  CATALOG_LEVEL_SINGULAR,
  leafItemIds,
  type CatalogNode,
} from './catalogTaxonomy';
import {
  INSIGHT_ATTRIBUTES,
  happyForAttribute,
  unhappyForAttribute,
  type SurveyCInsightRow,
} from './fetchSurveyCInsights';
import {
  DEFAULT_PERIOD,
  HEALTH_NOTE,
  LOW_SAMPLE_TRY_ONS,
  VALUE_NOTE,
  PERIOD_HINTS,
  PERIOD_OPTIONS,
  attributeHealthOrder,
  driverLabel,
  primaryStrength,
  rankedRejections,
  rejectionDetail,
  revenueFor,
  rowsInPeriod,
  productReport,
  storeExecutiveMetrics,
  suggestedAction,
  volumeOverTime,
  type AttributeDriver,
  type InsightsPeriod,
  type SkuPerformance,
  type VolumeGranularity,
} from './storeInsights';
import { ATTRIBUTE_DISPLAY, summarizeItemSubset } from './surveyCInsights';

/** One sheet: name + array-of-arrays (rows of cell values). */
export type ExportSheet = {
  name: string;
  rows: (string | number)[][];
};

export function periodLabel(period: InsightsPeriod): string {
  return PERIOD_OPTIONS.find((o) => o.id === period)?.label ?? period;
}

function granularityLabel(g: VolumeGranularity): string {
  switch (g) {
    case 'day':
      return 'daily';
    case 'week':
      return 'weekly';
    case 'month':
      return 'monthly';
  }
}

function periodMeta(period: InsightsPeriod): string {
  return `Period: ${periodLabel(period)}`;
}

function sheetWithHeader(
  title: string,
  meta: string[],
  headers: string[],
  dataRows: (string | number)[][],
): (string | number)[][] {
  return [[title], ...meta.map((m) => [m]), [], headers, ...dataRows];
}

function summaryDrivers(
  rows: SurveyCInsightRow[],
  yes: number,
  no: number,
  issue: AttributeDriver | null,
): string[][] {
  const strength = primaryStrength(rows);
  return [
    [
      'Top strength among “Yes”',
      driverLabel(strength),
      strength
        ? `${strength.share}% positive among ${yes} “Yes”`
        : yes
          ? 'No positive ratings'
          : 'No “Yes” responses',
    ],
    ['Top issue among “No”', driverLabel(issue), no ? rejectionDetail(issue) : 'No “No” responses'],
  ];
}

function productSheet(
  title: string,
  kind: 'top' | 'worst' | 'limited',
  rows: SkuPerformance[],
  period: InsightsPeriod,
  average: number,
): ExportSheet {
  const limited = kind === 'limited';
  const top = kind === 'top';
  return {
    name: title,
    rows: sheetWithHeader(
      title,
      [
        periodMeta(period),
        limited
          ? `Fewer than ${LOW_SAMPLE_TRY_ONS} try-ons per product. These results are too early to rank.`
          : `Store avg purchase intent: ${average}%`,
      ],
      [
        'SKU',
        'Category',
        'Try-ons',
        'Purchase intent %',
        top ? 'Top strength' : 'Top issue',
        'Driver detail',
        top ? 'Est. “Yes” value (CAD)' : 'Est. “No” value (CAD)',
        'Suggested action',
        'Yes responses',
        'No responses',
        ...(limited ? ['Top strength', 'Strength detail', 'Est. “Yes” value (CAD)'] : []),
      ],
      rows.map((perf) => {
        const yes = perf.conversions;
        const no = perf.tryOns - yes;
        const strength = perf.strengthDriver;
        const issue = perf.rejectionReason;
        const positive = strength ? `${strength.share}% of ${yes} “Yes”` : '';
        const negative = issue ? `${issue.share}% of ${no} “No”` : '';
        const driver = top ? strength : issue;
        return [
          perf.node.label,
          perf.categoryLabel,
          perf.tryOns,
          `${perf.conversionRate}%`,
          driverLabel(driver),
          top ? positive : negative,
          top ? perf.realizedRevenue : perf.unrealizedRevenue,
          suggestedAction(driver, top ? 'top' : 'worst', perf.tryOns),
          yes,
          no,
          ...(limited ? [driverLabel(strength), positive, perf.realizedRevenue] : []),
        ];
      }),
    ),
  };
}

function childCountLabel(node: CatalogNode): string {
  const count = node.children.length;
  if (count === 0) return 'single variation';
  const level = node.children[0].level;
  const noun = count === 1 ? CATALOG_LEVEL_SINGULAR[level] : CATALOG_LEVEL_PLURAL[level];
  return `${count} ${noun}`;
}

/** Export all products, including rows hidden by the dashboard's display limit. */
export function buildHomeExportSheets(
  rows: SurveyCInsightRow[],
  period: InsightsPeriod = DEFAULT_PERIOD,
  now = new Date(),
): ExportSheet[] {
  const scoped = rowsInPeriod(rows, period, now);
  const metrics = storeExecutiveMetrics(scoped);
  const series = volumeOverTime(rows, period, now);
  const { top, worst, limited, categories, storeConversionRate } = productReport(scoped);

  const executive: ExportSheet = {
    name: 'Executive summary',
    rows: sheetWithHeader(
      'Executive summary',
      [periodMeta(period)],
      ['Metric', 'Value', 'Detail'],
      [
        ['Fitting room try-ons', metrics.tryOns, PERIOD_HINTS[period]],
        [
          'Purchase intent',
          metrics.tryOns ? `${metrics.conversionRate}%` : '',
          `${metrics.conversions} of ${metrics.tryOns} intended to buy`,
        ],
        ['Est. “No” value (CAD)', metrics.unrealizedRevenue, VALUE_NOTE],
        ['Est. “Yes” value (CAD)', metrics.realizedRevenue, ''],
        ...summaryDrivers(
          scoped,
          metrics.conversions,
          metrics.tryOns - metrics.conversions,
          metrics.primaryRejection,
        ),
      ],
    ),
  };

  const volume: ExportSheet = {
    name: 'Try-on volume',
    rows: sheetWithHeader(
      'Try-on volume over time',
      [periodMeta(period), `Granularity: ${granularityLabel(series.granularity)}`],
      ['Bucket start (UTC)', 'Try-ons', 'Intended to buy', 'Purchase intent %'],
      series.buckets.map((b) => [
        b.key,
        b.tryOns,
        b.conversions,
        b.tryOns ? `${b.conversionRate}%` : '',
      ]),
    ),
  };

  const browse: ExportSheet = {
    name: 'Browse by category',
    rows: sheetWithHeader(
      'Browse by category',
      [periodMeta(period)],
      ['Category', 'Try-ons', 'Purchase intent %'],
      categories.map(({ node, stats }) => [
        node.label,
        stats.responses,
        stats.responses > 0 ? `${stats.purchaseRate}%` : '',
      ]),
    ),
  };

  const sheets = [executive, volume, browse];
  if (top.length) {
    sheets.push(productSheet('At or above average', 'top', top, period, storeConversionRate));
  }
  if (worst.length) {
    const title = metrics.conversions ? 'Below average' : 'No purchase intent';
    sheets.push(productSheet(title, 'worst', worst, period, storeConversionRate));
  }
  if (limited.length) {
    sheets.push(productSheet('Limited feedback', 'limited', limited, period, storeConversionRate));
  }
  return sheets;
}

function percentage(count: number, total: number): string {
  return total ? `${Math.round((1000 * count) / total) / 10}%` : '';
}

function rowsForNode(rows: SurveyCInsightRow[], node: CatalogNode): SurveyCInsightRow[] {
  const ids = new Set(leafItemIds(node));
  return rows.filter((row) => ids.has(row.selected_item));
}

/** Build category drill-down sheets (2–3, skipping empty ones). */
export function buildCategoryExportSheets(
  rows: SurveyCInsightRow[],
  path: CatalogNode[],
  period: InsightsPeriod = DEFAULT_PERIOD,
  now = new Date(),
): ExportSheet[] {
  if (path.length === 0) return [];
  const node = path[path.length - 1];
  const scoped = rowsForNode(rowsInPeriod(rows, period, now), node);
  const stats = summarizeItemSubset(scoped, leafItemIds(node));
  const revenue = revenueFor(scoped);
  const rejections = rankedRejections(scoped);
  const rejection = rejections[0] ?? null;
  const yes = stats.purchaseCount;
  const no = stats.responses - yes;
  const pathLabel = path.map((n) => n.label).join(' / ');
  const sheets: ExportSheet[] = [];

  sheets.push({
    name: 'Category summary',
    rows: sheetWithHeader(
      node.label,
      [
        `Category path: ${pathLabel}`,
        `Level: ${CATALOG_LEVEL_SINGULAR[node.level]}`,
        periodMeta(period),
      ],
      ['Metric', 'Value', 'Detail'],
      [
        [
          'Try-ons',
          stats.responses,
          node.children.length > 0 ? childCountLabel(node) : 'single variation',
        ],
        [
          'Purchase intent',
          stats.responses ? `${stats.purchaseRate}%` : '',
          `${stats.purchaseCount} intended to buy`,
        ],
        ['Est. “No” value (CAD)', revenue.unrealized, VALUE_NOTE],
        ['Est. “Yes” value (CAD)', revenue.realized, ''],
        ...summaryDrivers(scoped, yes, no, rejection),
      ],
    ),
  });

  if (stats.responses > 0) {
    const intended = scoped.filter((row) => row.intent === 'YES');
    const declined = scoped.filter((row) => row.intent === 'NO');
    sheets.push({
      name: 'Attribute ratings',
      rows: sheetWithHeader(
        'Attribute ratings',
        [
          `Category path: ${pathLabel}`,
          periodMeta(period),
          `Based on ${yes} “Yes” and ${no} “No” responses. A try-on can flag more than one issue.`,
          HEALTH_NOTE,
        ],
        [
          'Attribute',
          'Positive among Yes',
          'Issues among No',
          'Issues overall',
          'Score / 5',
          'Positive count among Yes',
          'Issue count among No',
          'Issue count overall',
        ],
        attributeHealthOrder(rejections).map((key) => {
          const positive = happyForAttribute(intended, key);
          const issues = unhappyForAttribute(declined, key);
          return [
            ATTRIBUTE_DISPLAY[key],
            percentage(positive, yes),
            percentage(issues, no),
            `${stats.attributes[key].unhappyRate}%`,
            stats.attributes[key].mean,
            positive,
            issues,
            unhappyForAttribute(scoped, key),
          ];
        }),
      ),
    });
  }

  if (node.children.length > 0) {
    const showingVariations = node.children.every((child) => child.level === 'variation');
    const heading =
      CATALOG_DEPTH_HEADINGS[Math.min(path.length, CATALOG_DEPTH_HEADINGS.length - 1)];

    const children = node.children.map((child) => ({
      child,
      stats: summarizeItemSubset(scoped, leafItemIds(child)),
    }));
    if (!showingVariations) children.sort((a, b) => b.stats.responses - a.stats.responses);
    sheets.push({
      name: showingVariations ? 'Variations' : 'Child categories',
      rows: sheetWithHeader(
        heading,
        [`Category path: ${pathLabel}`, periodMeta(period)],
        [
          ...(showingVariations ? ['Variation', 'Price (CAD)'] : ['Name', 'Level', 'Children']),
          'Try-ons',
          'Purchase intent %',
          ...(showingVariations ? [] : ['Avg score']),
          'Fabric avg',
          'Fit health avg',
          'Colour avg',
          'Price avg',
        ],
        children.map(({ child, stats }) => [
          child.label,
          ...(showingVariations
            ? [stats.unitPrice ?? '']
            : [CATALOG_LEVEL_SINGULAR[child.level], childCountLabel(child)]),
          stats.responses,
          stats.responses ? `${stats.purchaseRate}%` : '',
          ...(showingVariations ? [] : [stats.responses ? stats.overallMean : '']),
          ...INSIGHT_ATTRIBUTES.map((key) => (stats.responses ? stats.attributes[key].mean : '')),
        ]),
      ),
    });
  }

  return sheets;
}

/** Escape a cell for RFC 4180 CSV. */
function csvCell(value: string | number): string {
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function sheetToCsv(sheet: ExportSheet): string {
  const lines = sheet.rows.map((row) => row.map(csvCell).join(','));
  return [`# ${sheet.name}`, ...lines].join('\r\n');
}

/**
 * Download insights as a single CSV (one section per sheet).
 * Replaces the abandoned `xlsx` package to avoid known prototype-pollution advisories.
 */
export function downloadInsightsWorkbook(sheets: ExportSheet[], filename: string): void {
  const body = sheets.map(sheetToCsv).join('\r\n\r\n');
  // Include a UTF-8 BOM so spreadsheet apps preserve punctuation and accents.
  const blob = new Blob(['\uFEFF', body], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.csv') ? filename : filename.replace(/\.xlsx$/i, '.csv');
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function homeExportFilename(now = new Date()): string {
  return `fitting-room-insights-${now.toISOString().slice(0, 10)}.csv`;
}

export function categoryExportFilename(path: CatalogNode[], now = new Date()): string {
  const slug = path.map((n) => n.id).join('-') || 'category';
  return `fitting-room-insights-${slug}-${now.toISOString().slice(0, 10)}.csv`;
}
