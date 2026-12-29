import { expect, it } from 'vitest';
import type { Market } from '../../api';
import { DEFAULT_FILTERS } from './constants';
import {
  chosenKey,
  minUsdOf,
  parseFilters,
  parseMinSize,
  reactionOf,
  reactionOptions,
  smallestReaction,
  stepOf,
  stepOptions,
  toLocalInput,
} from './helpers';

const market = (id: number, exchange: string, base: string, steps: number[]) =>
  ({ id, exchange, base, steps }) as Market;
const btc = market(0, 'Binance', 'BTC', [10, 20, 50, 100, 200]);
const eth = market(1, 'Binance', 'ETH', [0.5, 1, 2, 5, 10]);
const markets = [btc, eth];
const ethView = { base: 'ETH', hidden: ['Bybit'], chosen: { 'Binance:ETH': 1 } };
const firstView = { base: 'BTC', hidden: [], chosen: {} };
const viewOf = (saved: object) => parseFilters(JSON.stringify(saved), markets).view;

it('keeps valid saved filters and replaces the rest', () => {
  const saved = {
    ...DEFAULT_FILTERS,
    view: ethView,
    period: { name: 'custom', from: 1, to: 2 },
    markets: { 1: { step: 5, minUsd: 250_000 } },
    labels: false,
  };
  expect(parseFilters(JSON.stringify(saved), markets)).toEqual(saved);
  const broken = {
    view: { base: 3, hidden: ['OKX', 3], chosen: { a: 1, b: 'x' } },
    xBps: 'x',
    period: '24h',
    markets: 3,
    labels: 'no',
  };
  expect(parseFilters(JSON.stringify(broken), markets)).toEqual({
    ...DEFAULT_FILTERS,
    view: { base: 'BTC', hidden: ['OKX'], chosen: { a: 1 } },
  });
  // Labels are off unless the user turned them on
  const withoutLabels: Partial<typeof saved> = { ...saved };
  delete withoutLabels.labels;
  expect(parseFilters(JSON.stringify(withoutLabels), markets).labels).toBe(false);
  expect(parseFilters(JSON.stringify({ ...saved, labels: true }), markets).labels).toBe(true);
  for (const text of [null, 'null', '{', '[]'])
    expect(parseFilters(text, markets)).toEqual({ ...DEFAULT_FILTERS, view: firstView });
});

it('remembers that the levels follow the price, off for filters saved without it', () => {
  const follows = (saved: object) => parseFilters(JSON.stringify(saved), markets).followPrice;
  expect(follows({ view: ethView, rangePct: 1 })).toBe(false);
  expect(follows({ view: ethView, followPrice: true })).toBe(true);
  expect(follows({ view: ethView, followPrice: false })).toBe(false);
  expect(follows({ view: ethView, followPrice: 'yes' })).toBe(false);
});

it('has no coin while nothing is recorded, and then takes the first one recorded', () => {
  const view = { base: '', hidden: [], chosen: {} };
  const filters = parseFilters(null, []);
  expect(filters).toEqual({ ...DEFAULT_FILTERS, view });
  expect(parseFilters(JSON.stringify(filters), markets).view).toEqual({ ...view, base: 'BTC' });
  // A coin the user chose stays, recorded or not.
  expect(parseFilters(JSON.stringify({ view: ethView }), []).view).toEqual(ethView);
});

it('converts filters saved for one market into the view of its coin', () => {
  const old = {
    market: 1,
    step: 5,
    minUsd: 9000,
    others: { 0: { step: 100, minUsd: 0 } },
    xBps: 40,
  };
  expect(parseFilters(JSON.stringify(old), markets)).toEqual({
    ...DEFAULT_FILTERS,
    view: { base: 'ETH', hidden: [], chosen: { 'Binance:ETH': 1 } },
    markets: { 0: { step: 100, minUsd: 0 }, 1: { step: 5, minUsd: 9000 } },
    xBps: 40,
  });
  const stopped = parseFilters(JSON.stringify({ ...old, market: 7 }), markets);
  expect(stopped.view).toEqual(firstView);
  expect(stopped.markets).toEqual(old.others);
  expect(viewOf({ market: 2 })).toEqual(firstView);
});

