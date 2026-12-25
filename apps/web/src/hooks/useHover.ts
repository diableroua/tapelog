import { useEffectEvent, useLayoutEffect, type RefObject } from 'react';

const NOTHING = () => {};

/**
 * Tells when the pointer enters an element and when it leaves it. React's own `onPointerEnter` and `onPointerLeave`
 * are made from `pointerover` and `pointerout`, and are missed when the element under the pointer was removed: a list
 * closed, a line left the grid. The browser's events are not.
 */
export function useHover(
  ref: RefObject<HTMLElement | null>,
  { onEnter = NOTHING, onLeave = NOTHING }: { onEnter?: () => void; onLeave?: () => void },
) {
  const enter = useEffectEvent(onEnter);
  const leave = useEffectEvent(onLeave);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const onPointerEnter = () => enter();
    const onPointerLeave = () => leave();
    element.addEventListener('pointerenter', onPointerEnter);
    element.addEventListener('pointerleave', onPointerLeave);
    return () => {
      element.removeEventListener('pointerenter', onPointerEnter);
      element.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [ref]);
}
