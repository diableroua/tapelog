import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import { ErrorBoundary } from '../../ErrorBoundary';
import { tip } from '../../Tooltip';
import styles from './TileFrame.module.css';

/** A window that could not be drawn is drawn again this often: later data may be good. */
const RETRY_MS = 2000;

interface Props {
  id: string;
  /** Where the window is. */
  style: CSSProperties;
  title: ReactNode;
  children: ReactNode;
  /** Pressed on the title bar: may start dragging the window. */
  onGrab: (id: string, event: PointerEvent) => void;
  onClose: (id: string) => void;
}

/**
 * A window: a title bar to drag it by, a button to close it, and its content. An error in the title or in the content
 * leaves the other as it is.
 */
export function TileFrame({ id, style, title, children, onGrab, onClose }: Props) {
  return (
    <section className={styles.frame} style={style} data-tile={id}>
      <header className={styles.bar} onPointerDown={(event) => onGrab(id, event)}>
        <span className={styles.title}>
          <ErrorBoundary text="This title could not be shown" retryMs={RETRY_MS}>
            {title}
          </ErrorBoundary>
        </span>
        <button
          type="button"
          className={styles.close}
          {...tip('Close the window')}
          aria-label="Close"
          onClick={() => onClose(id)}
        >
          ×
        </button>
      </header>
      <div className={styles.body}>
        <ErrorBoundary text="This window could not be shown" retryMs={RETRY_MS}>
          {children}
        </ErrorBoundary>
      </div>
    </section>
  );
}