it('keeps the coin, the hidden columns and the tickers of a USD-M view saved with its type', () => {
  expect(
    viewOf({
      view: { type: 'usdm', base: 'ETH', hidden: ['Bybit'], chosen: { 'Binance:usdm:ETH': 1 } },
    }),
  ).toEqual(ethView);
  // Not recorded, and it says so: the coin is not exchanged for another one.
  expect(viewOf({ view: { type: 'usdm', base: 'PEPE' } })).toEqual({ ...firstView, base: 'PEPE' });
  expect(viewOf({ view: { type: 'usdm', base: '', hidden: ['OKX'] } })).toEqual({
    ...firstView,
    hidden: ['OKX'],
  });
});

it('never lets a chosen spot or COIN-M ticker take the place of a USD-M one', () => {
  const chosenOf = (chosen: object) =>
    viewOf({ view: { type: 'usdm', base: 'BTC', hidden: [], chosen } }).chosen;
  expect(chosenOf({ 'Binance:spot:BTC': 7, 'Binance:usdm:BTC': 0 })).toEqual({ 'Binance:BTC': 0 });
  expect(chosenOf({ 'Binance:usdm:BTC': 0, 'Binance:spot:BTC': 7 })).toEqual({ 'Binance:BTC': 0 });
  expect(chosenOf({ 'Binance:coinm:BTC': 7, 'Binance:BTC': 8, 'OKX:usdm:BTC': 'x' })).toEqual({});
  // A name may hold a colon itself.
  expect(chosenOf({ 'Hyperliquid:usdm:xyz:TSLA': 5 })).toEqual({ 'Hyperliquid:xyz:TSLA': 5 });
});

it('forgets a saved view of another market type whole, and keeps the other filters', () => {
  const others = {
    ...DEFAULT_FILTERS,
    period: { name: '4h' },
    labels: true,
    markets: { 1: { step: 5 } },
  };
  for (const type of ['spot', 'coinm', 'margin', null]) {
    const view = { type, base: 'ETH', hidden: ['Bybit'], chosen: { 'Binance:usdm:ETH': 1 } };
    const json = JSON.stringify({ ...others, view });
    expect(parseFilters(json, markets)).toEqual({ ...others, view: firstView });
    expect(parseFilters(json, []).view).toEqual({ ...firstView, base: '' });
  }
});

it('reads back what it has made of an old view', () => {
  const chosen = { 'Binance:usdm:ETH': 1 };
  const read = viewOf({ view: { type: 'usdm', base: 'ETH', hidden: ['Bybit'], chosen } });
  expect(read).toEqual(ethView);
  expect(viewOf({ view: read })).toEqual(ethView);
});

it('offers the steps all shown markets have', () => {
  const bybit = market(2, 'Bybit', 'BTC', [20, 50, 100, 200, 500]);
  const hyper = market(3, 'Hyperliquid', 'BTC', [1, 2, 5, 10, 20]);
  expect(stepOptions([btc, bybit])).toEqual([20, 50, 100, 200]);
  expect(stepOptions([btc, bybit, hyper])).toEqual([20]);
  expect(stepOptions([eth, bybit])).toEqual(eth.steps);
  expect(stepOptions([])).toEqual([]);
});

it('keeps the remembered step and size when they are valid', () => {
  expect(stepOf([20, 50, 100, 200], { step: 200 })).toBe(200);
  expect(stepOf([20, 50, 100, 200], { step: 10 })).toBe(100);
  expect(stepOf([20], undefined)).toBe(20);
  expect(
    [{ minUsd: 5 }, { minUsd: -1 }, { minUsd: '5' }, undefined].map((saved) =>
      minUsdOf(saved as never),
    ),
  ).toEqual([5, 0, 0, 0]);
});

