import { levelOf } from '@tapelog/core';
import type { SeriesRow } from '../../api';
import { levelTitle } from '../../lib';
import { MARK_NAMES } from './constants';
import type { Highlight } from './types';

export const rowKey = ({ knownTs, side }: Pick<SeriesRow, 'knownTs' | 'side'>) =>
  `${knownTs}:${side}`;

/**
 * Applies updates to rows sorted from the newest. Unchanged rows keep their identity.
 * New rows are added only on top: an update older than the newest row belongs to a row that is not shown.
 */
export function mergeRows(
  rows: SeriesRow[],
  updates: SeriesRow[],
  canAdd: boolean,
  limit: number,
): SeriesRow[] {
  if (!updates.length) return rows;
  const pending = new Map(updates.map((row) => [rowKey(row), row]));
  const merged = rows.map((row) => {
    const key = rowKey(row);
    const update = pending.get(key);
    pending.delete(key);
    return update ?? row;
  });
  if (!canAdd) return merged;
  const newest = rows[0]?.knownTs ?? 0;
  const added = [...pending.values()]
    .filter((row) => row.knownTs >= newest)
    .sort((a, b) => b.knownTs - a.knownTs);
  return [...added, ...merged].slice(0, limit);
}

/**
 * What the tape shows: while paused (`held` is not null), the held rows with their latest values, and how many
 * rows not held and at least as new as the newest held one are waiting.
 */
export function pausedView(rows: SeriesRow[], held: SeriesRow[] | null) {
  if (!held) return { rows, isPaused: false, waiting: 0 };
  const latest = new Map(rows.map((row) => [rowKey(row), row]));
  const heldKeys = new Set(held.map(rowKey));
  return {
    rows: held.map((row) => latest.get(rowKey(row)) ?? row),
    isPaused: true,
    waiting: rows.filter((row) => row.knownTs >= held[0]!.knownTs && !heldKeys.has(rowKey(row)))
      .length,
  };
}

/** Whether a series ended at a level of the reference scale. `shift` takes the market's own level to that scale. */
export const isAtLevel = (price: number, step: number, shift: number, level: number) =>
  levelOf(price, step) - shift === level;

/** Which rows are marked and why, in the market's own prices, as its rows are. */
export const markedNote = ({ level, step, shift, isChosen }: Highlight) =>
  `Marked: ${levelTitle(level + shift, step)}, ${MARK_NAMES[isChosen ? 'chosen' : 'pointed']}`;
