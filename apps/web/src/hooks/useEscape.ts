import { useEffect, useRef } from 'preact/hooks';
import { isField } from '../lib';

/** Calls `action` on Escape, wherever the focus is, unless a field, an open menu or a drag takes the key. */
export function useEscape(action: () => void) {
  const latest = useRef(action);
  latest.current = action;
  useEffect(() => {
    const onKeyDown = ({ key, target, defaultPrevented }: KeyboardEvent) => {
      if (key !== 'Escape' || defaultPrevented) return;
      if (isField(target)) return;
      if (document.querySelector('[popover="auto"]:popover-open')) return;
      latest.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
