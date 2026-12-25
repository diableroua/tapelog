import { useEffect, useReducer, useRef } from 'preact/hooks';
import { liveStream, type LiveState } from '../api';

/** Reads a part of the live state and redraws only when that part changes. */
export function useLive<T>(select: (state: LiveState) => T): T {
  const [, redraw] = useReducer((count: number, _: void) => count + 1, 0);
  const value = select(liveStream.state);
  const latest = useRef({ select, value });
  latest.current = { select, value };
  useEffect(
    () =>
      liveStream.subscribe((state) => {
        if (!Object.is(latest.current.select(state), latest.current.value)) redraw();
      }),
    [],
  );
  return value;
}
