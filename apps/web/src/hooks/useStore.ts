import { useEffect, useReducer, useRef } from 'preact/hooks';
import type { Store } from './createStore';

/** Reads a part of a store and redraws only when that part changes. */
export function useStore<T, S>(store: Store<T>, select: (value: T) => S): S {
  const [, redraw] = useReducer((count: number, _: void) => count + 1, 0);
  const value = select(store.get());
  const latest = useRef({ select, value });
  latest.current = { select, value };
  useEffect(() => {
    const check = () => {
      if (!Object.is(latest.current.select(store.get()), latest.current.value)) redraw();
    };
    const unsubscribe = store.subscribe(check);
    check(); // a change between drawing and subscribing
    return unsubscribe;
  }, [store]);
  return value;
}
