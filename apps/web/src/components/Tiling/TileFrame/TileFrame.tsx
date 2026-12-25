import type { ComponentChildren } from 'preact';
import { tip } from '../../Tooltip';
import styles from './TileFrame.module.css';

interface Props {
  id: string;
  /** Where the window is. */
  style: Record<string, string>;
  title: ComponentChildren;
  children: ComponentChildren;
  /** Pressed on the title bar: may start dragging the window. */
  onGrab: (id: string, event: PointerEvent) => void;
  onClose: (id: string) => void;
}

/** A window: a title bar to drag it by, a button to close it, and its content. */
export function TileFrame({ id, style, title, children, onGrab, onClose }: Props) {
  return (
    <section class={styles.frame} style={style} data-tile={id}>
      <header class={styles.bar} onPointerDown={(event) => onGrab(id, event)}>
        <span class={styles.title}>{title}</span>
        <button
          class={styles.close}
          {...tip('Close the window')}
          aria-label="Close"
          onClick={() => onClose(id)}
        >
          ×
        </button>
      </header>
      <div class={styles.body}>{children}</div>
    </section>
  );
}
