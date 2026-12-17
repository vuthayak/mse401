import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeInsightFact } from '../../test/fixtures';
import { TryOnVolumeChart } from './TryOnVolumeChart';

const fact = {
  selected_item: 'nike-windrunner-black-m',
  created_at: '2026-07-23T00:00:00Z',
  fabric: 4,
  fit: 3,
  colour: 4,
  price: 4,
};
const rows = [
  makeInsightFact({ ...fact, intent: 'YES', response_count: 2 }),
  makeInsightFact({ ...fact, intent: 'NO', response_count: 1 }),
  makeInsightFact({ ...fact, created_at: '2026-07-21T00:00:00Z', intent: 'NO' }),
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-07-25T00:00:00Z'));
});

afterEach(() => vi.useRealTimers());

it('selects the latest active date and distinguishes gaps from zero intent', async () => {
  const user = userEvent.setup();
  render(<TryOnVolumeChart rows={rows} period="7d" />);

  const detail = screen.getByRole('status');
  expect(detail).toHaveTextContent('Jul 23, 3 try-ons · 2 yes · 1 no · 66.7% intent');
  await user.tab();
  expect(screen.getByRole('radio', { checked: true })).toHaveFocus();
  await user.keyboard('{ArrowLeft}');
  expect(detail).toHaveTextContent('Jul 22, No try-ons');
  expect(detail).not.toHaveTextContent('%');
  await user.click(screen.getByRole('button', { name: 'Previous day' }));
  expect(detail).toHaveTextContent('Jul 21, 1 try-on · 0 yes · 1 no · 0% intent');
});

it('resets selection and totals when the dashboard period changes', async () => {
  const user = userEvent.setup();
  const { rerender } = render(<TryOnVolumeChart rows={rows} period="7d" />);
  await user.click(screen.getByRole('radio', { name: /Jul 19/ }));
  expect(screen.getByRole('button', { name: 'Previous day' })).toBeDisabled();

  rerender(<TryOnVolumeChart rows={rows} period="3m" />);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Week of Jul 20, 4 try-ons · 2 yes · 2 no · 50% intent',
  );

  rerender(<TryOnVolumeChart rows={[]} period="3m" />);
  expect(screen.getByText('No try-ons in this period.')).toBeVisible();
  expect(screen.queryByRole('radio')).toBeNull();
});

it('disambiguates years on a long all-time timeline', async () => {
  const user = userEvent.setup();
  const prior = makeInsightFact({ ...fact, created_at: '2025-07-01T00:00:00Z', intent: 'YES' });
  render(<TryOnVolumeChart rows={[prior, ...rows]} period="all" />);
  expect(screen.getByRole('status')).toHaveTextContent('Jul 2026, 4 try-ons');
  await user.click(screen.getByRole('radio', { name: /Jul 2025/ }));
  expect(screen.getByRole('status')).toHaveTextContent(
    'Jul 2025, 1 try-on · 1 yes · 0 no · 100% intent',
  );
});
