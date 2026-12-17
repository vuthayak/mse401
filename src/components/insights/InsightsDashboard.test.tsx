import { Route, Routes } from 'react-router-dom';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportSheet } from '../../lib/exportInsights';
import { makeInsightFact } from '../../test/fixtures';
import { renderWithProviders } from '../../test/renderWithProviders';
import InsightsRoutes from './InsightsRoutes';

const fetchSurveyCInsights = vi.fn();
const downloadInsightsWorkbook = vi.fn<(sheets: ExportSheet[], filename: string) => void>();

vi.mock('../../lib/fetchSurveyCInsights', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/fetchSurveyCInsights')>();
  return {
    ...actual,
    fetchSurveyCInsights: (...args: unknown[]) => fetchSurveyCInsights(...args),
  };
});

vi.mock('../../lib/exportInsights', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/exportInsights')>();
  return {
    ...actual,
    downloadInsightsWorkbook: (...args: [ExportSheet[], string]) =>
      downloadInsightsWorkbook(...args),
  };
});

const NOW_ISO = '2026-07-25T00:00:00.000Z';

const NIKE_RATING = {
  selected_item: 'nike-windrunner-black-m',
  created_at: NOW_ISO,
  intent: 'YES',
  fabric: 5,
  fit: 5,
  colour: 4,
  price: 4,
  response_count: 5,
} as const;
const NIKE = makeInsightFact(NIKE_RATING);
const ESSENTIAL = makeInsightFact({
  selected_item: 'essential-zip-hoodie-black-m',
  created_at: NOW_ISO,
  intent: 'NO',
  fabric: 2,
  fit: 1,
  colour: 3,
  price: 2,
  response_count: 6,
});
const WATERLOO = makeInsightFact({
  selected_item: 'waterloo-zip-hoodie-heather-grey-m',
  created_at: '2026-06-01T00:00:00.000Z',
  intent: 'YES',
  fabric: 4,
  fit: 4,
  colour: 5,
  price: 3,
  response_count: 3,
});
const FIXTURE = [WATERLOO, NIKE, ESSENTIAL];
const ESSENTIAL_PATH = '/insights/c/hoodies/zip-hoodies/essential-zip-hoodie';

function renderInsights(route = '/insights') {
  return renderWithProviders(
    <Routes>
      <Route path="/insights/*" element={<InsightsRoutes />} />
    </Routes>,
    { route },
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW_ISO));
  vi.clearAllMocks();
  fetchSurveyCInsights.mockResolvedValue({ status: 'ok', rows: FIXTURE });
});

afterEach(() => {
  vi.useRealTimers();
});

function periodOption(name: string) {
  return within(screen.getByRole('radiogroup', { name: 'Reporting period' })).getByRole('radio', {
    name,
  });
}

function exportButton() {
  return screen.getByRole('button', { name: 'Export CSV' });
}

