import { levelOf } from '@tapelog/core';
import type { LevelColumn, LevelsView, Market, VisitRow } from '../../api';
import { PERIODS, bounds, signedPrice, time, usd, type Period } from '../../lib';
import type { GridRow, LevelChoice, LevelQuery } from './types';

/** How often the levels of a period are asked for. Longer periods take longer to count and change less. */
const REFRESH_MS = { short: 3000, day: 10_000, long: 20_000 };

/** Request parameters of a query at this moment. */
export const toParams = ({ period, step, xBps, horizonMin }: LevelQuery, now: number) => ({
  ...bounds(period, now),
  step,
  x: xBps,
  horizon: horizonMin * 60_000,
});

/** The market of each column that has levels at the step, else null. Without a known step no column has them. */
export const levelMarketsOf = (
  markets: (Pick<Market, 'id' | 'steps'> | undefined)[],
  step: number | undefined,
) =>
  markets.map((market) => (step !== undefined && market?.steps.includes(step) ? market.id : null));

/**
 * Levels to subtract from a column's own levels to reach the reference scale.
 * A column that is not aligned is shown at its own prices: it stays out of the summary.
 */
export const shiftOf = (column: Pick<LevelColumn, 'shift'> | undefined) => column?.shift ?? 0;

/** Lowest and highest level that reach into ±rangePct around the price. null keeps all: no range or no price. */
export function levelRange(price: number | null, step: number, rangePct: number) {
  if (!rangePct || price === null) return null;
  const reach = (price * rangePct) / 100;
  return { low: levelOf(price - reach, step), high: levelOf(price + reach, step) };
}

/** Levels within the range of `levelRange`. */
export function inRange<T extends { level: number }>(
  rows: T[],
  range: { low: number; high: number } | null,
): T[] {
  if (!range) return rows;
  return rows.filter((row) => row.level >= range.low && row.level <= range.high);
}

/**
 * How often to ask for the levels of a period, by the time of the last request: null when that was after a fixed
 * period had ended, as its data was final.
 */
export function refreshMs(period: Period, now: number): number | null {
  const { from, to } = bounds(period, now);
  if (to <= now) return null;
  // The limits lie between the named periods, so a custom period is treated like the nearest one.
  if (to - from < PERIODS['24h'] / 2) return REFRESH_MS.short;
  return to - from < PERIODS['7d'] / 2 ? REFRESH_MS.day : REFRESH_MS.long;
}

/**
 * The union of the levels of the summary and of every column on the reference scale, from the highest.
 * `shown` gives the market of each column of the screen, null for a column without levels.
 */
export function alignedRows(
  { columns, summary }: LevelsView,
  shown: (number | null)[],
  step: number,
): GridRow[] {
  const rows = new Map<number, GridRow>();
  const rowAt = (level: number) => {
    const row = rows.get(level) ?? {
      level,
      price: level * step,
      summary: undefined,
      cells: shown.map(() => undefined),
    };
    rows.set(level, row);
    return row;
  };
  for (const total of summary) rowAt(total.level).summary = total;
  for (const column of columns) {
    const index = shown.indexOf(column.market);
    if (index < 0) continue;
    for (const cell of column.rows) rowAt(cell.level - shiftOf(column)).cells[index] = cell;
  }
  return [...rows.values()].sort((a, b) => b.level - a.level);
}

/**
 * Keeps the rows of the previous poll that did not change, so that their lines are not drawn again.
 * Rows are compared by value: a poll gives new objects even when nothing changed.
 */
export function reuseRows(previous: GridRow[], next: GridRow[]): GridRow[] {
  const old = new Map(previous.map((row) => [row.level, row]));
  return next.map((row) => {
    const before = old.get(row.level);
    return before && JSON.stringify(before) === JSON.stringify(row) ? before : row;
  });
}

/**
 * A key for each visit of a level, given from the newest. The price can leave a level and return within one second,
 * and visits come from 1-second bars, so several can have the same time. They are counted from the oldest: newer
 * visits come on top and change no key.
 */
export function visitKeys(visits: Pick<VisitRow, 'ts'>[]): string[] {
  const counts = new Map<number, number>();
  return visits
    .toReversed()
    .map(({ ts }) => {
      const count = counts.get(ts) ?? 0;
      counts.set(ts, count + 1);
      return `${ts}:${count}`;
    })
    .reverse();
}

/** The previous array when it holds the same numbers, so that what depends on it stays unchanged. */
export const sameNumbers = (previous: number[], next: number[]) =>
  previous.length === next.length && previous.every((value, i) => value === next[i])
    ? previous
    : next;

/**
 * Which aligned columns the summary is complete for. An incomplete column, without data for more than 5 min in
 * total in the period, lacks volume: it adds what it has, but cannot confirm, so it is left out of the count. 5 min
 * or less in total do not count. `shown` gives the market of each column of the screen.
 */
export function coverageOf(columns: LevelColumn[], shown: (number | null)[], exchanges: string[]) {
  const confirming: [number, string][] = [];
  const incomplete: string[] = [];
  for (const { market, shift, isIncomplete } of columns) {
    const index = shown.indexOf(market);
    if (shift === null || index < 0) continue;
    if (isIncomplete) incomplete.push(exchanges[index] ?? '');
    else confirming.push([market, exchanges[index] ?? '']);
  }
  return { confirming, incomplete };
}

/** A volume of the summary: at least this much, when some aligned column is incomplete and the sum is partial. */
export const summaryVolume = (total: number, isPartial: boolean) =>
  isPartial ? `≥${usd(total)}` : usd(total);

