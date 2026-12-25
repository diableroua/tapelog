import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settle } from '../testing/fakeTime.ts';
import { asPrinted, coinsOf, minuteOf, readMinute } from '../testing/minuteOracle.ts';
import type { SequentialTrade } from '../sequential/loadHole.ts';
import { OkxRest } from './rest.ts';
import type { RawTrade } from './trades.ts';

type Candle = [string, string, string, string, string, string, string, string, string];

/**
 * BTC-USDT-SWAP, 2026-12-23 09:56 UTC, the quietest closed minute of the hour before 10:24 UTC, from
 * /market/history-trades, newest first; the candle from /market/history-candles. `before` is the trade before it.
 */
const { head, rows } = readMinute<
  { minute: number; ctVal: string; candle: Candle; before: RawTrade },
  RawTrade
>(new URL('fixtures/minute-BTC-USDT-SWAP.jsonl', import.meta.url));
const [, open, high, low, close, , volCcy, volCcyQuote] = head.candle;

beforeEach(() => {
  vi.useFakeTimers({ now: head.minute + 3_600_000 });
  // history-trades with type=1: the 100 trades below `after`, newest first; past the newest, the newest ones.
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const after = Number(new URL(url).searchParams.get('after'));
      const data = rows.filter((row) => Number(row.tradeId) < after).slice(0, 100);
      return Response.json({ code: '0', msg: '', data });
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The trades of the minute, loaded through the connector's REST from the trade after `before`. */
async function load() {
  const rest = new OkxRest();
  const lastId = Number(rows[0]!.tradeId);
  const trades: SequentialTrade[] = [];
  for (let from = Number(head.before.tradeId) + 1; from <= lastId; from = trades.at(-1)!.id + 1)
    trades.push(...(await settle(rest.tradesFrom('BTC-USDT-SWAP', Number(head.ctVal), from))));
  return trades;
}

it('gives the volume in coins and dollars and the prices of the 1-minute candle of a recorded minute', async () => {
  const trades = await load();
  // Ids are consecutive (docs/exchanges.md), so the minute is whole from the trade after `before`.
  expect(trades.map((trade) => trade.id)).toEqual(
    rows.map((_, i) => Number(head.before.tradeId) + 1 + i),
  );
  const minute = minuteOf(trades, head.minute);
  expect(minute.trades).toBe(rows.length);
  // Sizes are in contracts of ctVal coins; volCcy is in coins, volCcyQuote in USDT (docs/exchanges.md).
  expect(asPrinted(coinsOf(trades, head.minute).all, volCcy)).toBe(Number(volCcy));
  expect(asPrinted(minute.buyUsd + minute.sellUsd, volCcyQuote)).toBe(Number(volCcyQuote));
  expect(minute.prices).toEqual([open, high, low, close].map(Number));
});
