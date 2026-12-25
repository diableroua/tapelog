import { expect, it, vi } from 'vitest';
import { createStore } from './createStore';

it('tells its listeners about new values only', () => {
  const store = createStore<number | null>(null);
  const listener = vi.fn();
  const unsubscribe = store.subscribe(listener);
  store.set(5);
  store.set(5);
  expect(store.get()).toBe(5);
  expect(listener).toHaveBeenCalledTimes(1);
  unsubscribe();
  store.set(6);
  expect(listener).toHaveBeenCalledTimes(1);
});