/** The note of the summary that names the incomplete exchanges, null when there are none. */
export const incompleteNote = (incomplete: string[]) =>
  incomplete.length > 0 ? `incomplete: ${incomplete.join(', ')}` : null;

/** Why the levels of a column are missing or partial, in one line. null when there is nothing to say. */
export function columnNote(
  column: LevelColumn | undefined,
  hasLevels: boolean,
  isConnected: boolean | undefined,
  periodFromTs: number,
) {
  if (!hasLevels) return 'No levels for this column';
  if (!column) return null; // still loading: the grid says so
  if (!column.isRecorded) return 'Nothing recorded in this period';
  const { rows, dataFromTs, gaps, isIncomplete } = column;
  // With a part missing, nobody knows whether there were trades: the notes below say what is missing.
  if (!rows.length && !gaps.length && !isIncomplete) return 'No trades in this period';
  if (isConnected === false) return 'Exchange disconnected: recent trades are missing';
  if (isIncomplete && dataFromTs !== null && dataFromTs > periodFromTs)
    return `Data from ${time(dataFromTs, false)}${gaps.length ? ', with gaps' : ''}: volume is partial`;
  // Without levels there are no common seconds, so an unknown shift says nothing about the prices.
  if (rows.length && column.shift === null) return 'Not aligned: own prices, not in the summary';
  if (isIncomplete) return 'Gaps in this period: volume is partial';
  if (gaps.length) return 'Short gaps in this period, 5 min or less in total';
  return null;
}

/** Offset of a column from the reference, as shown in its header. */
export function offsetText(
  column: LevelColumn | undefined,
  isReference: boolean,
  tickSize: number,
): string {
  if (isReference) return 'reference';
  if (!column) return '';
  if (column.shift === null) return 'not aligned';
  return signedPrice(column.offset ?? 0, tickSize);
}

/** The chosen level after a choice: choosing the same level of the same market again forgets it. */
export const chosenAfter = (before: LevelChoice | null, choice: LevelChoice) =>
  before?.market === choice.market && before.level === choice.level ? null : choice;

/**
 * The choice while it still names the prices it was made at: with the same step and reference market, and its market
 * among those with levels. Levels and prices that are loading do not matter.
 */
export const standingChoice = (
  choice: LevelChoice | null,
  reference: number | undefined,
  step: number | undefined,
  levelMarkets: (number | null)[],
) =>
  choice?.reference === reference &&
  choice?.step === step &&
  levelMarkets.includes(choice?.market ?? null)
    ? choice
    : null;

/** The line of the chosen level: its market's shift can change with new data. While that is loading, as when chosen. */
export function lineOf(
  { market, level, aligned }: LevelChoice,
  view: Pick<LevelsView, 'columns'> | undefined,
) {
  const column = view?.columns.find((item) => item.market === market);
  return column ? level - shiftOf(column) : aligned;
}

/** `waiting`: the levels are there, but not yet the line of the price. `go`: scroll to it now. */
export interface ScrollState {
  rangePct: number;
  isFollowing: boolean;
  phase: 'loading' | 'waiting' | 'go' | 'done';
}

type ScrollEvent =
  | {
      type: 'rows';
      rangePct: number;
      isLoaded: boolean;
      hasPrice: boolean;
      /** The user wants the line of the price kept in view. */
      isFollowing: boolean;
      /** The user is at the lines, with the pointer or the keys. */
      isHeld: boolean;
      /** The line of the price is there, but not in view. */
      isOut: boolean;
    }
  /** The user scrolls, clicks or presses a key in the grid. */
  | { type: 'user' };

/**
 * When the grid scrolls to the price by itself: once after the levels have loaded and once for another range. The
 * price arrives with the live stream, the rows with the poll, so the line can come later than the levels, unless the
 * user has started to use the grid. New levels are always loading first: a change that asks for them is first drawn
 * with the old ones, and a scroll made then does not count.
 * While following, also whenever the line is out of view. Then no scroll comes while the user is at the lines, the one
 * for new levels neither: the line is looked for again once the user has left. Only turning it on does not wait.
 */
export function nextScroll(state: ScrollState, event: ScrollEvent): ScrollState {
  if (event.type === 'user') return state.phase === 'waiting' ? { ...state, phase: 'done' } : state;
  const { rangePct, isLoaded, hasPrice, isFollowing, isHeld, isOut } = event;
  const next = { rangePct, isFollowing };
  if (!isLoaded) return { ...next, phase: 'loading' };
  const isDue =
    state.phase === 'loading' || state.phase === 'waiting' || state.rangePct !== rangePct;
  if (isFollowing && hasPrice) {
    const canGo = !isHeld || !state.isFollowing;
    return { ...next, phase: canGo && (isDue || isOut) ? 'go' : 'done' };
  }
  if (!isDue) return { ...next, phase: 'done' };
  return { ...next, phase: hasPrice ? 'go' : 'waiting' };
}

/** Where a line is in the scrolled content, and what the grid shows of it: the sticky heads cover its top. */
interface LinePlace {
  top: number;
  height: number;
  scrollTop: number;
  viewHeight: number;
  headHeight: number;
}

/** Whether the middle of a line is not in view: one that is only cut at an edge can still be read. */
export function isOutOfView({
  top,
  height,
  scrollTop,
  viewHeight,
  headHeight,
}: LinePlace): boolean {
  const middle = top + height / 2 - scrollTop;
  return middle < headHeight || middle > viewHeight;
}

/** The scroll that brings a line to the middle of the grid, but in a low window not under the heads. */
export const scrollTo = ({
  top,
  viewHeight,
  headHeight,
}: Omit<LinePlace, 'height' | 'scrollTop'>) => top - Math.max(viewHeight / 2, headHeight);
