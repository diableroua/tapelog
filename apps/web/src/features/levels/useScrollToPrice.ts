import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { isOutOfView, nextScroll, scrollTo, type ScrollState } from './helpers';
import type { GridRow } from './types';

interface Options {
  rangePct: number;
  isLoaded: boolean;
  rows: GridRow[];
  /** Level of the price. */
  current: number | null;
  /** Keep the line of the price in view. */
  isFollowing: boolean;
  /** The keys brought the focus to a cell. */
  isByKeys: boolean;
}

const HEAD = '[role="columnheader"]';

/**
 * Scrolls the grid to the line of the price: by itself when `nextScroll` says so, and when asked. `userActed` tells
 * that the user started to use the grid, `pointAt` what the pointer is over, null outside the grid, `touch` that a
 * finger is on it. The place of the line is read from the page, so that following needs no state and draws nothing.
 */
export function useScrollToPrice(grid: RefObject<HTMLElement | null>, options: Options) {
  const { rangePct, isLoaded, rows, current, isFollowing, isByKeys } = options;
  const state = useRef<ScrollState>({ rangePct, isFollowing, phase: 'loading' });
  const isPointed = useRef(false);
  const isTouched = useRef(false);

  const placeOf = () => {
    const line = grid.current?.querySelector<HTMLElement>('[aria-current]');
    const head = grid.current?.querySelector<HTMLElement>(HEAD);
    if (!grid.current || !line || !head) return null;
    const { scrollTop, clientHeight } = grid.current;
    const { offsetTop: top, offsetHeight: height } = line;
    return { top, height, scrollTop, viewHeight: clientHeight, headHeight: head.offsetHeight };
  };
  const goToPrice = () => {
    const place = placeOf();
    if (place) grid.current!.scrollTop = scrollTo(place);
  };
  const check = () => {
    const place = isFollowing ? placeOf() : null;
    state.current = nextScroll(state.current, {
      type: 'rows',
      rangePct,
      isLoaded,
      hasPrice: rows.some((row) => row.level === current),
      isFollowing,
      isHeld: isPointed.current || isTouched.current || isByKeys,
      isOut: place !== null && isOutOfView(place),
    });
    if (state.current.phase === 'go') goToPrice();
  };
  /** The check with the options of the last draw, for listeners that live longer than one draw. */
  const latest = useRef(check);
  useLayoutEffect(() => {
    latest.current = check;
  });
  useLayoutEffect(
    () => latest.current(),
    [rangePct, isLoaded, rows, current, isFollowing, isByKeys],
  );

  // The window or the heads get another height without the grid being drawn.
  useEffect(() => {
    if (!isFollowing || !grid.current) return undefined;
    const observer = new ResizeObserver(() => latest.current());
    observer.observe(grid.current);
    observer.observe(grid.current.querySelector(HEAD)!);
    return () => observer.disconnect();
  }, [isFollowing]);

  const userActed = () => {
    state.current = nextScroll(state.current, { type: 'user' });
  };
  /** The heads do not move with the lines, and the pointer stays there after turning the following on. */
  const pointAt = (target: EventTarget | null) => {
    const wasPointed = isPointed.current;
    isPointed.current = target !== null && !(target as Element).closest(HEAD);
    if (wasPointed && !isPointed.current) check();
  };
  /** One function for every draw: a finger put down later adds the same listener, not one more. */
  const touchEnd = useCallback(
    (event: TouchEvent) => {
      // A finger outside the grid reports its end elsewhere, so it must not hold the lines.
      isTouched.current = [...event.touches].some(({ target }) =>
        grid.current?.contains(target as Node),
      );
      latest.current();
    },
    [grid],
  );
  /**
   * The pointer of a finger is reported as gone when it starts to scroll. The end is reported only to the element
   * touched, which may have left the grid by then.
   */
  const touch = ({ target }: ReactTouchEvent) => {
    isTouched.current = true;
    target.addEventListener('touchend', touchEnd as EventListener);
    target.addEventListener('touchcancel', touchEnd as EventListener);
  };
  return { goToPrice, userActed, pointAt, touch };
}
