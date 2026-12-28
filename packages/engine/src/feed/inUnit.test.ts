import type { Instrument } from '@tapelog/contracts';
import type { Trade } from '@tapelog/core';
import { HistoryLimit, type Exchange, type Hole, type StreamHandlers } from '@tapelog/exchanges';
import { expect, it, vi } from 'vitest';
import { inUnit } from './inUnit.ts';

const PEPE: Instrument = { symbol: 'PEPE-USDT-SWAP', contractSize: 10_000_000 };
const HOLE: Hole = { after: { id: 'a', ts: 1000 }, before: { id: 'b', ts: 9000 } };
const trade: Trade = { id: 'x', ts: 2000, price: 0.0000037161, qty: 2_000_000, side: -1 };
/** The same trade counted in thousands of coins. */
const inThousands: Trade = { id: 'x', ts: 2000, price: 0.0037161, qty: 2000, side: -1 };

function fakeExchange(batches: Trade[][] = [], error?: Error) {
  const closeStream = vi.fn();
  return {
    closeStream,
    name: 'OKX',
    type: 'usdm' as const,
    listTickers: vi.fn(async () => []),
    openStream: vi.fn<Exchange['openStream']>(() => closeStream),
    loadHole: vi.fn<Exchange['loadHole']>(async function* () {
      yield* batches;
      if (error) throw error;
    }),
  };
}

const makeHandlers = () => ({
  onTrade: vi.fn<StreamHandlers['onTrade']>(),
  onMissed: vi.fn<StreamHandlers['onMissed']>(),
  onState: vi.fn<StreamHandlers['onState']>(),
});

async function collect(batches: AsyncIterable<Trade[]>) {
  const result: Trade[][] = [];
  for await (const batch of batches) result.push(batch);
  return result;
}

it('gives live trades in the unit, the rest of them unchanged', () => {
  const exchange = fakeExchange();
  const handlers = makeHandlers();
  inUnit(exchange, 1000).openStream(PEPE, handlers);
  const inner = exchange.openStream.mock.calls[0]![1];
  inner.onTrade(trade, true);
  inner.onTrade({ ...trade, id: 7, side: 1 }, false);
  expect(handlers.onTrade.mock.calls).toEqual([
    [inThousands, true],
    [{ ...inThousands, id: 7, side: 1 }, false],
  ]);
});

it('gives the trades of a hole in the unit, in the same batches', async () => {
  const exchange = fakeExchange([[trade, { ...trade, id: 'y' }], [{ ...trade, id: 'z' }]]);
  expect(await collect(inUnit(exchange, 1000).loadHole(PEPE, HOLE))).toEqual([
    [inThousands, { ...inThousands, id: 'y' }],
    [{ ...inThousands, id: 'z' }],
  ]);
  expect(exchange.loadHole.mock.calls).toEqual([[PEPE, HOLE]]);
});

it('converts into a smaller unit too', () => {
  const exchange = fakeExchange();
  const handlers = makeHandlers();
  inUnit(exchange, 0.001).openStream(PEPE, handlers);
  exchange.openStream.mock.calls[0]![1].onTrade({ ...trade, price: 0.5, qty: 10 }, true);
  expect(handlers.onTrade.mock.calls).toEqual([[{ ...trade, price: 0.0005, qty: 10_000 }, true]]);
});

it('rounds away the errors of the conversion', () => {
  const exchange = fakeExchange();
  const { onTrade, ...rest } = makeHandlers();
  inUnit(exchange, 1000).openStream(PEPE, { ...rest, onTrade });
  inUnit(exchange, 0.001).openStream(PEPE, { ...rest, onTrade });
  const [up, down] = exchange.openStream.mock.calls.map(([, inner]) => inner);
  // Unrounded, 0.0000037162 * 1000 is 0.0037162000000000002 and 0.7 / 0.001 is 699.9999999999999.
  up!.onTrade({ ...trade, price: 0.0000037162 }, true);
  down!.onTrade({ ...trade, price: 0.5, qty: 0.7 }, true);
  expect(onTrade.mock.calls).toEqual([
    [{ ...inThousands, price: 0.0037162 }, true],
    [{ ...trade, price: 0.0005, qty: 700 }, true],
  ]);
});

it('passes a limit of the history as the same object, after the batches before it', async () => {
  const limit = new HistoryLimit('Trades only since 12:00', { limit: 'only the latest trades' });
  const exchange = fakeExchange([[trade]], limit);
  const batches = inUnit(exchange, 1000).loadHole(PEPE, HOLE)[Symbol.asyncIterator]();
  expect(await batches.next()).toEqual({ done: false, value: [inThousands] });
  // Caught by hand: a matcher of errors would also accept a copy.
  const error = await batches.next().catch((reason: unknown) => reason);
  expect(error).toBe(limit);
});

it('passes everything but the trades as it is', async () => {
  const exchange = fakeExchange();
  const handlers = makeHandlers();
  const converted = inUnit(exchange, 1000);
  expect([converted.name, converted.type]).toEqual(['OKX', 'usdm']);
  expect(converted.listTickers()).toBe(exchange.listTickers.mock.results[0]!.value);

  const close = converted.openStream(PEPE, handlers, HOLE.after);
  const [instrument, inner, after] = exchange.openStream.mock.calls[0]!;
  expect(instrument).toBe(PEPE);
  expect(after).toBe(HOLE.after);
  inner.onMissed(HOLE.after, HOLE.before);
  expect(handlers.onMissed.mock.calls).toEqual([[HOLE.after, HOLE.before]]);
  inner.onState(true);
  inner.onState(false);
  expect(handlers.onState.mock.calls).toEqual([[true], [false]]);
  expect(exchange.closeStream).not.toHaveBeenCalled();
  close();
  expect(exchange.closeStream).toHaveBeenCalledTimes(1);
});

it('returns the exchange itself when the unit is the same', () => {
  const exchange = fakeExchange();
  expect(inUnit(exchange, 1)).toBe(exchange);
});
