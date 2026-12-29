import { describe, expect, it } from 'vitest';
import type { LevelColumn, LevelRow, SummaryRow } from '../../api';
import {
  alignedRows,
  chosenAfter,
  columnNote,
  coverageOf,
  incompleteNote,
  inRange,
  isOutOfView,
  levelMarketsOf,
  levelRange,
  lineOf,
  nextScroll,
  type ScrollState,
  offsetText,
  refreshMs,
  reuseRows,
  sameNumbers,
  scrollTo,
  standingChoice,
  summaryVolume,
  toParams,
  visitKeys,
} from './helpers';
import type { GridRow, LevelChoice } from './types';

it('gives visits of the same second keys of their own, which newer visits do not change', () => {
  const at = (...times: number[]) => visitKeys(times.map((ts) => ({ ts })));
  // From the newest: 3000 was visited three times.
  const before = at(3000, 3000, 2000);
  expect(before).toEqual(['3000:1', '3000:0', '2000:0']);
  expect(at(4000, 3000, 3000, 3000, 2000)).toEqual(['4000:0', '3000:2', ...before]);
});

it('keeps levels that reach into the range', () => {
  const rows = [105, 101, 100, 99, 98, 90].map((level) => ({ level }));
  const range = levelRange(1000, 10, 1);
  expect(range).toEqual({ low: 99, high: 101 });
  expect(inRange(rows, range).map((row) => row.level)).toEqual([101, 100, 99]);
  // The bounds stay while the price moves inside a level, so the grid is not drawn again
  expect(levelRange(1004.9, 10, 1)).toEqual(levelRange(1000.1, 10, 1));
  expect(levelRange(1000, 10, 0)).toBe(null);
  expect(levelRange(null, 10, 1)).toBe(null);
  expect(inRange(rows, null)).toBe(rows);
});

const cell = (level: number) => ({ level, price: level * 10 }) as LevelRow;
const column = (
  market: number,
  shift: number | null,
  levels: number[],
  gaps: LevelColumn['gaps'] = [],
  isIncomplete = gaps.length > 0,
): LevelColumn => ({
  market,
  shift,
  offset: shift === null ? null : shift * 10,
  rows: levels.map(cell),
  dataFromTs: 0,
  gaps,
  isRecorded: true,
  isIncomplete,
});
const gap = [{ fromTs: 1000, toTs: 6000 }];

it('puts every column on the reference scale and joins their levels', () => {
  const summary = [101, 100].map((level) => ({ level, price: level * 10 }) as SummaryRow);
  const columns = [column(5, 0, [101, 100]), column(7, 2, [103, 101]), column(9, null, [99])];
  const rows = alignedRows({ columns, summary }, [5, null, 7, 9], 10);
  expect(
    rows.map(({ level, price, summary: total, cells }) => [
      level,
      price,
      total?.level,
      cells.map((c) => c?.level),
    ]),
  ).toEqual([
    [101, 1010, 101, [101, undefined, 103, undefined]],
    [100, 1000, 100, [100, undefined, undefined, undefined]],
    [99, 990, undefined, [undefined, undefined, 101, 99]],
  ]);
});

it('leaves out columns that are no longer shown', () => {
  const rows = alignedRows(
    { columns: [column(5, 0, [100]), column(7, 0, [90])], summary: [] },
    [5],
    10,
  );
  expect(rows.map((row) => [row.level, row.cells.length])).toEqual([[100, 1]]);
});

it('shows the offset of a column or why it has none', () => {
  expect(offsetText(column(5, 0, []), true, 0.1)).toBe('reference');
  expect(offsetText({ ...column(7, 1, []), offset: 12.34 }, false, 0.1)).toBe('+12.3');
  expect(offsetText({ ...column(7, -1, []), offset: -8 }, false, 0.1)).toBe('−8.0');
  expect(offsetText(column(9, null, []), false, 0.1)).toBe('not aligned');
  expect(offsetText(undefined, false, 0.1)).toBe('');
});

it('counts only aligned columns without long gaps as those that can confirm', () => {
  const columns = [
    column(5, 0, [100]),
    column(7, 1, [100], gap),
    column(9, null, [100]),
    column(11, 0, [100], gap, false),
  ];
  const shown = [5, null, 7, 9, 11];
  const exchanges = ['Binance', 'Gate', 'Bybit', 'OKX', 'Hyperliquid'];
  expect(coverageOf(columns, shown, exchanges)).toEqual({
    confirming: [
      [5, 'Binance'],
      [11, 'Hyperliquid'],
    ],
    incomplete: ['Bybit'],
  });
  // A column no longer shown is left out
  expect(coverageOf(columns, [5], exchanges)).toEqual({
    confirming: [[5, 'Binance']],
    incomplete: [],
  });
});

