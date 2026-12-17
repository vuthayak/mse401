import { describe, expect, it } from 'vitest';
import { makeInsightFact } from '../test/fixtures';
import type { SurveyCInsightRow } from './fetchSurveyCInsights';
import {
  driverLabel,
  formatCurrency,
  primaryRejectionReason,
  primaryStrength,
  rankedRejections,
  revenueFor,
  rowsInPeriod,
  skuPerformanceSplit,
  storeExecutiveMetrics,
  suggestedAction,
  volumeOverTime,
} from './storeInsights';

const NOW = new Date('2026-07-27T12:00:00.000Z');

const FIXTURE = [
  makeInsightFact({
    selected_item: 'nike-windrunner-black-m',
    created_at: '2026-07-25T00:00:00.000Z',
    intent: 'YES',
    fabric: 5,
    fit: 5,
    colour: 4,
    price: 4,
  }),
  makeInsightFact({
    selected_item: 'essential-zip-hoodie-black-m',
    created_at: '2026-07-24T00:00:00.000Z',
    intent: 'NO',
    fabric: 2,
    fit: 1,
    colour: 3,
    price: 2,
  }),
  makeInsightFact({
    selected_item: 'waterloo-zip-hoodie-heather-grey-m',
    created_at: '2026-07-10T00:00:00.000Z',
    intent: 'YES',
    fabric: 4,
    fit: 4,
    colour: 5,
    price: 3,
  }),
  makeInsightFact({
    selected_item: 'chevrolet-graphic-jersey-maroon-m',
    created_at: '2026-05-15T00:00:00.000Z',
    intent: 'NO',
    fabric: 2,
    fit: 2,
    colour: 2,
    price: 1,
  }),
  makeInsightFact({
    selected_item: 'adidas-santiago-track-colourblock-navy-m',
    created_at: '2025-12-01T00:00:00.000Z',
    intent: 'YES',
    fabric: 5,
    fit: 4,
    colour: 4,
    price: 5,
  }),
];

describe('rowsInPeriod', () => {
  it('returns all rows for all-time', () => {
    expect(rowsInPeriod(FIXTURE, 'all', NOW)).toHaveLength(5);
  });

  it('filters to the last 7 days', () => {
    const rows = rowsInPeriod(FIXTURE, '7d', NOW);
    expect(rows.map((r) => r.selected_item)).toEqual([
      'nike-windrunner-black-m',
      'essential-zip-hoodie-black-m',
    ]);
  });

  it('excludes future and malformed dates from both rolling and all-time reports', () => {
    const rows = [FIXTURE[0], { ...FIXTURE[0], created_at: '2099-01-01' },
      { ...FIXTURE[0], created_at: 'invalid' }];
    for (const period of ['7d', 'all'] as const) {
      expect(rowsInPeriod(rows, period, NOW)).toEqual([FIXTURE[0]]);
      expect(volumeOverTime(rows, period, NOW).buckets.reduce((n, b) => n + b.tryOns, 0)).toBe(1);
    }
  });

  it('filters to the last 30 days', () => {
    const rows = rowsInPeriod(FIXTURE, '1m', NOW);
    expect(rows).toHaveLength(3);
  });

  it('filters to the last 90 days', () => {
    const rows = rowsInPeriod(FIXTURE, '3m', NOW);
    expect(rows).toHaveLength(4);
  });
});

describe('formatCurrency', () => {
  it('formats CAD without cents', () => {
    expect(formatCurrency(120)).toBe('$120');
    expect(formatCurrency(29.9)).toBe('$29.90');
  });
});

describe('primaryRejectionReason', () => {
  it('returns null when there are no walk-aways', () => {
    expect(primaryRejectionReason([])).toBeNull();
  });

  it('picks the attribute with the highest unhappy share', () => {
    const walkAways = FIXTURE.filter((r) => r.intent === 'NO');
    const driver = primaryRejectionReason(walkAways);
    // Fit and price tie on frequency. Price has the lower mean (1.5 vs 2).
    expect(driver?.attribute).toBe('price');
    expect(driver?.share).toBe(100);
  });
});

