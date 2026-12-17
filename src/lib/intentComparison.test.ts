import { describe, expect, it } from 'vitest';
import { makeInsightFact } from '../test/fixtures';
import type { AttributeKey } from '../types/survey';
import { compareIntent, comparisonProductGroups, sharePercent } from './intentComparison';
import { primaryRejectionReason, primaryStrength, productReport } from './storeInsights';

function fact(
  intent: 'YES' | 'NO',
  response_count: number,
  ratings: Partial<Record<AttributeKey, number>> = {},
  selected_item = 'nike-windrunner-black-m',
) {
  return makeInsightFact({
    created_at: '2026-07-25T00:00:00.000Z',
    selected_item,
    intent,
    response_count,
    fabric: 3,
    fit: 2,
    colour: 3,
    price: 3,
    ...ratings,
  });
}

describe('compareIntent', () => {
  it('picks the largest differences even when other attributes are more commonly flagged', () => {
    const rows = [
      fact('YES', 2, { price: 2, fit: 1, fabric: 4, colour: 5 }),
      fact('YES', 6, { fit: 5, fabric: 5, colour: 4 }),
      fact('YES', 9, { fit: 4, fabric: 5, colour: 5 }),
      fact('YES', 2, { colour: 4 }),
      fact('YES', 1),
      fact('NO', 8, { fit: 1, fabric: 4, colour: 4, price: 1 }),
      fact('NO', 3, { fit: 5, colour: 4, price: 2 }),
      fact('NO', 1, { fit: 5, colour: 4 }),
      fact('NO', 6, { colour: 4 }),
      fact('NO', 2),
    ];
    const result = compareIntent(rows);
    expect(result).toMatchObject({ yes: 20, no: 20, eligible: true });
    expect(result.strengths).toMatchObject([
      { attribute: 'fabric', yes: { positive: 17 }, no: { positive: 8 }, strengthGap: 45 },
    ]);
    expect(result.issues).toMatchObject([
      { attribute: 'price', yes: { negative: 2 }, no: { negative: 11 }, issueGap: 45 },
    ]);
    expect(primaryStrength(rows)).toEqual({ attribute: 'colour', share: 95 });
    expect(primaryRejectionReason(rows)).toEqual({ attribute: 'fit', share: 100 });
  });

  it('recovers exact fit counts within mixed aggregate rows, including both extremes', () => {
    // One aggregate containing three perfect fits, five slight mismatches and seven extremes.
    const mixed = { ...fact('NO', 15), sum_fit: 37, happy_fit: 3, unhappy_fit: 12 };
    const rows = [1, 2, 3, 4, 5].map((fit) => fact('YES', 1, { fit }));
    const result = compareIntent([...rows, mixed]);
    expect(result.attributes.find((a) => a.attribute === 'fit')).toEqual({
      attribute: 'fit',
      yes: { positive: 1, neutral: 2, negative: 2 },
      no: { positive: 3, neutral: 5, negative: 7 },
      strengthGap: 0,
      issueGap: 100 / 15,
    });
    expect(result.issues).toEqual([]);
    expect(primaryRejectionReason([mixed])).toEqual({ attribute: 'fit', share: 80 });
  });

  it('compares exact shares across unequal groups and returns all ties', () => {
    const result = compareIntent([
      fact('YES', 5, { fabric: 4, colour: 5 }),
      fact('YES', 3, { fabric: 5, price: 1 }),
      fact('YES', 1),
      fact('NO', 1, { fabric: 4, colour: 4, fit: 1, price: 2 }),
      fact('NO', 1, { fabric: 4, fit: 5, price: 1 }),
      fact('NO', 1, { fabric: 5, price: 1 }),
      fact('NO', 1, { price: 2 }),
      fact('NO', 2),
    ]);
    expect(result.strengths.map((a) => a.attribute)).toEqual(['fabric', 'colour']);
    expect(result.issues.map((a) => a.attribute)).toEqual(['fit', 'price']);
    expect(result.strengths[0].strengthGap).toBeCloseTo(38.888889);
    expect(result.issues[0].issueGap).toBeCloseTo(33.333333);
  });

  it('includes a ten-point gap but suppresses one that only rounds to ten', () => {
    const result = compareIntent([
      fact('YES', 1, { fabric: 4 }),
      fact('YES', 9),
      fact('NO', 249, { price: 2 }),
      fact('NO', 2251),
    ]);
    expect(result.strengths).toMatchObject([{ attribute: 'fabric', strengthGap: 10 }]);
    expect(result.attributes.find((a) => a.attribute === 'price')?.issueGap).toBe(9.96);
    expect(result.issues).toEqual([]);
  });

  it('never promotes a reversed difference or a zero gap', () => {
    const result = compareIntent([fact('YES', 5, { price: 2 }), fact('NO', 5, { fabric: 5 })]);
    expect(result).toMatchObject({ eligible: true, strengths: [], issues: [] });
    expect(result.attributes.find((a) => a.attribute === 'fabric')?.strengthGap).toBe(-100);
    expect(result.attributes.find((a) => a.attribute === 'price')?.issueGap).toBe(-100);
  });

  it.each([
    [4, 15],
    [20, 4],
  ])('keeps ratings but withholds leaders with %i Yes and %i No', (yes, no) => {
    const result = compareIntent([fact('YES', yes, { fit: 3 }), fact('NO', no, { fit: 1 })]);
    expect(result).toMatchObject({ yes, no, eligible: false, strengths: [], issues: [] });
    expect(result.attributes.find((a) => a.attribute === 'fit')).toMatchObject({
      yes: { positive: yes },
      no: { negative: no },
    });
  });

  it('distinguishes missing groups from a real zero rate', () => {
    for (const rows of [[], [fact('YES', 8)], [fact('NO', 8)]]) {
      const result = compareIntent(rows);
      expect(result).toMatchObject({ eligible: false, strengths: [], issues: [] });
      expect(result.attributes).toHaveLength(4);
      for (const item of result.attributes) {
        expect(item.strengthGap).toBeNull();
        expect(item.issueGap).toBeNull();
      }
    }
    expect(sharePercent(0, 0)).toBeNull();
    expect(sharePercent(0, 8)).toBe(0);
  });
});

