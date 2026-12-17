import { afterEach, expect, it, vi } from 'vitest';
import { recoverInsightsImport } from './recoverInsightsImport';

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const failure = new Error('Missing bundle');

it('reloads a stale report once, then leaves manual recovery to the route boundary', () => {
  const reload = vi.fn();
  vi.stubGlobal('location', { hash: '#/insights/c/hoodies?period=1m', reload });
  expect(() => recoverInsightsImport(failure)).toThrow(failure);
  expect(() => recoverInsightsImport(failure)).toThrow(failure);
  expect(reload).toHaveBeenCalledTimes(1);
});

it.each(['#/attendant', '#/survey-c?room=2', '#/'])('leaves %s alone after navigation', (hash) => {
  const reload = vi.fn();
  vi.stubGlobal('location', { hash, reload });
  expect(() => recoverInsightsImport(failure)).toThrow(failure);
  expect(reload).not.toHaveBeenCalled();
});

it('falls back to manual recovery when offline', () => {
  const reload = vi.fn();
  vi.stubGlobal('location', { hash: '#/insights', reload });
  vi.stubGlobal('navigator', { onLine: false });
  expect(() => recoverInsightsImport(failure)).toThrow(failure);
  expect(reload).not.toHaveBeenCalled();
});

it('skips automatic reload when the browser cannot record a retry', () => {
  const reload = vi.fn();
  vi.stubGlobal('location', { hash: '#/insights', reload });
  vi.stubGlobal('sessionStorage', {
    getItem: () => null,
    setItem: () => { throw new Error('Blocked storage'); },
  });
  expect(() => recoverInsightsImport(failure)).toThrow(failure);
  expect(reload).not.toHaveBeenCalled();
});
