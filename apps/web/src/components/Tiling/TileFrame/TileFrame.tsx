import { useId, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { ErrorBoundary } from '../../ErrorBoundary';
import { tip } from '../../Tooltip';
import type { TileWindow } from '../types';
import styles from './TileFrame.module.css';

/** A window that could not be drawn is drawn again this often: later data may be good. */
const RETRY_MS = 2000;

interface Props {
  id: string;
  /** Where the window is. */
  style: CSSProperties;
  /** Shown on the title bar unless there is a title. */
  name: string;
  renderTitle: TileWindow['renderTitle'];
  children: ReactNode;
  /** Pressed on the title bar: may start dragging the window. */
  onGrab: (id: string, event: PointerEvent) => void;
  onClose: (id: string) => void;
}

/**
 * A window: a title bar to drag it by, a button to close it, and its content. An error in the title or in the content
 * leaves the other as it is. A screen reader names the window and its button after the title.
 */
export function TileFrame({ id, style, name, renderTitle, children, onGrab, onClose }: Props) {
  const nameId = useId();
  const closeId = useId();
  return (
    <section className={styles.frame} style={style} data-tile={id} aria-labelledby={nameId}>
      <header className={styles.bar} onPointerDown={(event) => onGrab(id, event)}>
        <span className={styles.title}>
          <ErrorBoundary text="This title could not be shown" retryMs={RETRY_MS}>
            {renderTitle ? renderTitle(nameId) : <span id={nameId}>{name}</span>}
          </ErrorBoundary>
        </span>
        <button
          type="button"
          id={closeId}
          className={styles.close}
          {...tip('Close the window')}
          aria-label="Close"
          // Its own label, then the window's name: "Close Levels".
          aria-labelledby={`${closeId} ${nameId}`}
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
