import type { ComponentChildren } from 'preact';
import { tip } from '../../../components';
import styles from './GridHead.module.css';

export interface HeadNote {
  text: string;
  tone: 'warn' | 'error';
  title?: string;
}

interface Props {
  kind: 'summary' | 'group';
  /** The last column keeps room for the scrollbar of the grid. */
  isLast?: boolean;
  /** Lines above the field names: what the values below are based on. */
  notes: (HeadNote | false | null | undefined)[];
  /** Shown above the notes. */
  action?: ComponentChildren;
  /** Field names. */
  children: ComponentChildren;
}

/** Sticky head of the summary or of a column's levels. */
export function GridHead({ kind, isLast = false, notes, action, children }: Props) {
  return (
    <div
      role="columnheader"
      class={[styles.head, styles[kind], isLast && styles.last].filter(Boolean).join(' ')}
    >
      {action && <span class={`${styles.wide} ${styles.action}`}>{action}</span>}
      {notes.map(
        (note) =>
          note && (
            <span
              key={note.text}
              class={`${styles.wide} ${styles.note} ${note.tone}`}
              {...tip(note.title)}
            >
              {note.text}
            </span>
          ),
      )}
      {children}
    </div>
  );
}
