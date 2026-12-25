import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import { tip } from '../../Tooltip';
import styles from './TileFrame.module.css';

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

/** A window: a title bar to drag it by, a button to close it, and its content. */
export function TileFrame({ id, style, title, children, onGrab, onClose }: Props) {
  return (
    <section className={styles.frame} style={style} data-tile={id}>
      <header className={styles.bar} onPointerDown={(event) => onGrab(id, event)}>
        <span className={styles.title}>{title}</span>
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
      <div className={styles.body}>{children}</div>
    </section>
  );
}