describe('Insights layout load states', () => {
  it('disables exports until a successful refresh brings back feedback', async () => {
    const user = userEvent.setup();
    let resolveLoad: (value: unknown) => void = () => undefined;
    fetchSurveyCInsights
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveLoad = resolve;
          }),
      )
      .mockResolvedValueOnce({ status: 'error', message: 'rpc failed' })
      .mockResolvedValueOnce({ status: 'ok', rows: [] });

    renderInsights();
    expect(screen.getByRole('status')).toHaveTextContent('Loading fitting-room feedback');
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    expect(refresh).toBeDisabled();
    expect(exportButton()).toBeDisabled();

    resolveLoad({ status: 'skipped', reason: 'not_configured' });
    expect(await screen.findByRole('alert')).toHaveTextContent('no store connection configured');
    await user.click(refresh);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load insights');
    expect(exportButton()).toBeDisabled();
    await user.click(refresh);
    expect(screen.getByRole('status')).toHaveTextContent('No feedback yet');
    expect(exportButton()).toBeDisabled();

    await user.click(refresh);
    expect(screen.getByRole('heading', { name: 'Store overview' })).toBeVisible();
    expect(screen.getByText('8 of 14 intended to buy')).toBeVisible();
    expect(exportButton()).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the previous report on a failed refresh, then replaces it on recovery', async () => {
    const user = userEvent.setup();
    renderInsights('/insights?period=1m');
    await screen.findByText('5 of 11 intended to buy');
    fetchSurveyCInsights
      .mockResolvedValueOnce({ status: 'error', message: 'rpc failed' })
      .mockResolvedValueOnce({ status: 'ok', rows: [NIKE] });

    const refresh = screen.getByRole('button', { name: 'Refresh' });
    await user.click(refresh);
    expect(screen.getByRole('alert')).toHaveTextContent('Showing the last successful report');
    expect(screen.getByText('5 of 11 intended to buy')).toBeVisible();
    await user.click(refresh);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('5 of 5 intended to buy')).toBeVisible();
    expect(periodOption('30 days')).toBeChecked();
  });

  it('offers all time when a shorter period is empty', async () => {
    const user = userEvent.setup();
    fetchSurveyCInsights.mockResolvedValueOnce({ status: 'ok', rows: [WATERLOO] });
    renderInsights('/insights?period=7d');
    await screen.findByText('No feedback in this period.');
    expect(exportButton()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Show all time' }));
    expect(periodOption('All time')).toBeChecked();
    expect(screen.getByText('3 of 3 intended to buy')).toBeVisible();
    expect(exportButton()).toBeEnabled();
  });

  it('recovers from an invalid catalog link without dropping the period', async () => {
    const user = userEvent.setup();
    renderInsights('/insights/c/unknown?period=1m');
    expect(screen.getByRole('heading', { name: 'Product not found' })).toBeVisible();
    expect(exportButton()).toBeDisabled();
    await user.click(screen.getByRole('link', { name: 'Back to overview' }));
    await screen.findByText('5 of 11 intended to buy');
    expect(periodOption('30 days')).toBeChecked();
  });
});

describe('FR-05a / FR-05b - try-ons, purchase intent and drivers by style', () => {
  it('shows rated products with their response counts, intent and top drivers', async () => {
    renderInsights();
    const top = within(await screen.findByRole('table', { name: 'At or above average' }));
    const below = within(screen.getByRole('table', { name: 'Below average' }));
    expect(top.getByRole('columnheader', { name: 'Top strength' })).toBeVisible();
    expect(below.getByRole('columnheader', { name: 'Top issue' })).toBeVisible();
    const nike = top.getByRole('row', { name: /Nike Windrunner/ });
    expect(nike).toHaveTextContent('5 try-ons');
    expect(within(nike).getByRole('cell', { name: '100%' })).toBeVisible();
    expect(nike).toHaveTextContent('Fabric');
    const hoodie = below.getByRole('row', { name: /Essential Full-Zip Hoodie/ });
    expect(hoodie).toHaveTextContent('6 try-ons');
    expect(within(hoodie).getByRole('cell', { name: '0%' })).toBeVisible();
    expect(hoodie).toHaveTextContent('Fit');
  });

  it('keeps limited feedback separate from ranked products', async () => {
    const user = userEvent.setup();
    renderInsights();
    const limited = await screen.findByRole('table', { name: 'Limited feedback' });
    const waterloo = screen.getByRole('link', { name: /Waterloo Zip Hoodie/ });
    expect(limited).toContainElement(waterloo);
    expect(waterloo).toHaveTextContent('3 try-ons');
    await user.click(exportButton());
    const [sheets] = downloadInsightsWorkbook.mock.calls[0];
    const groups = sheets.slice(3);
    expect(groups.map((sheet) => sheet.name)).toEqual([
      'At or above average',
      'Below average',
      'Limited feedback',
    ]);
    expect(groups.map((sheet) => sheet.rows.slice(5).map((row) => row[0]))).toEqual([
      ['Nike Windrunner Windbreaker'],
      ['Essential Full-Zip Hoodie'],
      ['University of Waterloo Zip Hoodie'],
    ]);
  });

  it('lets users expand a ranking and includes hidden products in the export', async () => {
    const user = userEvent.setup();
    const rows = [
      'nike-windrunner-black-m',
      'essential-zip-hoodie-black-m',
      'waterloo-zip-hoodie-heather-grey-m',
      'chevrolet-graphic-jersey-maroon-m',
    ].map((selected_item) => makeInsightFact({ ...NIKE_RATING, selected_item }));
    fetchSurveyCInsights.mockResolvedValueOnce({ status: 'ok', rows });
    renderInsights();
    const top = within(await screen.findByRole('table', { name: 'At or above average' }));
    expect(top.getAllByRole('link')).toHaveLength(3);
    await user.click(exportButton());
    const [sheets] = downloadInsightsWorkbook.mock.calls[0];
    const ranked = sheets.find((sheet) => sheet.name === 'At or above average')!;
    expect(ranked.rows).toContainEqual(expect.arrayContaining(['Chevrolet Graphic Jersey Tee']));
    await user.click(screen.getByRole('button', { name: 'Show all 4 products' }));
    expect(top.getAllByRole('link')).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(top.getAllByRole('link')).toHaveLength(3);
  });

  it('shows issues without claiming that zero intent is below a zero average', async () => {
    const user = userEvent.setup();
    fetchSurveyCInsights.mockResolvedValueOnce({ status: 'ok', rows: [ESSENTIAL] });
    renderInsights();
    await screen.findByRole('heading', { name: 'No purchase intent' });
    expect(screen.getByRole('row', { name: /Essential Full-Zip Hoodie/ })).toHaveTextContent('Fit');
    expect(screen.queryByRole('heading', { name: 'Below average' })).toBeNull();
    await user.click(exportButton());
    const [sheets] = downloadInsightsWorkbook.mock.calls[0];
    expect(sheets.slice(3).map((sheet) => sheet.name)).toEqual(['No purchase intent']);
  });
});

