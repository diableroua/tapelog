import { describe, expect, it } from 'vitest';
import { Aggregator, aftermath, type Bar, type Cell } from './bars/index.ts';
import { random } from './random.ts';
import { SeriesRanker, effectBin, labelOf, sizeBin } from './ranking/index.ts';
import { SeriesBuilder, type Series, type Trade } from './series/index.ts';

// Properties of core over seeded random streams (CLAUDE.md: history and live data go through the same core code,
// and a calculation at time t never uses data after t). Each seed gives the same stream on every run.
const SEEDS = [1, 2, 3];

/** Pauses of 0–119 ms around the 50 ms series limit, now and then 15 s of silence, prices on a 0.1 grid. */
function stream(seed: number, length: number, fromTs = 0, firstId = 0): Trade[] {
  const next = random(seed);
  let ts = fromTs;
  let price = 1000;
  return Array.from({ length }, (_, i) => {
    ts += Math.floor(next() * 120) + (next() < 0.002 ? 15_000 : 0);
    price = Math.round((price + (next() - 0.5) * 0.6) * 10) / 10;
    return {
      id: firstId + i,
      ts,
      price,
      qty: 0.001 + next() ** 6 * 5,
      side: next() < 0.5 ? 1 : -1,
    };
  });
}

const usdOf = (trades: Trade[]) => trades.reduce((sum, { price, qty }) => sum + price * qty, 0);

/** Splits a list at sorted random points into parts, some of them empty. */
function split<T>(items: T[], seed: number, parts: number): T[][] {
  const next = random(seed);
  const cuts = Array.from({ length: parts - 1 }, () => Math.floor(next() * items.length)).sort(
    (a, b) => a - b,
  );
  return [0, ...cuts].map((from, i) => items.slice(from, [...cuts, items.length][i]));
}

describe('batch equals trade by trade', () => {
  it.each(SEEDS)('bars and cells drained in parts and merged equal one drain (seed %i)', (seed) => {
    const trades = stream(seed, 20_000);
    const whole = new Aggregator(1);
    for (const t of trades) whole.push(t);
    const once = whole.drain();

    // Parts of one second or minute drained separately are merged by the caller (Aggregator.ts).
    const bars = new Map<number, Bar>();
    const cells = new Map<string, Cell>();
    const parted = new Aggregator(1);
    for (const part of split(trades, seed + 100, 40)) {
      for (const t of part) parted.push(t);
      const drained = parted.drain();
      // A drain gives only what came since the last one.
      const seconds = new Set(part.map((t) => Math.floor(t.ts / 1000) * 1000));
      expect(drained.bars.map((b) => b.ts).sort((a, b) => a - b)).toEqual([...seconds]);
      for (const bar of drained.bars) {
        const known = bars.get(bar.ts);
        bars.set(
          bar.ts,
          known
            ? {
                ...known,
                high: Math.max(known.high, bar.high),
                low: Math.min(known.low, bar.low),
                close: bar.close,
              }
            : bar,
        );
      }
      for (const cell of drained.cells) {
        const key = `${cell.minute}:${cell.level}`;
        const known = cells.get(key);
        cells.set(
          key,
          known
            ? {
                ...known,
                buyUsd: known.buyUsd + cell.buyUsd,
                sellUsd: known.sellUsd + cell.sellUsd,
                trades: known.trades + cell.trades,
              }
            : cell,
        );
      }
    }

    expect([...bars.values()].sort((a, b) => a.ts - b.ts)).toEqual(
      once.bars.sort((a, b) => a.ts - b.ts),
    );
    expect(cells.size).toBe(once.cells.length);
    for (const cell of once.cells) {
      const merged = cells.get(`${cell.minute}:${cell.level}`)!;
      expect(merged.trades).toBe(cell.trades);
      expect(merged.buyUsd).toBeCloseTo(cell.buyUsd, 6);
      expect(merged.sellUsd).toBeCloseTo(cell.sellUsd, 6);
    }
  });

  it.each(SEEDS)('bars equal a direct grouping of trades by second (seed %i)', (seed) => {
    const trades = stream(seed, 20_000);
    const aggregator = new Aggregator(1);
    for (const t of trades) aggregator.push(t);
    const expected = new Map<number, Bar>();
    for (const { ts, price } of trades) {
      const second = Math.floor(ts / 1000) * 1000;
      const bar = expected.get(second);
      if (bar)
        expected.set(second, {
          ...bar,
          high: Math.max(bar.high, price),
          low: Math.min(bar.low, price),
          close: price,
        });
      else expected.set(second, { ts: second, open: price, high: price, low: price, close: price });
    }
    expect(aggregator.drain().bars.sort((a, b) => a.ts - b.ts)).toEqual([...expected.values()]);
  });

  it.each(SEEDS)('cells keep every trade and its volume, by aggressor side (seed %i)', (seed) => {
    const trades = stream(seed, 20_000);
    const aggregator = new Aggregator(1);
    for (const t of trades) aggregator.push(t);
    const { cells } = aggregator.drain();
    expect(cells.reduce((sum, c) => sum + c.trades, 0)).toBe(trades.length);
    expect(cells.reduce((sum, c) => sum + c.buyUsd, 0)).toBeCloseTo(
      usdOf(trades.filter((t) => t.side === 1)),
      2,
    );
    expect(cells.reduce((sum, c) => sum + c.sellUsd, 0)).toBeCloseTo(
      usdOf(trades.filter((t) => t.side === -1)),
      2,
    );
  });

  it.each(SEEDS)('series are the same when the clock advances between trades (seed %i)', (seed) => {
    const trades = stream(seed, 20_000);
    const batch = new SeriesBuilder(50);
    const once = [...trades.flatMap((t) => batch.push(t)), ...batch.advance(Infinity)];

    // Live: the clock moves on at random moments between trades, as the feed's timer does.
    const next = random(seed + 200);
    const live = new SeriesBuilder(50);
    const ticked: Series[] = [];
    trades.forEach((t, i) => {
      ticked.push(...live.push(t));
      const after = trades[i + 1]?.ts ?? t.ts + 1000;
      if (next() < 0.3)
        ticked.push(...live.advance(t.ts + Math.floor(next() * (after - t.ts + 1))));
    });
    ticked.push(...live.advance(Infinity));

    expect(ticked).toEqual(once);
  });

  // Every trade after the first belongs to exactly one series: the first has no price before it.
  it.each(SEEDS)('series keep every trade after the first and its volume (seed %i)', (seed) => {
    const trades = stream(seed, 20_000);
    const builder = new SeriesBuilder(50);
    const series = [...trades.flatMap((t) => builder.push(t)), ...builder.advance(Infinity)];
    expect(series.reduce((sum, s) => sum + s.trades, 0)).toBe(trades.length - 1);
    expect(series.reduce((sum, s) => sum + s.usd, 0)).toBeCloseTo(usdOf(trades.slice(1)), 2);
  });
});

