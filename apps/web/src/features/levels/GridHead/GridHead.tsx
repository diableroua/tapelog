import type { ReactNode } from 'react';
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
  action?: ReactNode;
  /** Field names. */
  children: ReactNode;
}

/** Sticky head of the summary or of a column's levels. */
export function GridHead({ kind, isLast = false, notes, action, children }: Props) {
  return (
    <div
      role="columnheader"
      className={[styles.head, styles[kind], isLast && styles.last].filter(Boolean).join(' ')}
    >
      {action && <span className={`${styles.wide} ${styles.action}`}>{action}</span>}
      {notes.map(
        (note) =>
          note && (
            <span
              key={note.text}
              className={`${styles.wide} ${styles.note} ${note.tone}`}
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
