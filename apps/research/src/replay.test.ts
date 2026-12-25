import type { Trade } from '@tapelog/core';
import { beforeEach, expect, it, vi } from 'vitest';

/** Archives by UTC day, each a list of batches; a missing day has not been published. */
const archives = vi.hoisted(() => new Map<string, Trade[][]>());
const asked = vi.hoisted(() => [] as string[]);

// No network: the archives come from this map, not from Binance.
vi.mock('@tapelog/exchanges', () => ({
  BinanceExchange: class {
    async readDay(_instrument: unknown, day: string) {
      asked.push(day);
      const batches = archives.get(day);
      if (!batches) return undefined;
      return (async function* () {
        yield* batches;
      })();
    }
  },
}));

const { replay } = await import('./replay.ts');

const trade = (id: number): Trade => ({ id, ts: 0, price: 1, qty: 1, side: 1 });
const DAY_MS = 86_400_000;
const JAN_1 = Date.UTC(2026, 0, 1);

beforeEach(() => {
  archives.clear();
  asked.length = 0;
});

it('passes every trade of the days in [from, end) in order, and none of the end day', async () => {
  archives.set('2026-01-01', [[trade(1), trade(2)], [trade(3)]]);
  archives.set('2026-01-02', [[trade(4), trade(5)]]);
  archives.set('2026-01-03', [[trade(6)]]);
  const seen: number[] = [];
  const result = await replay('BTCUSDT', JAN_1, JAN_1 + 2 * DAY_MS, (t) => seen.push(Number(t.id)));
  expect(seen).toEqual([1, 2, 3, 4, 5]);
  expect(result).toEqual({ trades: 5, missing: 0 });
  expect(asked).toEqual(['2026-01-01', '2026-01-02']); // a day outside the period is not downloaded
});

it('counts the ids skipped between trades, within a day and across days', async () => {
  // Ids 3 and 4 are missing in the first day, 6 and 7 between the days: 4 in all.
  archives.set('2026-01-01', [[trade(1), trade(2), trade(5)]]);
  archives.set('2026-01-02', [[trade(8), trade(9)]]);
  const result = await replay('BTCUSDT', JAN_1, JAN_1 + 2 * DAY_MS, () => {});
  expect(result).toEqual({ trades: 5, missing: 4 });
});

it('stops with the day and ticker when an archive is missing, instead of treating the day as empty', async () => {
  archives.set('2026-01-01', [[trade(1)]]);
  await expect(replay('ETHUSDT', JAN_1, JAN_1 + 2 * DAY_MS, () => {})).rejects.toThrow(
    'No archive for ETHUSDT 2026-01-02',
  );
});