describe('FR-05c - filter by date range and product category', () => {
  it('applies one period to store metrics, chart, categories and ranked styles', async () => {
    const user = userEvent.setup();
    renderInsights();
    await screen.findByText('8 of 14 intended to buy');
    expect(periodOption('All time')).toBeChecked();
    expect(screen.getByRole('link', { name: /Hoodies/ })).toHaveTextContent('9 try-ons');
    await user.click(periodOption('30 days'));
    expect(screen.getByText('5 of 11 intended to buy')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Jul 25, 11 try-ons · 5 yes · 6 no');
    expect(screen.getByRole('link', { name: /Hoodies/ })).toHaveTextContent('6 try-ons');
    expect(screen.queryByText(/Waterloo Zip Hoodie/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Limited feedback' })).toBeNull();

    await user.click(screen.getByRole('link', { name: /Essential Full-Zip Hoodie/ }));
    expect(screen.getByRole('heading', { name: 'Essential Full-Zip Hoodie' })).toHaveFocus();
    expect(periodOption('30 days')).toBeChecked();
    expect(fetchSurveyCInsights).toHaveBeenCalledTimes(1);
  });

  it('can change the date range in a category and return with that filter', async () => {
    const user = userEvent.setup();
    renderInsights('/insights?period=1m');
    await screen.findByText('5 of 11 intended to buy');
    await user.click(screen.getByRole('link', { name: /Hoodies/ }));
    expect(screen.getByRole('heading', { name: 'Hoodies' })).toHaveFocus();
    expect(periodOption('30 days')).toBeChecked();
    expect(screen.getByText('0 of 6 intended to buy')).toBeVisible();
    await user.click(periodOption('All time'));
    expect(screen.getByText('3 of 9 intended to buy')).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Catalog navigation' });
    await user.click(within(nav).getByRole('link', { name: 'Overview' }));
    expect(screen.getByText('8 of 14 intended to buy')).toBeVisible();
    expect(periodOption('All time')).toBeChecked();
  });

  it('keeps the period through sizes and breadcrumbs, including an unrated size', async () => {
    const user = userEvent.setup();
    renderInsights(ESSENTIAL_PATH + '?period=7d');
    const sizes = await screen.findByRole('table', { name: 'Colours and sizes' });
    await user.click(within(sizes).getByRole('link', { name: 'Black · S' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'No feedback for Black · S in this period.',
    );
    expect(screen.queryByRole('table', { name: 'Attribute ratings' })).toBeNull();
    const nav = screen.getByRole('navigation', { name: 'Catalog navigation' });
    await user.click(within(nav).getByRole('link', { name: 'Essential Full-Zip Hoodie' }));
    await user.click(screen.getByRole('link', { name: /Black · M/ }));
    expect(screen.getByRole('heading', { name: 'Black · M' })).toHaveFocus();
    expect(screen.getByText('0 of 6 intended to buy')).toBeVisible();
    expect(periodOption('7 days')).toBeChecked();
  });
});

describe('FR-02c - purchase intent by item and date range', () => {
  it('identifies intent estimates and avoids claiming actual sales', async () => {
    renderInsights('/insights?period=1m');
    await screen.findByText('5 of 11 intended to buy');
    expect(screen.getByText(/Sales are unverified/)).toBeInTheDocument();
    expect(screen.queryByText(/lost revenue|realized revenue/i)).toBeNull();
    expect(screen.getAllByRole('columnheader', { name: 'Purchase intent' })).toHaveLength(2);
  });

  it.todo('derives conversion from POS purchase matches rather than survey purchase intent');
});

describe('FR-08a - rank attributes by rejection frequency', () => {
  it('shows the live price only on variations represented in the aggregate data', async () => {
    fetchSurveyCInsights.mockResolvedValueOnce({
      status: 'ok',
      rows: [makeInsightFact({ ...NIKE_RATING, unit_price: 91.25, response_count: 4 })],
    });
    renderInsights('/insights/c/jackets/windbreakers/nike-windrunner');
    await screen.findByText('$91.25');
    expect(screen.getByText('$365 for “Yes”')).toBeInTheDocument();
    expect(screen.queryByText('$120')).toBeNull();
    expect(screen.getByText(/Limited feedback/)).toBeVisible();
    expect(screen.queryByText('What to check')).toBeNull();
  });

  it('distinguishes positive ratings, issues among No and issues overall', async () => {
    const user = userEvent.setup();
    renderInsights('/insights/c/hoodies');
    const ratings = within(await screen.findByRole('table', { name: 'Attribute ratings' }));
    expect(ratings.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Attribute',
      'Positive among Yes',
      'Issues among No',
      'Issues overall',
      'Score / 5',
    ]);
    const fabric = ratings.getByRole('row', { name: /Fabric/ });
    expect(
      within(fabric)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['100%', '100%', '66.7%', '2.7']);
    await user.click(exportButton());
    const [[summary, attributes]] = downloadInsightsWorkbook.mock.calls[0];
    expect(summary.rows).toContainEqual([
      'Top strength among “Yes”',
      'Colour',
      '100% positive among 3 “Yes”',
    ]);
    expect(attributes.name).toBe('Attribute ratings');
    expect(attributes.rows).toContainEqual(['Fabric', '100%', '100%', '66.7%', 2.7, 3, 6, 6]);
  });

  it('ranks tied issues by severity and keeps attributes with no issues', async () => {
    renderInsights(ESSENTIAL_PATH);
    const ratings = within(await screen.findByRole('table', { name: 'Attribute ratings' }));
    expect(ratings.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual([
      'Fit',
      'Fabric',
      'Price',
      'Colour',
    ]);
    expect(ratings.getByRole('row', { name: /Fit/ })).toHaveAccessibleName('Fit — 100% 100% 1.0');
    expect(ratings.getByRole('row', { name: /Colour/ })).toHaveAccessibleName('Colour — 0% 0% 3.0');
    expect(screen.getByText(/too loose or too tight/)).toBeVisible();
  });

  it('ranks SKU issues by frequency among No responses and exports the same order', async () => {
    const user = userEvent.setup();
    fetchSurveyCInsights.mockResolvedValueOnce({
      status: 'ok',
      rows: [
        ESSENTIAL,
        makeInsightFact({
          selected_item: ESSENTIAL.selected_item,
          created_at: NOW_ISO,
          intent: 'NO',
          fabric: 4,
          colour: 4,
          price: 1,
          fit: 3,
          response_count: 2,
        }),
      ],
    });
    renderInsights(ESSENTIAL_PATH);
    const ratings = within(await screen.findByRole('table', { name: 'Attribute ratings' }));
    const order = ratings.getAllByRole('rowheader').map((cell) => cell.textContent);
    expect(order).toEqual(['Price', 'Fit', 'Fabric', 'Colour']);
    expect(ratings.getByRole('row', { name: /Price/ })).toHaveTextContent('100%');
    await user.click(exportButton());
    const [sheets] = downloadInsightsWorkbook.mock.calls[0];
    expect(sheets[1].rows.slice(-4).map((row) => row[0])).toEqual(order);
  });
});

describe('FR-08b / FR-12 - export CSV with current filters', () => {
  it('exports the selected period on the overview and again after drilling down', async () => {
    const user = userEvent.setup();
    renderInsights();
    await screen.findByText('8 of 14 intended to buy');
    await user.click(periodOption('30 days'));
    await user.click(exportButton());
    const [home, filename] = downloadInsightsWorkbook.mock.calls[0];
    expect(home.map((s) => s.name)).toEqual([
      'Executive summary',
      'Try-on volume',
      'Browse by category',
      'At or above average',
      'Below average',
    ]);
    expect(filename).toBe('fitting-room-insights-2026-07-25.csv');
    expect(home[0].rows).toContainEqual(['Purchase intent', '45.5%', '5 of 11 intended to buy']);
    expect(home[2].rows).toContainEqual(['Hoodies', 6, '0%']);

    await user.click(screen.getByRole('link', { name: /Hoodies/ }));
    await user.click(exportButton());
    const [detail, detailFilename] = downloadInsightsWorkbook.mock.calls[1];
    expect(detailFilename).toBe('fitting-room-insights-hoodies-2026-07-25.csv');
    expect(detail[0].rows).toContainEqual(['Purchase intent', '0%', '0 intended to buy']);
    for (const sheet of [...home, ...detail]) {
      expect(sheet.rows).toContainEqual(['Period: 30 days']);
    }
  });
});

describe('Optional Yes and No comparison', () => {
  const hoodie = {
    selected_item: ESSENTIAL.selected_item,
    created_at: NOW_ISO,
    fabric: 3,
    fit: 4,
    colour: 3,
    price: 3,
  };
  // Unequal group sizes make it easy to catch percentages using the wrong denominator.
  const ratings = [
    makeInsightFact({ ...hoodie, intent: 'YES', response_count: 8, fabric: 4 }),
    makeInsightFact({ ...hoodie, intent: 'YES', response_count: 2, price: 1 }),
    makeInsightFact({ ...hoodie, intent: 'NO', fabric: 5, price: 2, fit: 5 }),
    makeInsightFact({ ...hoodie, intent: 'NO', response_count: 2, price: 1, fit: 2 }),
    makeInsightFact({ ...hoodie, intent: 'NO', response_count: 2 }),
  ];

  function comparisonSwitch() {
    return screen.getByRole('switch', { name: 'Compare Yes & No' });
  }

  it('keeps the period and product and restores original fit counts on switching back', async () => {
    const user = userEvent.setup();
    fetchSurveyCInsights.mockResolvedValueOnce({ status: 'ok', rows: [...ratings, WATERLOO] });
    renderInsights();
    await screen.findByText('13 of 18 intended to buy');
    expect(comparisonSwitch()).not.toBeChecked();
    await user.click(periodOption('30 days'));
    await user.click(comparisonSwitch());
    expect(comparisonSwitch()).toBeChecked();
    expect(periodOption('30 days')).toBeChecked();
    const product = screen.getByRole('row', { name: /Essential Full-Zip Hoodie/ });
    expect(product).toHaveTextContent('80% of Yes vs 20% of No');
    expect(product).toHaveTextContent('60% of No vs 20% of Yes');
    await user.click(within(product).getByRole('link'));
    expect(screen.getByRole('heading', { name: 'Essential Full-Zip Hoodie' })).toHaveFocus();
    expect(comparisonSwitch()).toBeChecked();
    const negative = within(screen.getByRole('table', { name: 'Negative ratings' }));
    const fit = within(negative.getByRole('row', { name: /Fit/ }));
    expect(fit.getByText('20%')).toBeVisible();
    expect(fit.getByText('1 of 5')).toBeVisible();
    await user.click(screen.getByText('How to read these numbers'));
    expect(screen.getByText(/slightly tight or loose is neutral/i)).toBeVisible();
    await user.click(comparisonSwitch());
    expect(comparisonSwitch()).not.toBeChecked();
    expect(periodOption('30 days')).toBeChecked();
    expect(screen.getByRole('heading', { name: 'Essential Full-Zip Hoodie' })).toBeVisible();
    const original = within(screen.getByRole('table', { name: 'Attribute ratings' }));
    expect(original.getByRole('row', { name: /Fit/ })).toHaveTextContent('100%');
    expect(screen.getByText('5 of 5 who said No flagged it')).toBeVisible();
    expect(fetchSurveyCInsights).toHaveBeenCalledTimes(1);
  });

  it('opens a shared comparison and keeps the filters through sizes and back', async () => {
    const user = userEvent.setup();
    fetchSurveyCInsights.mockResolvedValueOnce({ status: 'ok', rows: ratings });
    renderInsights(ESSENTIAL_PATH + '?view=compare&period=7d');
    const strength = within(await screen.findByRole('region', { name: 'Top strength' }));
    expect(strength.getByText('Fabric')).toBeVisible();
    expect(strength.getByText('8 of 10')).toBeVisible();
    expect(strength.getByText('1 of 5')).toBeVisible();
    expect(strength.getByText('60 percentage points')).toBeVisible();
    expect(strength.getByText(/higher for Yes/)).toBeVisible();
    const issue = within(screen.getByRole('region', { name: 'Top issue' }));
    expect(issue.getByText('Price')).toBeVisible();
    expect(issue.getByText('3 of 5')).toBeVisible();
    expect(issue.getByText('2 of 10')).toBeVisible();
    expect(issue.getByText('40 percentage points')).toBeVisible();
    expect(issue.getByText(/higher for No/)).toBeVisible();
    expect(periodOption('7 days')).toBeChecked();
    await user.click(periodOption('30 days'));
    await user.click(screen.getByRole('link', { name: /Black · M/ }));
    expect(screen.getByRole('heading', { name: 'Black · M' })).toHaveFocus();
    expect(comparisonSwitch()).toBeChecked();
    await user.click(screen.getByRole('link', { name: 'Overview' }));
    expect(screen.getByRole('heading', { name: 'Store overview' })).toHaveFocus();
    expect(comparisonSwitch()).toBeChecked();
    expect(periodOption('30 days')).toBeChecked();
    expect(fetchSurveyCInsights).toHaveBeenCalledTimes(1);
  });

  it('exports the active method and period before and after switching back', async () => {
    const user = userEvent.setup();
    fetchSurveyCInsights.mockResolvedValueOnce({ status: 'ok', rows: [...ratings, WATERLOO] });
    renderInsights('/insights?view=compare&period=7d');
    const product = await screen.findByRole('link', { name: /Essential Full-Zip Hoodie/ });
    await user.click(exportButton());
    const [overview, overviewName] = downloadInsightsWorkbook.mock.calls[0];
    expect(overviewName).toBe('fitting-room-insights-2026-07-25-comparison.csv');
    expect(overview[0].name).toBe('Intent comparison');
    const store = overview[0].rows.find(([name]) => name === 'Store');
    expect(store?.slice(2, 10)).toEqual([15, 10, 5, '66.7%', 'Fabric', 60, 'Price', 40]);
    await user.click(product);
    await user.click(exportButton());
    await user.click(comparisonSwitch());
    await user.click(exportButton());
    const [comparison, comparisonName] = downloadInsightsWorkbook.mock.calls[1];
    const [original, originalName] = downloadInsightsWorkbook.mock.calls[2];
    expect(originalName).toBe(
      'fitting-room-insights-hoodies-zip-hoodies-essential-zip-hoodie-2026-07-25.csv',
    );
    expect(comparisonName).toBe(originalName.replace('.csv', '-comparison.csv'));
    const fit = comparison[1].rows.find(
      ([name, attribute]) => name === 'Essential Full-Zip Hoodie' && attribute === 'Fit',
    );
    expect(fit?.[5]).toBe('20%');
    expect(original[1].rows.find(([name]) => name === 'Fit')?.[2]).toBe('100%');
    expect(original[0].rows).toContainEqual(['Period: 7 days']);
  });

  it('allows switching before the first response without inventing a report', async () => {
    const user = userEvent.setup();
    fetchSurveyCInsights.mockResolvedValueOnce({ status: 'ok', rows: [] });
    renderInsights();
    await screen.findByText(/No feedback yet/);
    await user.click(comparisonSwitch());
    expect(comparisonSwitch()).toBeChecked();
    expect(screen.getByRole('status')).toHaveTextContent('No feedback yet');
    expect(exportButton()).toBeDisabled();
    expect(fetchSurveyCInsights).toHaveBeenCalledTimes(1);
  });

  it('shows one-sided feedback and distinguishes missing ratings from zero', async () => {
    const user = userEvent.setup();
    renderInsights('/insights?view=compare&period=7d');
    const limited = within(await screen.findByRole('table', { name: 'Limited feedback' }));
    await user.click(limited.getByRole('link', { name: /Essential Full-Zip Hoodie/ }));
    expect(screen.getByRole('heading', { name: 'Too early to compare' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Top issue' })).toBeNull();
    const negative = within(screen.getByRole('table', { name: 'Negative ratings' }));
    const fit = within(negative.getByRole('row', { name: /Fit/ }));
    expect(fit.getByText('6 of 6')).toBeVisible();
    expect(fit.getByText('No data')).toBeVisible();
    expect(fit.queryByText('0%')).toBeNull();
  });

  it('shows tied strengths and distinguishes a small gap from too little feedback', async () => {
    fetchSurveyCInsights.mockResolvedValueOnce({
      status: 'ok',
      rows: [
        makeInsightFact({ ...hoodie, intent: 'YES', response_count: 5, colour: 4, fabric: 5 }),
        makeInsightFact({ ...hoodie, intent: 'NO', response_count: 5 }),
      ],
    });
    renderInsights('/insights?view=compare');
    const strength = await screen.findByRole('region', { name: 'Top strength' });
    expect(strength).toHaveTextContent('Fabric & Colour');
    expect(screen.getByRole('region', { name: 'Top issue' })).toHaveTextContent('No clear issue');
    expect(screen.getByRole('table', { name: 'Positive ratings' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Too early to compare' })).toBeNull();
  });

  it('explains why the same attribute can lead in both directions', async () => {
    fetchSurveyCInsights.mockResolvedValueOnce({
      status: 'ok',
      rows: [
        makeInsightFact({ ...hoodie, intent: 'YES', response_count: 5, colour: 5 }),
        makeInsightFact({ ...hoodie, intent: 'NO', response_count: 5, colour: 1 }),
      ],
    });
    renderInsights('/insights?view=compare');
    expect(await screen.findByText('Why does colour appear twice?')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Top strength' })).toHaveTextContent('Colour');
    expect(screen.getByRole('region', { name: 'Top issue' })).toHaveTextContent('Colour');
  });
});

describe('FR-02a (Not started) - unique session identifier', () => {
  it.todo(
    'Every fitting-room visit generates exactly one session ID, persisting for the duration of that visit.',
  );
});

describe('FR-02b (Not started) - cart-to-POS purchase matching', () => {
  it.todo(
    'Cart-to-purchase matches are accurate to at least 95% when checked against a manual reconciliation sample.',
  );
});

describe('FR-11 - historical dwell time on retailer dashboard', () => {
  it.todo(
    'surface average dwell time per item and per fitting room on the retailer analytics dashboard',
  );
});
