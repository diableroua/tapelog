import { useEffect, useEffectEvent } from 'react';
import type { Mark } from '../../api';
import { isField } from '../../lib';

const KEYS: Record<string, Mark['direction']> = { KeyU: 1, KeyD: -1 };

/** U and D add a mark unless the user is typing in a field. */
export function useMarkKeys(add: (direction: Mark['direction']) => void) {
  const onMark = useEffectEvent(add);
  useEffect(() => {
    const onKeyDown = ({ target, repeat, ctrlKey, metaKey, altKey, code }: KeyboardEvent) => {
      const direction = KEYS[code];
      if (direction && !isField(target) && !repeat && !ctrlKey && !metaKey && !altKey)
        onMark(direction);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
