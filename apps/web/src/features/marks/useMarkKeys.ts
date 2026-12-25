import { useEffect, useRef } from 'preact/hooks';
import type { Mark } from '../../api';
import { isField } from '../../lib';

const KEYS: Record<string, Mark['direction']> = { KeyU: 1, KeyD: -1 };

/** U and D add a mark unless the user is typing in a field. */
export function useMarkKeys(add: (direction: Mark['direction']) => void) {
  const latest = useRef(add);
  latest.current = add;
  useEffect(() => {
    const onKeyDown = ({ target, repeat, ctrlKey, metaKey, altKey, code }: KeyboardEvent) => {
      const direction = KEYS[code];
      if (direction && !isField(target) && !repeat && !ctrlKey && !metaKey && !altKey)
        latest.current(direction);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