describe('directional fit drivers', () => {
  const neutral = {
    selected_item: FIXTURE[0].selected_item,
    created_at: NOW.toISOString(), fabric: 3, colour: 3, price: 3,
  };

  it('treats both directions as issues, even when their raw scores average to three', () => {
    const rows = [1, 2, 3, 4, 5].map((fit) =>
      makeInsightFact({ ...neutral, intent: 'NO', fit }));
    expect(rankedRejections(rows)).toEqual([{ attribute: 'fit', share: 80 }]);
    expect(primaryRejectionReason([rows[2]])).toBeNull();
    expect(primaryStrength(rows)).toBeNull();
  });

  it('only treats just-right fit as a strength and ignores opposite-intent feedback', () => {
    const exact = makeInsightFact({ ...neutral, fit: 3, intent: 'YES', response_count: 2 });
    const tight = makeInsightFact({ ...neutral, fit: 5, intent: 'YES' });
    expect(primaryStrength([tight])).toBeNull();
    expect(primaryStrength([exact, tight, FIXTURE[1]])).toEqual({ attribute: 'fit', share: 66.7 });
    expect(primaryRejectionReason([tight])).toBeNull();
  });
});

describe('primaryStrength', () => {
  it('returns null when there are no purchases', () => {
    expect(primaryStrength([])).toBeNull();
  });

  it('picks the attribute with the highest happy share', () => {
    const purchases = FIXTURE.filter((r) => r.intent === 'YES');
    const driver = primaryStrength(purchases);
    expect(driver).not.toBeNull();
    expect(['fabric', 'fit', 'colour', 'price']).toContain(driver!.attribute);
  });
});

describe('storeExecutiveMetrics', () => {
  it('aggregates try-ons, conversion, and primary rejection', () => {
    const metrics = storeExecutiveMetrics(FIXTURE);
    expect(metrics.tryOns).toBe(5);
    expect(metrics.conversions).toBe(3);
    expect(metrics.conversionRate).toBe(60);
    expect(metrics.primaryRejection?.attribute).toBe('price');
  });

  it('handles empty rows', () => {
    const metrics = storeExecutiveMetrics([]);
    expect(metrics.tryOns).toBe(0);
    expect(metrics.conversionRate).toBe(0);
    expect(metrics.primaryRejection).toBeNull();
  });
});

describe('list price estimates', () => {
  it('keeps feedback without a catalog match and excludes it from list value', () => {
    const metrics = storeExecutiveMetrics([{ ...FIXTURE[0], unit_price: null }]);
    expect(metrics.tryOns).toBe(1);
    expect(metrics.conversions).toBe(1);
    expect(metrics.realizedRevenue).toBe(0);
  });

  it('totals fractional CAD prices in cents and separates Yes and No', () => {
    const row = { ...FIXTURE[0], unit_price: 24.95 };
    expect(revenueFor([{ ...row, response_count: 3 }, { ...row, intent: 'NO' }]))
      .toEqual({ realized: 74.85, unrealized: 24.95 });
    expect(formatCurrency(24.95)).toBe('$24.95');
  });
});

