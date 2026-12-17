import { describe, expect, it, vi } from 'vitest';
import { resolveCatalogPath } from './catalogTaxonomy';
import {
  buildCategoryExportSheets,
  buildHomeExportSheets,
  categoryExportFilename,
  downloadInsightsWorkbook,
  homeExportFilename,
  periodLabel,
} from './exportInsights';
import type { SurveyCInsightRow } from './fetchSurveyCInsights';
import { makeInsightFact as fact } from '../test/fixtures';

/** Fixed "now" for period filtering: 2026-07-27 UTC. */
const NOW = new Date('2026-07-27T12:00:00.000Z');

const FIXTURE: SurveyCInsightRow[] = [
  // Within 7d
  fact({
    selected_item: 'nike-windrunner-black-m',
    created_at: '2026-07-25T00:00:00.000Z',
    intent: 'YES',
    fabric: 5,
    fit: 5,
    colour: 4,
    price: 4,
  }),
  fact({
    selected_item: 'essential-zip-hoodie-black-m',
    created_at: '2026-07-24T00:00:00.000Z',
    intent: 'NO',
    fabric: 2,
    fit: 1,
    colour: 3,
    price: 2,
  }),
  // Within 1m but outside 7d
  fact({
    selected_item: 'waterloo-zip-hoodie-heather-grey-m',
    created_at: '2026-07-10T00:00:00.000Z',
    intent: 'YES',
    fabric: 4,
    fit: 4,
    colour: 5,
    price: 3,
  }),
  // Outside 1m (within 3m)
  fact({
    selected_item: 'chevrolet-graphic-jersey-maroon-m',
    created_at: '2026-05-15T00:00:00.000Z',
    intent: 'NO',
    fabric: 2,
    fit: 2,
    colour: 2,
    price: 1,
  }),
  // Outside 3m
  fact({
    selected_item: 'adidas-santiago-track-colourblock-navy-m',
    created_at: '2025-12-01T00:00:00.000Z',
    intent: 'YES',
    fabric: 5,
    fit: 4,
    colour: 4,
    price: 5,
  }),
];

describe('periodLabel', () => {
  it('maps period ids to dashboard labels', () => {
    expect(periodLabel('7d')).toBe('7 days');
    expect(periodLabel('1m')).toBe('30 days');
    expect(periodLabel('3m')).toBe('90 days');
    expect(periodLabel('all')).toBe('All time');
  });
});

