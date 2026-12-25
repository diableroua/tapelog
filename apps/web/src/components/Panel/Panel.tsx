import type { ReactNode, HTMLAttributes, Ref } from 'react';
import styles from './Panel.module.css';

interface Props {
  /** A line above the content; none when the window title says it all. */
  title?: ReactNode;
  children: ReactNode;
  /** Shown under the content when there is nothing to show in it. */
  empty?: string | false | undefined;
  error?: string | undefined;
  scrollRef?: Ref<HTMLDivElement>;
  /** Attributes of the scrolling area. */
  scrollProps?: HTMLAttributes<HTMLDivElement>;
}

/** A block whose content scrolls on its own. */
export function Panel({ title, children, empty, error, scrollRef, scrollProps }: Props) {
  return (
    <section className={styles.panel}>
      {title && <h2 className={styles.title}>{title}</h2>}
      <div className={styles.scroll} {...scrollProps} ref={scrollRef}>
        {children}
        {empty && <p className={`${styles.note} dim`}>{empty}</p>}
      </div>
      {error && <p className={`${styles.note} error`}>{error}</p>}
    </section>
  );
}
