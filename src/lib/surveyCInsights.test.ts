import { describe, expect, it } from 'vitest';
import { makeInsightFact } from '../test/fixtures';
import { summarizeItemSubset } from './surveyCInsights';

describe('summarizeItemSubset', () => {
  const rows = [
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
      selected_item: 'essential-zip-hoodie-black-m',
      created_at: '2026-07-25T00:00:00.000Z',
      intent: 'YES',
      fabric: 4,
      fit: 5,
      colour: 4,
      price: 3,
      response_count: 2,
    }),
    makeInsightFact({
      selected_item: 'nike-windrunner-black-m',
      created_at: '2026-07-25T00:00:00.000Z',
      intent: 'YES',
      fabric: 5,
      fit: 5,
      colour: 4,
      price: 4,
    }),
  ];

  it('aggregates means, purchase rate, and weakest attribute', () => {
    const stats = summarizeItemSubset(rows, [
      'essential-zip-hoodie-black-m',
    ]);
    expect(stats.responses).toBe(3);
    expect(stats.purchaseCount).toBe(2);
    expect(stats.purchaseRate).toBe(66.7);
    expect(stats.attributes.fit.mean).toBe(1);
    expect(stats.attributes.fit.unhappyRate).toBe(100);
    expect(stats.weakestAttribute).toBe('fit');
  });

  it.each([
    [1, 1, 100], [2, 3, 100], [3, 5, 0], [4, 3, 100], [5, 1, 100],
  ])('scores fit %i as health %i with %i%% issues', (fit, mean, unhappyRate) => {
    const item = rows[0].selected_item;
    const row = makeInsightFact({
      selected_item: item, created_at: rows[0].created_at, intent: 'NO',
      fabric: 3, colour: 3, price: 3, fit, response_count: 3,
    });
    const stats = summarizeItemSubset([row], [item]);
    expect(stats.attributes.fit).toEqual({ mean, unhappyRate });
    expect(stats.overallMean).toBe((9 + mean) / 4);
  });

  it('returns zeros for an empty subset', () => {
    const stats = summarizeItemSubset(rows, ['missing-item']);
    expect(stats.responses).toBe(0);
    expect(stats.purchaseRate).toBe(0);
    expect(stats.weakestAttribute).toBeNull();
    expect(stats.attributes.fabric).toEqual({ mean: 0, unhappyRate: 0 });
  });
});
