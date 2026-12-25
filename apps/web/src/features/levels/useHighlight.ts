import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * The level to highlight across the screen: the one under the pointer, else the one focused with the keys.
 * Reports only changes, and none when the grid goes away.
 */
export function useHighlight(onChange: (level: number | null) => void) {
  const state = useRef({
    pointed: null as number | null,
    focused: null as number | null,
    shown: null as number | null,
  });
  const report = useCallback(
    (by: 'pointed' | 'focused', at: number | null) => {
      state.current[by] = at;
      const level = state.current.pointed ?? state.current.focused;
      if (level !== state.current.shown) onChange((state.current.shown = level));
    },
    [onChange],
  );
  useLayoutEffect(() => () => onChange(null), [onChange]);
  return {
    point: useCallback((level: number | null) => report('pointed', level), [report]),
    focus: useCallback((level: number | null) => report('focused', level), [report]),
  };
}
