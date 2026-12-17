import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CART_IDLE_MS } from '../lib/carts';
import { VisitTimeout } from './VisitTimeout';

const start = '2026-06-01T10:00:00.000Z';
const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(start));
  // jsdom does not implement the modal top layer.
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  vi.useRealTimers();
});

it('warns for the final minute without extending the visit', () => {
  const stay = vi.fn();
  render(<VisitTimeout lastActivityAt={start} onStay={stay} />);
  advance(CART_IDLE_MS - 60_001);
  expect(screen.queryByRole('dialog')).toBeNull();
  advance(1);
  expect(screen.getByRole('dialog', { name: 'Still here?' })).toHaveAccessibleDescription(
    /60 seconds/,
  );
  advance(59_000);
  expect(screen.getByRole('dialog')).toHaveTextContent('1 second.');
  advance(1000);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(stay).not.toHaveBeenCalled();
});

it('extends only on explicit confirmation and reschedules after activity', () => {
  const stay = vi.fn();
  advance(CART_IDLE_MS - 15_500);
  const view = render(<VisitTimeout lastActivityAt={start} onStay={stay} />);
  expect(screen.getByRole('dialog')).toHaveTextContent('16 seconds');
  fireEvent.click(screen.getByRole('button', { name: 'I’m still here' }));
  expect(stay).toHaveBeenCalledTimes(1);
  advance(1000);
  expect(screen.queryByRole('dialog')).toBeNull();
  view.rerender(<VisitTimeout lastActivityAt={new Date().toISOString()} onStay={stay} />);
  advance(CART_IDLE_MS - 60_000);
  expect(screen.getByRole('dialog')).toBeVisible();
  view.rerender(<VisitTimeout lastActivityAt={new Date().toISOString()} onStay={stay} />);
  expect(screen.queryByRole('dialog')).toBeNull();
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('dismisses on native Escape cancellation without recording activity', () => {
  const stay = vi.fn();
  advance(CART_IDLE_MS - 30_000);
  render(<VisitTimeout lastActivityAt={start} onStay={stay} />);
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  advance(2000);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(stay).not.toHaveBeenCalled();
});

it.each(['invalid', '', '2025-01-01T00:00:00Z'])(
  'ignores invalid or expired activity %s',
  (timestamp) => {
    render(<VisitTimeout lastActivityAt={timestamp} onStay={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  },
);