describe('buildHomeExportSheets', () => {
  it('exports only limited feedback when every style has a single response', () => {
    const sheets = buildHomeExportSheets(FIXTURE, undefined, NOW);

    expect(sheets.map((s) => s.name)).toEqual([
      'Executive summary',
      'Try-on volume',
      'Browse by category',
      'Limited feedback',
    ]);

    const exec = sheets[0];
    expect(exec.rows[0][0]).toBe('Executive summary');
    expect(exec.rows[1][0]).toBe('Period: All time');
    expect(exec.rows[3]).toEqual(['Metric', 'Value', 'Detail']);
    // try-ons = all 5 fixture response_counts
    expect(exec.rows[4]).toEqual([
      'Fitting room try-ons',
      5,
      'all time',
    ]);

    const volume = sheets[1];
    expect(volume.rows[1][0]).toBe('Period: All time');
    expect(String(volume.rows[2][0])).toMatch(/^Granularity:/);

    const browse = sheets[2];
    expect(browse.rows[1][0]).toBe('Period: All time');
    expect(browse.rows[3]).toEqual([
      'Category',
      'Try-ons',
      'Purchase intent %',
    ]);

    const limited = sheets[3];
    expect(limited.rows[1][0]).toBe('Period: All time');
    expect(limited.rows[2][0]).toContain('Fewer than 5 try-ons');
    expect(limited.rows.slice(5)).toHaveLength(FIXTURE.length);
  });

  it('partitions styles once, orders by response count and keeps both drivers for limited feedback', () => {
    const rows = [
      ...Array(5).fill(FIXTURE[0]),
      ...Array(6).fill(FIXTURE[1]),
      FIXTURE[2], { ...FIXTURE[1], selected_item: FIXTURE[2].selected_item, unit_price: 65 },
      ...Array(4).fill(FIXTURE[3]),
      FIXTURE[4],
    ];
    const [, , browse, top, below, limited] = buildHomeExportSheets(rows, 'all', NOW);
    expect([top.name, below.name, limited.name]).toEqual([
      'At or above average', 'Below average', 'Limited feedback',
    ]);
    expect(browse.rows[4][0]).toBe('Hoodies');
    expect(top.rows.slice(5).map((row) => row[0])).toEqual(['Nike Windrunner Windbreaker']);
    expect(below.rows.slice(5).map((row) => row[0])).toEqual(['Essential Full-Zip Hoodie']);
    expect(limited.rows.slice(5).map((row) => row[2])).toEqual([4, 2, 1]);
    expect(limited.rows[6]).toEqual([
      'University of Waterloo Zip Hoodie', 'Hoodies · Zip Hoodies', 2, '50%',
      'Fit', '100% of 1 “No”', 65, 'Collect more responses before making changes.',
      1, 1, 'Colour', '100% of 1 “Yes”', 65,
    ]);
  });

  it.each([
    ['7d', 2, 1, 1],
    ['1m', 3, 2, 1],
    ['3m', 4, 2, 2],
    ['all', 5, 3, 2],
  ] as const)('uses %s for all summaries, categories and styles', (period, total, yes, no) => {
    const sheets = buildHomeExportSheets(FIXTURE, period, NOW);
    for (const sheet of sheets) {
      expect(sheet.rows[1][0]).toBe(`Period: ${periodLabel(period)}`);
    }
    const [exec, volume, browse, limited] = sheets;
    expect(exec.rows[4][1]).toBe(total);
    expect(volume.rows.slice(5).reduce((sum, row) => sum + Number(row[1]), 0)).toBe(total);
    expect(browse.rows.slice(4).reduce((sum, row) => sum + Number(row[1]), 0)).toBe(total);
    // Each fixture response rates a distinct style, entirely Yes or entirely No.
    expect(limited.rows.slice(5).filter((row) => row[3] === '100%')).toHaveLength(yes);
    expect(limited.rows.slice(5).filter((row) => row[3] === '0%')).toHaveLength(no);
  });

  it('exports every rated style without calling zero intent below a zero average', () => {
    const rows = FIXTURE.flatMap((row) => Array(5).fill({ ...row, intent: 'NO' }));
    const sheets = buildHomeExportSheets(rows, 'all', NOW);
    expect(sheets).toHaveLength(4);
    const worst = sheets[3];
    expect(worst.name).toBe('No purchase intent');
    expect(worst.rows[0]).toEqual(['No purchase intent']);
    expect(worst.rows.slice(5)).toHaveLength(FIXTURE.length);
  });

  it('keeps distinct estimates in CAD, ISO dates and gaps for unsampled days', () => {
    const sheets = buildHomeExportSheets(FIXTURE, '1m', NOW);
    const [exec, volume] = sheets;
    expect(exec.rows).toContainEqual(['Purchase intent', '66.7%', '2 of 3 intended to buy']);
    expect(exec.rows).toContainEqual(['Top strength among “Yes”', 'Fabric', '100% positive among 2 “Yes”']);
    expect(exec.rows).toContainEqual(['Est. “No” value (CAD)', 55, expect.stringContaining('Sales are unverified')]);
    expect(exec.rows).toContainEqual(['Est. “Yes” value (CAD)', 185, '']);
    expect(volume.rows).toContainEqual(['2026-07-24', 1, 0, '0%']);
    expect(volume.rows).toContainEqual(['2026-07-26', 0, 0, '']);
    expect(JSON.stringify(sheets)).not.toMatch(/lost revenue|realized|buyers|conversion/i);
  });

  it('handles empty rows without throwing', () => {
    const sheets = buildHomeExportSheets([], undefined, NOW);
    expect(sheets).toHaveLength(3);
    expect(sheets[0].rows[4][1]).toBe(0);
    expect(sheets[0].rows).toContainEqual(['Top strength among “Yes”', '—', 'No “Yes” responses']);
  });
});

