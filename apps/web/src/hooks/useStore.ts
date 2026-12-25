import { useSyncExternalStore } from 'react';
import type { Store } from './createStore';

/**
 * Reads a part of a store and redraws only when that part changes. `select` returns a value or an object that the
 * store holds: a new object at every call would never stop redrawing.
 */
export const useStore = <T, S>(store: Store<T>, select: (value: T) => S): S =>
  useSyncExternalStore(store.subscribe, () => select(store.get()));
