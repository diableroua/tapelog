import { useEffect, useEffectEvent } from 'react';
import { isField } from '../lib';

/** Calls `action` on Escape, wherever the focus is, unless a field, an open menu or a drag takes the key. */
export function useEscape(action: () => void) {
  const onEscape = useEffectEvent(action);
  useEffect(() => {
    const onKeyDown = ({ key, target, defaultPrevented }: KeyboardEvent) => {
      if (key !== 'Escape' || defaultPrevented) return;
      if (isField(target)) return;
      if (document.querySelector('[popover="auto"]:popover-open')) return;
      onEscape();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