it('keeps the rows and numbers that did not change between polls', () => {
  const rowOf = (level: number, buyUsd: number): GridRow => ({
    level,
    price: level * 10,
    summary: undefined,
    cells: [{ ...cell(level), buyUsd }],
  });
  const previous = [rowOf(101, 1), rowOf(100, 2)];
  const next = reuseRows(previous, [rowOf(102, 1), rowOf(101, 1), rowOf(100, 3)]);
  expect(next[0]).toEqual(rowOf(102, 1));
  expect(next[1]).toBe(previous[0]);
  expect(next[2]).not.toBe(previous[1]);
  expect(next[2]!.cells[0]!.buyUsd).toBe(3);

  const maxima = [5, 7];
  expect(sameNumbers(maxima, [5, 7])).toBe(maxima);
  expect(sameNumbers(maxima, [5, 8])).toEqual([5, 8]);
  expect(sameNumbers(maxima, [5])).toEqual([5]);
});

it('asks for long periods less often and not again for a period that has ended', () => {
  const now = 1_000_000_000;
  const hours = (count: number) => count * 3600_000;
  expect(refreshMs({ name: '1h' }, now)).toBe(3000);
  expect(refreshMs({ name: '4h' }, now)).toBe(3000);
  expect(refreshMs({ name: '24h' }, now)).toBe(10_000);
  expect(refreshMs({ name: '7d' }, now)).toBe(20_000);
  expect(refreshMs({ name: 'custom', from: now - hours(2), to: now + hours(1) }, now)).toBe(3000);
  expect(refreshMs({ name: 'custom', from: now - hours(30), to: now + 1 }, now)).toBe(10_000);
  expect(refreshMs({ name: 'custom', from: now - hours(30), to: now }, now)).toBe(null);
});

it('says in one line why the levels of a column are missing or partial', () => {
  const note = (shown: LevelColumn | undefined, isConnected: boolean | undefined = true) =>
    columnNote(shown, true, isConnected, 0);
  expect(columnNote(undefined, false, undefined, 0)).toBe('No levels for this column');
  expect(note(undefined)).toBe(null);
  // A column without levels has no common seconds, so no shift.
  const empty = column(5, null, []);
  expect(note({ ...empty, isRecorded: false })).toBe('Nothing recorded in this period');
  expect(note(empty)).toBe('No trades in this period');
  expect(note(column(5, 0, [100]), false)).toBe('Exchange disconnected: recent trades are missing');
  expect(note(column(5, null, [100]))).toBe('Not aligned: own prices, not in the summary');
  expect(note(column(5, 0, [100], gap), undefined)).toBe('Gaps in this period: volume is partial');
  expect(note(column(5, 0, [100], gap, false))).toBe(
    'Short gaps in this period, 5 min or less in total',
  );
  expect(note(column(5, 0, [100]))).toBe(null);
});

it('does not say that there were no trades while a part of the period is missing', () => {
  const note = (change: Partial<LevelColumn>, isConnected = true) =>
    columnNote({ ...column(5, null, []), ...change }, true, isConnected, 0);
  const long = { gaps: gap, isIncomplete: true };
  expect(note(long, false)).toBe('Exchange disconnected: recent trades are missing');
  expect(note(long)).toBe('Gaps in this period: volume is partial');
  expect(note({ gaps: gap })).toBe('Short gaps in this period, 5 min or less in total');
  const dataFromTs = new Date(2025, 11, 27, 14, 5).getTime();
  expect(note({ dataFromTs, isIncomplete: true })).toBe('Data from 27.12 14:05: volume is partial');
  // 5 min or less before the data are too little to matter.
  expect(note({ dataFromTs })).toBe('No trades in this period');
});

it('says since when there is data when it begins inside the period', () => {
  const dataFromTs = new Date(2025, 11, 27, 14, 5).getTime();
  const note = (gaps: LevelColumn['gaps'], isIncomplete: boolean, periodFromTs = dataFromTs - 1) =>
    columnNote(
      { ...column(5, 0, [100], gaps, isIncomplete), dataFromTs },
      true,
      true,
      periodFromTs,
    );
  expect(note([], true)).toBe('Data from 27.12 14:05: volume is partial');
  expect(note(gap, true)).toBe('Data from 27.12 14:05, with gaps: volume is partial');
  // Too little is missing to make the volume partial, or it is missing only in gaps.
  expect(note([], false)).toBe(null);
  expect(note(gap, false)).toBe('Short gaps in this period, 5 min or less in total');
  expect(note(gap, true, dataFromTs)).toBe('Gaps in this period: volume is partial');
});

