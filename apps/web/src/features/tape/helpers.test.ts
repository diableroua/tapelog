import { describe, expect, it } from 'vitest';
import type { SeriesRow } from '../../api';
import { isAtLevel, markedNote, mergeRows, pausedView } from './helpers';

const row = (knownTs: number, usd = 1) => ({ knownTs, side: 1, usd }) as SeriesRow;
const brief = (rows: SeriesRow[]) => rows.map(({ knownTs, usd }) => [knownTs, usd]);

it('updates rows in place, adds new ones on top and keeps the limit', () => {
  const rows = [row(30), row(20), row(10)];
  const merged = mergeRows(rows, [row(20, 2), row(40), row(50), row(5)], true, 4);
  expect(brief(merged)).toEqual([
    [50, 1],
    [40, 1],
    [30, 1],
    [20, 2],
  ]);
  expect(merged[2]).toBe(rows[0]);
});

it('does not add to a fixed period', () => {
  expect(brief(mergeRows([row(10)], [row(10, 3), row(20)], false, 9))).toEqual([[10, 3]]);
});

it('finds series at a level of the reference scale', () => {
  expect(isAtLevel(100_005, 10, 0, 10_000)).toBe(true);
  expect(isAtLevel(100_005, 10, 2, 9998)).toBe(true);
  expect(isAtLevel(100_005, 10, -1, 10_001)).toBe(true);
  expect(isAtLevel(100_005, 10, 2, 10_000)).toBe(false);
  expect(isAtLevel(99_999.9, 10, 0, 10_000)).toBe(false);
  expect(isAtLevel(0.3, 0.1, 0, 3)).toBe(true);
});

// docs/spec.md, Screen: "The tape stands still while the pointer is over it and shows how many new rows are waiting."
// apps/web/src/features/tape/usePause.ts: values of the held rows keep updating.
describe('pausedView', () => {
  it('shows the live rows when not paused, with nothing waiting', () => {
    const rows = [row(20), row(10)];
    const view = pausedView(rows, null);
    expect(view.rows).toBe(rows);
    expect([view.isPaused, view.waiting]).toEqual([false, 0]);
  });

  it('keeps the held rows still with their latest values, and counts the newer rows as waiting', () => {
    const held = [row(30), row(20)];
    // Two series arrived (50, 40) and the retention of 30 filled in.
    const view = pausedView([row(50), row(40), row(30, 9), row(20)], held);
    expect(brief(view.rows)).toEqual([
      [30, 9],
      [20, 1],
    ]);
    expect([view.isPaused, view.waiting]).toEqual([true, 2]);
  });

  it('keeps a held row that fell off the live list as it was', () => {
    const held = [row(30), row(20, 4)];
    const view = pausedView([row(40), row(30)], held);
    expect(view.rows[1]).toBe(held[1]);
    expect(view.waiting).toBe(1);
  });

  // A series of the other side known in the same millisecond as the newest held row is new: mergeRows adds it on top.
  it('counts a new series known in the same millisecond as the newest held row', () => {
    const held = [row(30)];
    const other = { knownTs: 30, side: -1, usd: 1 } as SeriesRow;
    expect(pausedView([other, row(30)], held).waiting).toBe(1);
  });
});

it('names the marked level at the prices of the market and says why it is marked', () => {
  // Reference level 4810 (48100) is this market's level 4812, two steps of 10 higher.
  const marked = { level: 4810, step: 10, shift: 2 };
  expect(markedNote({ ...marked, isChosen: true })).toBe('Marked: 48120–48130, chosen level');
  expect(markedNote({ ...marked, isChosen: false })).toBe('Marked: 48120–48130, level pointed at');
  expect(isAtLevel(48_125, 10, 2, 4810)).toBe(true);
  expect(isAtLevel(48_105, 10, 2, 4810)).toBe(false);
});
