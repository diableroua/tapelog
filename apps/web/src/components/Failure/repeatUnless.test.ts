import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { repeatUnless } from './repeatUnless';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('does not act while held, and goes on at the next turn once let go', () => {
  let isFocused = true;
  const retry = vi.fn();
  const stop = repeatUnless(() => isFocused, retry, 2000);
  vi.advanceTimersByTime(6000);
  expect(retry).not.toHaveBeenCalled();
  isFocused = false;
  vi.advanceTimersByTime(1999);
  expect(retry).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(retry).toHaveBeenCalledTimes(1);
  stop();
  vi.advanceTimersByTime(6000);
  expect(retry).toHaveBeenCalledTimes(1);
});