it('says that the exchange is disconnected before it says since when there is data', () => {
  const disconnected = 'Exchange disconnected: recent trades are missing';
  const note = (change: Partial<LevelColumn>) =>
    columnNote({ ...column(5, null, []), dataFromTs: 2000, ...change }, true, false, 1000);
  for (const gaps of [[], gap]) {
    expect(note({ gaps, isIncomplete: true })).toBe(disconnected);
    expect(note({ ...column(5, 0, [100], gaps, true), dataFromTs: 2000 })).toBe(disconnected);
  }
  // These two say more: there is nothing else in the period.
  expect(note({ isRecorded: false, isIncomplete: true })).toBe('Nothing recorded in this period');
  expect(note({})).toBe('No trades in this period');
});

it('asks for the bounds of the period and the horizon in milliseconds', () => {
  const now = 10_000_000_000;
  const query = { step: 10, xBps: 20, horizonMin: 15 };
  expect(toParams({ ...query, period: { name: '1h' } }, now)).toEqual({
    from: now - 3_600_000,
    to: now + 1,
    step: 10,
    x: 20,
    horizon: 900_000,
  });
  const custom = toParams({ ...query, period: { name: 'custom', from: 1000, to: 2000 } }, now);
  expect(custom).toMatchObject({ from: 1000, to: 2000, horizon: 900_000 });
  expect(toParams({ ...query, period: { name: '7d' }, horizonMin: 60 }, now)).toMatchObject({
    from: now - 7 * 86_400_000,
    horizon: 3_600_000,
  });
});

it('forgets the chosen level when the same level of the same market is chosen again', () => {
  const chosen = { market: 1, level: 100, aligned: 99, reference: 0, step: 10 };
  expect(chosenAfter(null, chosen)).toBe(chosen);
  expect(chosenAfter(chosen, { ...chosen })).toBe(null);
  // The same level of another market and another level of the same market are new choices.
  const others = [
    { ...chosen, market: 2 },
    { ...chosen, level: 101, aligned: 100 },
  ];
  for (const other of others) expect(chosenAfter(chosen, other)).toBe(other);
});

describe('the chosen level', () => {
  // Level 952 of 100 is 95200–95300 on market 3; market 1 is the reference.
  const choice: LevelChoice = { market: 3, level: 952, aligned: 951, reference: 1, step: 100 };

  it('stands while the step, the reference and its market stay', () => {
    expect(standingChoice(choice, 1, 100, [1, null, 3])).toBe(choice);
    expect(standingChoice(null, 1, 100, [1, null, 3])).toBe(null);
  });

  it('is gone with another step: level 952 of 50 is 47600–47650', () => {
    expect(standingChoice(choice, 1, 50, [1, 3])).toBe(null);
    expect(standingChoice(choice, undefined, undefined, [null, null])).toBe(null);
  });

  it('is gone with another reference, also at the same step', () => {
    expect(standingChoice(choice, 3, 100, [3])).toBe(null);
  });

  it('is gone when its market is not shown or has no levels', () => {
    expect(standingChoice(choice, 1, 100, [1, null])).toBe(null);
  });

  it('moves to another line when the shift of its market changes, and stays while the levels load', () => {
    const view = (shift: number | null) => ({ columns: [{ market: 3, shift } as LevelColumn] });
    expect(lineOf(choice, view(1))).toBe(951);
    expect(lineOf(choice, view(2))).toBe(950);
    expect(lineOf(choice, view(null))).toBe(952); // not aligned: at its own prices
    expect(lineOf(choice, undefined)).toBe(951);
    expect(lineOf(choice, { columns: [] })).toBe(951);
  });
});

it('gives levels only to columns that offer the known step', () => {
  const markets = [{ id: 1, steps: [10, 20] }, undefined, { id: 3, steps: [5] }];
  expect(levelMarketsOf(markets, 10)).toEqual([1, null, null]);
  expect(levelMarketsOf(markets, undefined)).toEqual([null, null, null]);
  expect(levelMarketsOf([{ id: 1, steps: [] }], 0)).toEqual([null]);
});

// docs/spec.md, Summary: when an aligned column is incomplete, "every summary volume is shown as ≥ and the summary
// names the incomplete exchanges".
it('shows a partial summary volume as at least the sum, and a complete one as it is', () => {
  expect(summaryVolume(43_000, true)).toBe('≥43K');
  expect(summaryVolume(43_000, false)).toBe('43K');
  expect(summaryVolume(950, true)).toBe('≥950');
});

it('names every incomplete exchange in the summary, and says nothing when there is none', () => {
  expect(incompleteNote(['Bybit', 'OKX'])).toBe('incomplete: Bybit, OKX');
  expect(incompleteNote(['Hyperliquid'])).toBe('incomplete: Hyperliquid');
  expect(incompleteNote([])).toBe(null);
});

