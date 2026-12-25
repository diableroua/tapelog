import { afterEach, expect, it, vi } from 'vitest';
import { readFilters, saveFilters } from './savedFilters';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('reads back what was saved', () => {
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
  expect(readFilters()).toBe(null);
  saveFilters({ rangePct: 1 });
  expect(readFilters()).toBe('{"rangePct":1}');
});

it('goes on when the storage is full', () => {
  const setItem = vi.fn(() => {
    throw new Error('QuotaExceededError');
  });
  vi.stubGlobal('localStorage', { setItem });
  saveFilters({});
  expect(setItem).toHaveBeenCalledTimes(1);
});

it('goes on when the browser blocks the storage, which throws at its name already', () => {
  const { localStorage: own } = Object.getOwnPropertyDescriptors(globalThis);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get: () => {
      throw new Error('SecurityError');
    },
  });
  try {
    expect(readFilters()).toBe(null);
    saveFilters({});
  } finally {
    Reflect.deleteProperty(globalThis, 'localStorage');
    if (own) Object.defineProperty(globalThis, 'localStorage', own);
  }
});