describe('comparisonProductGroups', () => {
  it('merges colours and sizes, keeping retired items in store totals only', () => {
    const rows = [
      fact('YES', 5, { fabric: 4 }, 'flannel-check-shirt-rust-check-s'),
      fact('NO', 5, { price: 2 }, 'flannel-check-shirt-navy-check-l'),
      fact('NO', 3),
      fact('YES', 9, {}, 'retired-item'),
    ];
    const report = productReport(rows);
    const { ranked, limited } = comparisonProductGroups(rows, report);
    expect(ranked).toMatchObject([
      {
        node: { id: 'flannel-check-shirt' },
        comparison: { yes: 5, no: 5, eligible: true },
      },
    ]);
    expect(limited).toMatchObject([
      {
        node: { id: 'nike-windrunner' },
        comparison: { yes: 0, no: 3, eligible: false },
      },
    ]);
    expect(compareIntent(rows)).toMatchObject({ yes: 14, no: 8 });
  });

  it('requires both intent groups and orders by intent before rounding, then sample size', () => {
    const groups = comparisonProductGroups([
      fact('YES', 1000),
      fact('NO', 1001),
      fact('YES', 5, {}, 'essential-zip-hoodie-black-m'),
      fact('NO', 5, {}, 'essential-zip-hoodie-black-m'),
      fact('YES', 6, {}, 'chevrolet-graphic-jersey-maroon-m'),
      fact('NO', 6, {}, 'chevrolet-graphic-jersey-maroon-m'),
      fact('YES', 30, {}, 'waterloo-zip-hoodie-heather-grey-m'),
      fact('NO', 4, {}, 'waterloo-zip-hoodie-heather-grey-m'),
      fact('YES', 4, {}, 'cos-ribbed-tank-grey-marl-m'),
      fact('NO', 40, {}, 'cos-ribbed-tank-grey-marl-m'),
      fact('NO', 1, {}, 'uniqlo-c-sweat-shorts-light-grey-32'),
    ]);
    expect(groups.ranked.map((p) => p.conversionRate)).toEqual([50, 50, 50]);
    expect(groups.ranked.map((p) => p.tryOns)).toEqual([12, 10, 2001]);
    expect(groups.limited.map((p) => p.tryOns)).toEqual([44, 34, 1]);
  });
});