describe('buildCategoryExportSheets', () => {
  it('builds summary + attribute + children for apparel node', () => {
    const path = resolveCatalogPath(['hoodies']);
    expect(path).not.toBeNull();
    const sheets = buildCategoryExportSheets(FIXTURE, path!, undefined, NOW);

    expect(sheets[0].name).toBe('Category summary');
    expect(sheets[0].rows[1][0]).toBe('Category path: Hoodies');
    expect(sheets[0].rows[3][0]).toBe('Period: All time');

    expect(sheets.some((s) => s.name === 'Attribute ratings')).toBe(true);
    expect(sheets.some((s) => s.name === 'Child categories')).toBe(true);

    const attrs = sheets.find((s) => s.name === 'Attribute ratings')!;
    expect(attrs.rows[2][0]).toBe('Period: All time');
    expect(attrs.rows.some((r) => r[0] === 'Fabric')).toBe(true);
  });

  it('filters category metrics, values, attribute ratings and child counts together', () => {
    const path = resolveCatalogPath(['hoodies'])!;
    const sheets = buildCategoryExportSheets(FIXTURE, path, '7d', NOW);
    for (const sheet of sheets) {
      expect(sheet.rows).toContainEqual(['Period: 7 days']);
    }
    const [summary, health, children] = sheets;
    expect(summary.rows).toContainEqual(['Try-ons', 1, '2 design types']);
    expect(summary.rows).toContainEqual(['Purchase intent', '0%', '0 intended to buy']);
    expect(summary.rows).toContainEqual(['Est. “Yes” value (CAD)', 0, '']);
    expect(health.rows).toContainEqual(['Fabric', '', '100%', '100%', 2, 0, 1, 1]);
    expect(children.rows.find(([name]) => name === 'Zip Hoodies')?.slice(3, 5))
      .toEqual([1, '0%']);
  });

  it('keeps the variations sheet when the selected period has no responses', () => {
    const path = resolveCatalogPath([
      'hoodies',
      'zip-hoodies',
      'waterloo-zip-hoodie',
    ]);
    expect(path).not.toBeNull();
    const sheets = buildCategoryExportSheets(FIXTURE, path!, '7d', NOW);
    expect(sheets.map((sheet) => sheet.name)).toEqual(['Category summary', 'Variations']);
    expect(sheets[1].rows).toContainEqual(['Period: 7 days']);
    expect(sheets[1].rows).toContainEqual(['Heather grey · M', '', 0, '', '', '', '', '']);
  });

  it('uses changed catalog prices for estimates, SKU rankings and variations', () => {
    const rows = Array(2).fill({ ...FIXTURE[0], unit_price: 91.25 });
    const [exec, , , limited] = buildHomeExportSheets(rows, undefined, NOW);
    const path = resolveCatalogPath(['jackets', 'windbreakers', 'nike-windrunner'])!;
    const [summary, , variations] = buildCategoryExportSheets(rows, path, undefined, NOW);
    for (const sheet of [exec, summary]) {
      expect(sheet.rows).toContainEqual(['Est. “Yes” value (CAD)', 182.5, '']);
    }
    expect(limited.rows.at(-1)?.at(-1)).toEqual(182.5);
    expect(variations.rows.find(([label]) => label === 'Black · M')?.[1]).toBe(91.25);
    expect(variations.rows.find(([label]) => label === 'Black · S')?.[1]).toBe('');
  });

  it('exports ranked fit health and distinguishes overall issues from No responses', () => {
    const path = resolveCatalogPath(['hoodies'])!;
    const [summary, health] = buildCategoryExportSheets(FIXTURE, path, undefined, NOW);
    expect(summary.rows).toContainEqual(['Top issue among “No”', 'Fit', expect.stringContaining('loose or tight')]);
    expect(summary.rows).toContainEqual(['Top strength among “Yes”', 'Colour', '100% positive among 1 “Yes”']);
    expect(health.rows.slice(-4)[0]).toEqual(['Fit', '0%', '100%', '100%', 2, 0, 1, 2]);
    expect(health.rows).toContainEqual(['Fabric', '100%', '100%', '50%', 3, 1, 1, 1]);
  });

  it('skips attribute ratings when category has no responses', () => {
    const path = resolveCatalogPath(['hoodies']);
    const sheets = buildCategoryExportSheets([], path!);
    expect(sheets.map((s) => s.name)).toEqual([
      'Category summary',
      'Child categories',
    ]);
  });

  it('returns empty array for empty path', () => {
    expect(buildCategoryExportSheets(FIXTURE, [])).toEqual([]);
  });
});

describe('filenames', () => {
  it('formats home and category filenames with date', () => {
    expect(homeExportFilename(NOW)).toBe(
      'fitting-room-insights-2026-07-27.csv',
    );
    const path = resolveCatalogPath(['hoodies', 'zip-hoodies'])!;
    expect(categoryExportFilename(path, NOW)).toBe(
      'fitting-room-insights-hoodies-zip-hoodies-2026-07-27.csv',
    );
  });
});

describe('CSV download', () => {
  it('preserves Unicode, quoted labels, newlines and fractional prices', async () => {
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      downloadInsightsWorkbook([
        { name: 'Variations', rows: [['Blue, "fitted" · M', 29.95], ['One\nTwo']] },
      ], 'example.csv');
      const blob = createUrl.mock.calls[0][0] as Blob;
      const text = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(blob);
      });
      expect(text).toBe('# Variations\r\n"Blue, ""fitted"" · M",29.95\r\n"One\nTwo"');
      expect(click).toHaveBeenCalledTimes(1);
      expect(revokeUrl).toHaveBeenCalledWith('blob:test');
    } finally {
      vi.restoreAllMocks();
    }
  });
});