describe('the scroll to the price', () => {
  const off = { isFollowing: false, isHeld: false, isOut: false };
  const rows = (hasPrice: boolean, rangePct = 0) =>
    ({ type: 'rows', rangePct, isLoaded: true, hasPrice, ...off }) as const;
  const loading = { type: 'rows', rangePct: 0, isLoaded: false, hasPrice: false, ...off } as const;
  const user = { type: 'user' } as const;
  /** The phase after each event, from an opened grid. */
  const phases = (...events: Parameters<typeof nextScroll>[1][]) => {
    let state: ScrollState = { rangePct: 0, isFollowing: false, phase: 'loading' };
    return events.map((event) => {
      state = nextScroll(state, event);
      return state.phase;
    });
  };

  it('comes once for the levels, whatever the price does later', () => {
    expect(phases(rows(true), rows(false), rows(true))).toEqual(['go', 'done', 'done']);
  });

  it('comes again when new levels have loaded, not on the old ones', () => {
    expect(phases(rows(true), loading, rows(true))).toEqual(['go', 'loading', 'go']);
  });

  it('comes once for another range of the same levels', () => {
    expect(phases(rows(true), rows(true, 1), rows(true, 1))).toEqual(['go', 'go', 'done']);
  });

  it('waits for the line of the price', () => {
    expect(phases(rows(false), rows(false), rows(true))).toEqual(['waiting', 'waiting', 'go']);
  });

  it('is given up when the user acts before the line comes, until new levels', () => {
    expect(phases(rows(false), user, rows(true))).toEqual(['waiting', 'done', 'done']);
    expect(phases(rows(false), user, loading, rows(true))).toEqual([
      'waiting',
      'done',
      'loading',
      'go',
    ]);
  });

  it('is not given up when the user acts while the levels load', () => {
    expect(phases(loading, user, rows(true))).toEqual(['loading', 'loading', 'go']);
  });

  describe('while it follows the price', () => {
    const line = { ...rows(true), isFollowing: true };
    const out = { ...line, isOut: true };
    const held = { ...line, isHeld: true };
    const heldOut = { ...out, isHeld: true };
    const noLine = { ...line, hasPrice: false };

    it('comes each time the line is out of view, and not while it is in view', () => {
      expect(phases(line, line, out, line, out)).toEqual(['go', 'done', 'go', 'done', 'go']);
    });

    it('does not come when following is off, wherever the line is', () => {
      expect(phases(rows(true), { ...rows(true), isOut: true })).toEqual(['go', 'done']);
    });

    it('waits while the user is at the lines and comes once they have left', () => {
      expect(phases(line, heldOut, user, heldOut, out)).toEqual([
        'go',
        'done',
        'done',
        'done',
        'go',
      ]);
      expect(phases(line, heldOut, held, line)).toEqual(['go', 'done', 'done', 'done']);
    });

    it('does not come under the user for new levels or another range either', () => {
      expect(phases(line, { ...loading, isFollowing: true }, heldOut, out)).toEqual([
        'go',
        'loading',
        'done',
        'go',
      ]);
      expect(phases(line, { ...heldOut, rangePct: 1 })).toEqual(['go', 'done']);
    });

    it('comes at once when turned on, even under the user, if the line is out of view', () => {
      expect(phases(rows(true), rows(true), heldOut, heldOut)).toEqual([
        'go',
        'done',
        'go',
        'done',
      ]);
      expect(phases(rows(true), rows(true), held)).toEqual(['go', 'done', 'done']);
    });

    it('does nothing while the price has no line, then comes if it is out of view', () => {
      expect(phases(line, noLine, noLine, out)).toEqual(['go', 'done', 'done', 'go']);
      // The scroll for new levels still waits for the line.
      expect(phases(noLine, noLine, line)).toEqual(['waiting', 'waiting', 'go']);
    });
  });
});

// A grid 400 high whose heads cover the first 60: lines are in view from 60 to 400.
it('finds a line out of view when its middle is under the heads or below the window', () => {
  const isOut = (top: number, scrollTop = 0) =>
    isOutOfView({ top, height: 20, scrollTop, viewHeight: 400, headHeight: 60 });
  expect([60, 390].map((top) => isOut(top))).toEqual([false, false]);
  expect([49, 391].map((top) => isOut(top))).toEqual([true, true]);
  // Scrolled by 1000, lines from 1060 to 1400 are in view.
  expect([1049, 1050, 1390, 1391].map((top) => isOut(top, 1000))).toEqual([
    true,
    false,
    false,
    true,
  ]);
});

it('brings a line to the middle, and below the heads of a low window', () => {
  expect(scrollTo({ top: 1000, viewHeight: 400, headHeight: 60 })).toBe(800);
  expect(scrollTo({ top: 1000, viewHeight: 100, headHeight: 60 })).toBe(940);
});
