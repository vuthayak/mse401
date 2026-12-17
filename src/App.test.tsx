import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { fetchSurveyCInsights } from './lib/fetchSurveyCInsights';
import { makeInsightFact } from './test/fixtures';

vi.mock('./lib/fetchSurveyCInsights', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./lib/fetchSurveyCInsights')>()),
  fetchSurveyCInsights: vi.fn(),
}));

const preference = 'mse401.visualStyle';

function style(name: 'Original' | 'Studio') {
  return within(screen.getByRole('group', { name: 'Visual style' })).getByRole('button', { name });
}

beforeEach(() => {
  // Node may expose an unavailable localStorage. Use a fresh in-memory store per test.
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '#/');
});

describe('Visual style', () => {
  it('starts with Original and remembers the selected design across visits', async () => {
    const user = userEvent.setup();
    const first = render(<App />);
    expect(style('Original')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Choose a view' })).toBeVisible();

    await user.click(style('Studio'));
    expect(style('Original')).toHaveAttribute('aria-pressed', 'false');
    expect(localStorage.getItem(preference)).toBe('studio');
    first.unmount();

    render(<App />);
    expect(style('Studio')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Fitting room' })).toBeVisible();
    await user.click(style('Original'));
    expect(screen.getByRole('heading', { name: 'Choose a view' })).toBeVisible();
    expect(document.documentElement).toHaveAttribute('data-look', 'original');
    expect(localStorage.getItem(preference)).toBe('original');
  });

  it('keeps both designs available when the browser blocks storage', async () => {
    const blocked = () => {
      throw new DOMException('Storage blocked', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    const user = userEvent.setup();
    render(<App />);
    expect(style('Original')).toHaveAttribute('aria-pressed', 'true');
    await user.click(style('Studio'));
    expect(screen.getByRole('heading', { name: 'Fitting room' })).toBeVisible();
  });

  it('keeps the selected analytics view and open guide without reloading the report', async () => {
    vi.mocked(fetchSurveyCInsights).mockResolvedValue({
      status: 'ok',
      rows: [
        makeInsightFact({
          selected_item: 'nike-windrunner-black-m',
          created_at: '2026-01-01T00:00:00Z',
          intent: 'YES',
          fabric: 4,
          fit: 3,
          colour: 4,
          price: 5,
        }),
      ],
    });
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('link', { name: /Product insights/ }));
    await user.click(await screen.findByRole('switch', { name: 'New view' }));
    const guide = 'How to read these numbers';
    await user.click(await screen.findByText(guide));

    await user.click(style('Studio'));
    expect(document.documentElement).toHaveAttribute('data-look', 'studio');
    expect(screen.getByRole('switch', { name: 'New view' })).toBeChecked();
    expect(screen.getByText(guide).closest('details')).toHaveAttribute('open');
    expect(fetchSurveyCInsights).toHaveBeenCalledTimes(1);
  });
});