// Twelve ranked passes of up to 11 500 trades for each seed: under 1 s alone, 2 s beside the Feed suites.
describe('no lookahead', { timeout: 15_000 }, () => {
  type Known = Series & { ranks: ReturnType<SeriesRanker['rank']>; label: string | undefined };

  /** Series known before `now`, with ranks and labels, as the feed computes them. */
  function known(trades: Trade[], now: number): Known[] {
    const builder = new SeriesBuilder(50);
    const ranker = new SeriesRanker({ windowMs: 60_000, classBounds: [90, 99] });
    const result: Known[] = [];
    const take = (s: Series) => {
      const ranks = ranker.rank(s.knownTs, sizeBin(s.usd), effectBin(s.effectBps));
      result.push({ ...s, ranks, label: ranks && labelOf(ranks, s.effectBps) });
    };
    for (const t of trades) builder.push(t).forEach(take);
    builder.advance(now).forEach(take);
    return result.filter((s) => s.knownTs < now);
  }

  /** Same series in the same order; on a difference, shows the first differing series. */
  const expectSame = (actual: Known[], expected: Known[]) => {
    const i = actual.findIndex((s, at) => JSON.stringify(s) !== JSON.stringify(expected[at]));
    if (i >= 0) expect(actual[i]).toEqual(expected[i]);
    expect(actual.length).toBe(expected.length);
  };

  const barsOf = (trades: Trade[]) => {
    const aggregator = new Aggregator(1);
    for (const t of trades) aggregator.push(t);
    return aggregator.drain().bars.sort((a, b) => a.ts - b.ts);
  };

  it.each(SEEDS)(
    'series, ranks, labels and aftermath at t ignore trades after t (seed %i)',
    (seed) => {
      const head = stream(seed, 10_000);
      const next = random(seed + 300);
      let labels = 0;
      let retentions = 0;
      let reversals = 0;
      for (let k = 0; k < 4; k++) {
        // A moment inside the stream, not on a second: the bar of its second is still open at t.
        const now =
          head[Math.floor((0.4 + 0.15 * k) * head.length)]!.ts + 1 + Math.floor(next() * 998);
        const before = head.filter((t) => t.ts <= now);
        const tailA = stream(seed + 1000 + k, 3000, now, before.length);
        const tailB = stream(seed + 2000 + k, 3000, now, before.length);

        const alone = known(before, now);
        expectSame(known([...before, ...tailA], now), alone);
        expectSame(known([...before, ...tailB], now), alone);
        labels += alone.filter((s) => s.label).length;

        const barsA = barsOf([...before, ...tailA]);
        const barsB = barsOf([...before, ...tailB]);
        // Every 4th series whose 5 min retention may still depend on time near t.
        for (const s of alone.filter(({ knownTs }, i) => knownTs > now - 310_000 && i % 4 === 0)) {
          const a = aftermath(s, barsA, now);
          expect(aftermath(s, barsB, now)).toEqual(a);
          retentions += a.retention.filter((r) => r !== null).length;
          if (a.revertedTs !== null) reversals++;
        }
      }
      // The checks above are not vacuous: they covered labelled series, known retention and reversals.
      expect(labels).toBeGreaterThan(0);
      expect(retentions).toBeGreaterThan(100);
      expect(reversals).toBeGreaterThan(0);
    },
  );
});