describe('skuPerformanceSplit', () => {
  it.each(['top', 'worst'] as const)(
    'ranks %s by sample size threshold, then intent, then response count',
    (kind) => {
      const favourable = kind === 'top' ? 'YES' : 'NO';
      const opposite = kind === 'top' ? 'NO' : 'YES';
      const rows: SurveyCInsightRow[] = [
        { ...FIXTURE[0], intent: favourable, response_count: 4 },
        { ...FIXTURE[0], intent: opposite, response_count: 1 },
        { ...FIXTURE[1], intent: favourable, response_count: 8 },
        { ...FIXTURE[1], intent: opposite, response_count: 2 },
        { ...FIXTURE[2], intent: favourable, response_count: 3 },
        { ...FIXTURE[2], intent: opposite, response_count: 2 },
        { ...FIXTURE[3], intent: favourable, response_count: 4 },
        { ...FIXTURE[4], intent: opposite, response_count: 24 },
      ];
      const ranked = skuPerformanceSplit(rows)[kind];
      expect(ranked.map(({ node }) => node.id)).toEqual([
        'essential-zip-hoodie',
        'nike-windrunner',
        'waterloo-zip-hoodie',
        'chevrolet-graphic-jersey',
      ]);
      expect(skuPerformanceSplit(rows, 2)[kind]).toEqual(ranked.slice(0, 2));
    },
  );

  it('shows every rated style in the issue group for an all-No period', () => {
    const rows = FIXTURE.map((row) => ({ ...row, intent: 'NO' as const }));
    const split = skuPerformanceSplit(rows);
    expect(split.top).toEqual([]);
    expect(split.worst).toHaveLength(rows.length);
    expect(split.storeConversionRate).toBe(0);
  });

  it('includes every style at a positive store average in the top group', () => {
    const rows = FIXTURE.map((row) => ({ ...row, intent: 'YES' as const }));
    const split = skuPerformanceSplit(rows);
    expect(split.top).toHaveLength(rows.length);
    expect(split.worst).toEqual([]);
    expect(split.storeConversionRate).toBe(100);
  });

  it('compares rates before rounding and never lists a zero-intent SKU as top', () => {
    const nike = FIXTURE[0].selected_item;
    const rows = [
      { ...FIXTURE[0], response_count: 1000 },
      { ...FIXTURE[1], selected_item: nike, response_count: 1001 },
      { ...FIXTURE[2], response_count: 1001 },
      { ...FIXTURE[1], selected_item: FIXTURE[2].selected_item, response_count: 1000 },
    ];
    const split = skuPerformanceSplit(rows);
    expect(split.storeConversionRate).toBe(50);
    expect(split.worst.map((sku) => sku.node.id)).toEqual(['nike-windrunner']);
    expect(skuPerformanceSplit([FIXTURE[1]]).top).toEqual([]);
  });

  it('splits SKUs around the store conversion average', () => {
    const split = skuPerformanceSplit(FIXTURE, 3);
    expect(split.storeConversionRate).toBe(60);
    expect(split.top.length + split.worst.length).toBeGreaterThan(0);
    for (const perf of split.top) {
      expect(perf.conversionRate).toBeGreaterThanOrEqual(split.storeConversionRate);
      expect(perf.tryOns).toBeGreaterThan(0);
    }
    for (const perf of split.worst) {
      expect(perf.conversionRate).toBeLessThan(split.storeConversionRate);
    }
  });
});

describe('suggestedAction', () => {
  it('asks to keep collecting when sample is low', () => {
    expect(
      suggestedAction({ attribute: 'fit', share: 80 }, 'worst', 2),
    ).toBe('Collect more responses before making changes.');
  });

  it('maps a rejection driver to a merchandising action', () => {
    expect(
      suggestedAction({ attribute: 'fabric', share: 70 }, 'worst', 10),
    ).toMatch(/fabric/i);
  });
});

describe('driverLabel', () => {
  it('returns an em dash for null drivers', () => {
    expect(driverLabel(null)).toBe('—');
  });

  it('returns the attribute display name', () => {
    expect(driverLabel({ attribute: 'colour', share: 50 })).toBe('Colour');
  });
});

describe('volumeOverTime', () => {
  it('buckets try-ons within the selected period', () => {
    const series = volumeOverTime(FIXTURE, '7d', NOW);
    expect(series.buckets.length).toBeGreaterThan(0);
    const total = series.buckets.reduce((sum, b) => sum + b.tryOns, 0);
    expect(total).toBe(2);
  });
});
