import { MINUTE, type Trade } from '@tapelog/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecentIds } from './RecentIds.ts';
import type { TradePoint } from './types.ts';

const trade = (id: string, ts: number): Trade => ({ id, ts, price: 1, qty: 1, side: 1 });
const trades = (...list: [string, number][]) => list.map(([id, ts]) => trade(id, ts));

function setup(after?: TradePoint) {
  const passed: [Trade['id'], boolean][] = [];
  const missed: [Trade['id'], Trade['id']][] = [];
  const recent = new RecentIds(
    {
      onTrade: (t, isNext) => passed.push([t.id, isNext]),
      onMissed: (before, next) => missed.push([before.id, next.id]),
    },
    after,
  );
  return { passed, missed, recent };
}

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('push', () => {
  it('drops trades that a new subscription sends again', () => {
    const { passed, recent } = setup();
    recent.reconnect();
    for (const t of trades(['a', 1], ['b', 2], ['c', 2])) recent.push(t);
    recent.reconnect();
    // The new connection repeats a, b and c, and brings d in the same millisecond as b and c.
    for (const t of trades(['a', 1], ['b', 2], ['c', 2], ['d', 2], ['e', 3])) recent.push(t);
    expect(passed).toEqual([
      ['a', false],
      ['b', true],
      ['c', true],
      ['d', false],
      ['e', true],
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  it('drops a resent trade on the same connection', () => {
    const { passed, recent } = setup();
    recent.reconnect();
    for (const t of trades(['a', 1], ['b', 1], ['a', 1], ['c', 2], ['b', 1])) recent.push(t);
    expect(passed).toEqual([
      ['a', false],
      ['b', true],
      ['c', true],
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  it('marks the first trade after every reconnection, even after a pause', () => {
    const { passed, recent } = setup();
    recent.reconnect();
    recent.push(trade('a', 1));
    recent.reconnect();
    recent.reconnect();
    recent.push(trade('b', 5));
    recent.push(trade('c', 6));
    expect(passed).toEqual([
      ['a', false],
      ['b', false],
      ['c', true],
    ]);
  });

  it('reports an unknown older trade on the same connection by the passed trades around it in time', () => {
    const { passed, missed, recent } = setup();
    for (const t of trades(['a', 10], ['b', 20], ['c', 20], ['late', 15], ['d', 30], ['late', 15]))
      recent.push(t);
    expect(missed).toEqual([['a', 'b']]);
    expect(passed).toEqual([
      ['a', false],
      ['b', true],
      ['c', true],
      ['d', true],
    ]);
  });

  it('marks the next trade after an older trade in the millisecond of a passed one, whose place is unknown', () => {
    const { passed, missed, recent } = setup();
    for (const t of trades(['a', 10], ['b', 20], ['late', 10], ['c', 30], ['d', 40]))
      recent.push(t);
    expect(missed).toEqual([]);
    expect(passed).toEqual([
      ['a', false],
      ['b', true],
      ['c', false],
      ['d', true],
    ]);
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0]![0])).toContain('late');
  });

  it('forgets ids two minutes behind the last trade but the newest of them', () => {
    const { passed, recent } = setup();
    const keep = 2 * MINUTE;
    for (const t of trades(
      ['a', 0],
      ['b', 1],
      ['a', keep],
      ['c', keep + 2],
      ['b', keep + 2],
      ['a', keep + 2],
    )) {
      recent.push(t);
    }
    expect(passed.map(([id]) => id)).toEqual(['a', 'b', 'c', 'a']);
  });
});

describe('snapshot', () => {
  it('passes only the new trades of a snapshot that reaches past the last trade, as next', () => {
    const { passed, recent } = setup();
    for (const t of trades(['a', 1], ['b', 2], ['c', 3], ['d', 3])) recent.push(t);
    recent.reconnect();
    recent.snapshot(trades(['b', 2], ['c', 3], ['d', 3], ['e', 3], ['f', 4]));
    recent.push(trade('g', 5));
    expect(passed).toEqual([
      ['a', false],
      ['b', true],
      ['c', true],
      ['d', true],
      ['e', true],
      ['f', true],
      ['g', true],
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  it('covers the last trade found in its oldest millisecond, even when that millisecond is cut', () => {
    const { passed, recent } = setup();
    for (const t of trades(['a', 1], ['b', 2])) recent.push(t);
    recent.snapshot(trades(['b', 2], ['c', 2], ['d', 3]));
    expect(passed).toEqual([
      ['a', false],
      ['b', true],
      ['c', true],
      ['d', true],
    ]);
  });

  it('leaves the trades of the last millisecond to the hole when it lacks the last trade', () => {
    const { passed, recent } = setup();
    for (const t of trades(['a', 1], ['b', 2])) recent.push(t);
    // Without b the list cannot show whether c came before or after it: the hole loaded from b has c if it came after.
    recent.snapshot(trades(['c', 2], ['d', 3]));
    expect(passed).toEqual([
      ['a', false],
      ['b', true],
      ['d', false],
    ]);
  });

  it('marks the first trade when it starts after the last one', () => {
    const { passed, recent } = setup();
    recent.push(trade('a', 1));
    recent.snapshot(trades(['b', 5], ['c', 6]));
    expect(passed).toEqual([
      ['a', false],
      ['b', false],
      ['c', true],
    ]);
  });

  it('passes everything of the first snapshot, the first trade not as next', () => {
    const { passed, recent } = setup();
    recent.snapshot(trades(['a', 1], ['b', 2]));
    expect(passed).toEqual([
      ['a', false],
      ['b', true],
    ]);
  });

  it('reports trades of the current run that were never passed by the passed trades around them', () => {
    const { passed, missed, recent } = setup();
    for (const t of trades(['a', 1], ['b', 3], ['c', 5], ['d', 7], ['e', 9])) recent.push(t);
    recent.snapshot(
      trades(
        ['a', 1],
        ['b', 3],
        ['m1', 4],
        ['m2', 4],
        ['c', 5],
        ['d', 7],
        ['m3', 8],
        ['e', 9],
        ['f', 10],
      ),
    );
    recent.push(trade('g', 11));
    expect(missed).toEqual([
      ['b', 'c'],
      ['d', 'e'],
    ]);
    // The holes lie before the last trade: the trades after it are all that followed.
    expect(passed.slice(5)).toEqual([
      ['f', true],
      ['g', true],
    ]);
    expect(log).toHaveBeenCalledTimes(2);
  });

  it('finds the trade before missed ones among those passed when the list starts with them', () => {
    const { missed, recent } = setup();
    for (const t of trades(['a', 1], ['b', 3], ['c', 5])) recent.push(t);
    // The list is cut inside the millisecond of b, which came before the missed trade.
    recent.snapshot(trades(['m', 3], ['c', 5], ['d', 6]));
    expect(missed).toEqual([['b', 'c']]);
  });

  it('keeps the trade before missed ones on a thin market, even when it is older than two minutes', () => {
    const { missed, recent } = setup();
    const keep = 2 * MINUTE;
    for (const t of trades(['a', 0], ['b', keep + 1])) recent.push(t);
    recent.snapshot(trades(['m', 2], ['b', keep + 1]));
    expect(missed).toEqual([['a', 'b']]);
  });

  it('does not report a run again when a later list shows more of its hole', () => {
    const { missed, recent } = setup();
    for (const t of trades(['a', 1], ['b', 5], ['c', 9], ['d', 13])) recent.push(t);
    recent.snapshot(trades(['m2', 3], ['b', 5], ['x', 7], ['c', 9], ['d', 13]));
    // The hole from a to b brought m1 too, which the stream never knew of.
    recent.snapshot(
      trades(['a', 1], ['m1', 2], ['m2', 3], ['b', 5], ['x', 7], ['c', 9], ['d', 13], ['e', 14]),
    );
    expect(missed).toEqual([
      ['a', 'b'],
      ['b', 'c'],
    ]);
  });

  it('does not report the hole of a late trade again when a later list shows more of it', () => {
    const { missed, recent } = setup();
    for (const t of trades(['a', 1], ['b', 5], ['late', 3], ['c', 9])) recent.push(t);
    recent.snapshot(trades(['a', 1], ['m', 2], ['late', 3], ['b', 5], ['c', 9]));
    expect(missed).toEqual([['a', 'b']]);
  });

  it('reports missed trades once, and drops them when they come later', () => {
    const { passed, missed, recent } = setup();
    for (const t of trades(['a', 1], ['b', 3], ['c', 5])) recent.push(t);
    const list = trades(['a', 1], ['m', 2], ['b', 3], ['n', 5], ['c', 5]);
    recent.snapshot(list);
    recent.push(trade('n', 5)); // in the millisecond of the last trade
    // The next connection starts with the same list, and the stream brings the missed trades late.
    recent.snapshot([...list, trade('d', 6)]);
    for (const t of trades(['m', 2], ['n', 5], ['e', 7])) recent.push(t);
    expect(missed).toEqual([
      ['a', 'b'],
      ['b', 'c'],
    ]);
    expect(passed.slice(3)).toEqual([
      ['d', true],
      ['e', true],
    ]);
  });

  it('reports missed trades after the stored trade of a restart', () => {
    const { passed, missed, recent } = setup({ id: 's', ts: 5 });
    recent.snapshot(trades(['s', 5], ['n', 6], ['o', 7]));
    recent.snapshot(trades(['s', 5], ['m', 6], ['n', 6], ['o', 7], ['p', 8]));
    expect(missed).toEqual([['s', 'n']]);
    expect(passed).toEqual([
      ['n', true],
      ['o', true],
      ['p', true],
    ]);
  });

  it('does not report trades older than the first trade after a known loss', () => {
    const { passed, recent } = setup();
    for (const t of trades(['a', 1], ['b', 3])) recent.push(t);
    recent.reconnect();
    // The trade at 4 is in the hole before c, which the loader fills.
    recent.push(trade('c', 5));
    recent.snapshot(trades(['b', 3], ['in hole', 4], ['c', 5], ['d', 6]));
    expect(passed).toEqual([
      ['a', false],
      ['b', true],
      ['c', false],
      ['d', true],
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  it('reports a snapshot that covers the time of the last trade but lacks it', () => {
    const { passed, recent } = setup();
    for (const t of trades(['a', 1], ['b', 3])) recent.push(t);
    recent.snapshot(trades(['a', 1], ['c', 4]));
    expect(passed.at(-1)).toEqual(['c', false]);
    expect(log).toHaveBeenCalledOnce();
  });
});

describe('after a restart', () => {
  /** The last stored trade, and trades of the exchange before and after it. */
  const stored = { id: 's2', ts: 10 };
  const history = trades(['s0', 9], ['s1', 10], ['s2', 10], ['n0', 10], ['n1', 11]);

  it('drops stored trades and continues them when the snapshot covers the last one', () => {
    const { passed, recent } = setup(stored);
    recent.snapshot(history);
    expect(passed).toEqual([
      ['n0', true],
      ['n1', true],
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  it('drops stored trades of the oldest millisecond, which the snapshot shares with the stored trade', () => {
    const { passed, recent } = setup({ id: 'b', ts: 100 });
    recent.snapshot(trades(['a', 100], ['b', 100], ['c', 101]));
    expect(passed).toEqual([['c', true]]);
    const seeded = setup({ id: 's', ts: 5 });
    seeded.recent.snapshot(trades(['x', 5], ['y', 5], ['s', 5], ['z', 6]));
    expect(seeded.passed).toEqual([['z', true]]);
    expect(log).not.toHaveBeenCalled();
  });

  it('continues after the stored trade when the snapshot is cut inside its millisecond', () => {
    const { passed, recent } = setup({ id: 's', ts: 5 });
    recent.snapshot(trades(['y', 5], ['s', 5], ['w', 5], ['z', 6]));
    expect(passed).toEqual([
      ['w', true],
      ['z', true],
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  it('leaves trades of the stored millisecond to the hole when the snapshot lacks the stored trade', () => {
    const { passed, recent } = setup({ id: 's', ts: 5 });
    // x may have been stored before s: passed again, it would count twice and start a hole that cannot be filled.
    recent.snapshot(trades(['x', 5], ['z', 6]));
    expect(passed).toEqual([['z', false]]);
  });

  it('marks the first trade when the snapshot does not reach back to the stored trade', () => {
    const { passed, recent } = setup(stored);
    recent.snapshot(history.slice(4));
    expect(passed).toEqual([['n1', false]]);
  });

  it('marks the first trade of a stream without a snapshot', () => {
    const { passed, recent } = setup(stored);
    recent.push(trade('s2', 10));
    recent.push(trade('n1', 11));
    expect(passed).toEqual([['n1', false]]);
  });
});
