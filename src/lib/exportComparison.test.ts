import { describe, expect, it } from 'vitest';
import { makeInsightFact as fact } from '../test/fixtures';
import { resolveCatalogPath } from './catalogTaxonomy';
import { buildComparisonSheets } from './exportComparison';
import { buildCategoryExportSheets } from './exportInsights';

const NOW = new Date('2026-07-25T14:00:00Z');
const JACKET = {
  selected_item: 'nike-windrunner-black-m',
  created_at: '2026-07-24T00:00:00Z',
  fabric: 3,
  fit: 2,
  colour: 3,
  price: 3,
  unit_price: 45.5,
};
const PATH = resolveCatalogPath(['jackets', 'windbreakers', 'nike-windrunner'])!;
const FIXTURE = [
  fact({ ...JACKET, intent: 'YES', response_count: 6, fabric: 4 }),
  fact({ ...JACKET, intent: 'NO', response_count: 2, fabric: 4, fit: 4, price: 1 }),
  fact({ ...JACKET, intent: 'NO', response_count: 1, fit: 5, price: 2 }),
  fact({ ...JACKET, intent: 'NO', response_count: 2 }),
  fact({
    ...JACKET,
    intent: 'YES',
    response_count: 10,
    selected_item: 'essential-zip-hoodie-black-s',
  }),
  fact({ ...JACKET, intent: 'YES', response_count: 5, created_at: '2026-06-11T00:00:00Z' }),
];

describe('buildComparisonSheets', () => {
  it('exports ranked and limited products, category totals and volume for one period', () => {
    const sheets = buildComparisonSheets(FIXTURE, [], '7d', NOW);
    const [summary, ratings, volume] = sheets;
    expect(sheets.map((s) => s.name)).toEqual([
      'Intent comparison',
      'Attribute ratings',
      'Try-on volume',
    ]);
    for (const sheet of sheets) {
      expect(sheet.rows[0]).toEqual(['Period', '7 days', 'Through (UTC)', '2026-07-25']);
    }
    const names = summary.rows.filter((row) => row[1] === 'Product').map(([name]) => name);
    expect(names).toEqual(['Nike Windrunner Windbreaker', 'Essential Full-Zip Hoodie']);
    expect(summary.rows).toContainEqual([
      'Nike Windrunner Windbreaker',
      'Product',
      11,
      6,
      5,
      '54.5%',
      'Fabric',
      60,
      'Price',
      60,
      273,
      227.5,
    ]);
    expect(summary.rows).toContainEqual([
      'Essential Full-Zip Hoodie',
      'Product',
      10,
      10,
      0,
      '100%',
      'Limited feedback',
      '',
      'Limited feedback',
      '',
      455,
      0,
    ]);
    expect(summary.rows.find(([name]) => name === 'Jackets')?.slice(2, 6)).toEqual([
      11,
      6,
      5,
      '54.5%',
    ]);
    expect(ratings.rows).toContainEqual([
      'Essential Full-Zip Hoodie',
      'Fit',
      '0%',
      '',
      '',
      '',
      '0%',
      '',
      10,
      0,
      10,
      0,
      0,
      0,
      0,
      0,
    ]);
    expect(volume.rows).toContainEqual(['2026-07-24', 21, 16, 5, '76.2%']);
  });

  it('scopes to the selected item and its sizes, without changing the original fit export', () => {
    const sheets = buildComparisonSheets(FIXTURE, PATH, '7d', NOW);
    const [summary, ratings] = sheets;
    expect(sheets).toHaveLength(2);
    expect(summary.rows).toContainEqual([
      'Selection',
      'Jackets / Windbreakers / Nike Windrunner Windbreaker',
    ]);
    expect(JSON.stringify(sheets)).not.toContain('Hoodie');
    expect(summary.rows.find(([name]) => name === 'Black · M')?.slice(2, 6)).toEqual([
      11,
      6,
      5,
      '54.5%',
    ]);
    expect(summary.rows.find(([name]) => name === 'Black · S')?.[6]).toBe('No feedback');
    expect(ratings.rows).toContainEqual([
      'Nike Windrunner Windbreaker',
      'Fit',
      '0%',
      '0%',
      0,
      '20%',
      '0%',
      20,
      6,
      0,
      6,
      0,
      5,
      0,
      4,
      1,
    ]);
    const original = buildCategoryExportSheets(FIXTURE, PATH, '7d', NOW);
    expect(original[1].rows.find(([attribute]) => attribute === 'Fit')?.[2]).toBe('100%');
  });

  it('preserves tied leaders and keeps a missing signal distinct from insufficient feedback', () => {
    const tied = [
      fact({ ...JACKET, intent: 'YES', response_count: 5, fabric: 4, colour: 4 }),
      fact({ ...JACKET, intent: 'NO', response_count: 5 }),
    ];
    const [summary] = buildComparisonSheets(tied, [], 'all', NOW);
    expect(summary.rows.find(([name]) => name === 'Store')?.slice(6, 10)).toEqual([
      'Fabric & Colour',
      100,
      'No clear issue',
      '',
    ]);
    const [limited, ratings] = buildComparisonSheets(
      [...tied.slice(0, 1), fact({ ...JACKET, intent: 'NO', response_count: 4 })],
      [],
      'all',
      NOW,
    );
    expect(limited.rows.find(([name]) => name === 'Store')?.slice(6, 10)).toEqual([
      'Limited feedback',
      '',
      'Limited feedback',
      '',
    ]);
    expect(ratings.rows.find(([name]) => name === 'Store')?.slice(1, 5)).toEqual([
      'Fabric',
      '100%',
      '0%',
      '',
    ]);
  });

  it('rounds signed gaps symmetrically and preserves the direction of each comparison', () => {
    const [, ratings] = buildComparisonSheets(
      [
        fact({ ...JACKET, intent: 'YES', response_count: 16 }),
        fact({ ...JACKET, intent: 'NO', response_count: 15 }),
        fact({ ...JACKET, intent: 'NO', response_count: 1, fabric: 5, price: 2 }),
      ],
      [],
      'all',
      NOW,
    );
    expect(
      ratings.rows.find(([name, attribute]) => name === 'Store' && attribute === 'Fabric')?.[4],
    ).toBe(-6.3);
    expect(
      ratings.rows.find(([name, attribute]) => name === 'Store' && attribute === 'Price')?.[7],
    ).toBe(6.3);
  });
});