// docs/spec.md, Levels: X is at least one step. At $50 000, 10 bps is $50, 20 is $100, 40 is $200 and 80 is $400.
it('offers only the reaction sizes of at least one step', () => {
  const offered = (step: number) => reactionOptions(smallestReaction(step, 50_000), 20);
  expect(offered(10)).toEqual([10, 20, 40, 80]);
  expect(offered(50)).toEqual([10, 20, 40, 80]); // exactly one step
  expect(offered(51)).toEqual([20, 40, 80]);
  expect(offered(200)).toEqual([40, 80]);
  expect(offered(400)).toEqual([80]);
  expect(offered(401)).toEqual([0]); // shown as "1 step"
});

it('uses the smallest size offered while the remembered one is too small, and the remembered one again after', () => {
  const used = (step: number, saved: number) =>
    reactionOf(reactionOptions(smallestReaction(step, 50_000), saved), saved);
  expect([10, 200, 500, 10].map((step) => used(step, 10))).toEqual([10, 40, 0, 10]);
  expect([10, 200, 500, 10].map((step) => used(step, 80))).toEqual([80, 80, 0, 80]);
  expect(reactionOptions(undefined, 20)).toEqual([20]); // nothing else to choose before the price is known
});

// A step of $50 is 10 bps at $50 000. The size of 10 bps goes at once below that price and returns 1% above it.
it('does not switch the size back and forth while the price moves around the limit', () => {
  let last: number | null = null;
  const seen = [50_000, 49_999, 50_001, 50_499, 50_501, 50_001, 49_999].map((price) => {
    last = smallestReaction(50, price, last);
    return last;
  });
  expect(seen).toEqual([10, 20, 20, 20, 10, 10, 20]);
  // The same above every size: $400 is 80 bps at $50 000
  expect(smallestReaction(400, 50_001, Infinity)).toBe(Infinity);
  expect(smallestReaction(400, 50_501, Infinity)).toBe(80);
});

// useReaction asks again with its own answer while drawing: another answer to the same price would never end.
it('gives the same size when asked again with its own answer', () => {
  const steps = [10, 50, 51, 200, 400, 401];
  const known = [null, 10, 20, 40, 80, Infinity];
  for (const step of steps)
    for (const price of [null, 49_999, 50_000, 50_400, 50_501])
      for (const previous of known) {
        const answer = smallestReaction(step, price, previous);
        expect(smallestReaction(step, price, answer)).toBe(answer);
      }
});

// 20 bps of $100 500 is $201, over the step of $200, but by less than the margin of 1%.
it('offers one step while no price is known, and then every size that fits without a margin', () => {
  const follow = (step: number, prices: (number | null)[]) => {
    let last: number | null = null;
    return prices.map((price) => {
      last = smallestReaction(step, price, last);
      return reactionOf(reactionOptions(last, 20), 20);
    });
  };
  expect(follow(200, [null, 100_500])).toEqual([0, 20]);
  // A price lost later keeps the last limit, and the margin of a size that became too small.
  expect(follow(200, [99_900, null, 100_500, 101_001])).toEqual([40, 40, 40, 20]);
  // 80 bps is under the step of $900 at $100 000 ("1 step") and returns with the margin, from $113 625.
  expect(follow(900, [100_000, null, 113_000, 113_700])).toEqual([0, 0, 0, 80]);
});

it('reads the minimum size', () => {
  expect(['250', ' 1,5 ', '', '0', 'abc', '-5'].map(parseMinSize)).toEqual([
    250_000,
    1500,
    0,
    0,
    undefined,
    undefined,
  ]);
});

it('keys the chosen ticker by exchange and coin', () => {
  expect(chosenKey(btc)).toBe('Binance:BTC');
  expect(chosenKey({ exchange: 'Bybit', base: 'ETH' })).toBe('Bybit:ETH');
});

it('shows a time in the local zone of the machine, whatever it is', () => {
  // Built from local fields, so the expectation holds in any zone, in winter and in summer time.
  for (const [year, month, day, hours, minutes] of [
    [2025, 0, 15, 3, 7],
    [2025, 6, 15, 23, 59],
  ] as const) {
    const ts = new Date(year, month, day, hours, minutes, 42).getTime();
    const pad = (value: number) => String(value).padStart(2, '0');
    const expected = `${year}-${pad(month + 1)}-${pad(day)}T${pad(hours)}:${pad(minutes)}`;
    expect(toLocalInput(ts)).toBe(expected);
  }
});
