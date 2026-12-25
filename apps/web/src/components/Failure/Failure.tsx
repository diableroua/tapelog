import { useEffect } from 'react';
import styles from './Failure.module.css';

interface Props {
  text: string;
  onRetry: () => void;
  /** Tries again by itself after this long, null for the button only. */
  retryMs: number | null;
}

/** Shown in place of what could not be drawn. */
export function Failure({ text, onRetry, retryMs }: Props) {
  useEffect(() => {
    if (retryMs === null) return undefined;
    const timer = setTimeout(onRetry, retryMs);
    return () => clearTimeout(timer);
  }, [onRetry, retryMs]);
  return (
    <span className={`${styles.failure} error`}>
      {text}
      <button type="button" onClick={onRetry}>
        Try again
      </button>
    </span>
  );
}
