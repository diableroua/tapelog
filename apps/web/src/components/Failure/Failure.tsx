import { useEffect, useRef } from 'react';
import { repeatUnless } from './repeatUnless';
import styles from './Failure.module.css';

interface Props {
  text: string;
  onRetry: () => void;
  /** Tries again by itself after this long, null for the button only. */
  retryMs: number | null;
}

/** Shown in place of what could not be drawn. */
export function Failure({ text, onRetry, retryMs }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (retryMs === null) return undefined;
    // A retry that fails puts a new button here, and the focus would be lost with the old one.
    const isFocused = () => document.activeElement === button.current;
    return repeatUnless(isFocused, onRetry, retryMs);
  }, [onRetry, retryMs]);
  return (
    <span className={`${styles.failure} error`}>
      {text}
      <button ref={button} type="button" onClick={onRetry}>
        Try again
      </button>
    </span>
  );
}
