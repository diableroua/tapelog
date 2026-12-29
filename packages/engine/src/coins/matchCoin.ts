import type { Ticker } from '@tapelog/contracts';

/** `1M`, or 1000 and larger powers of ten, before the name of the coin. */
const MULTIPLIED = /^(1M|10{3,})([\p{L}\p{N}]+)$/u;

/** A price of one coin on two exchanges differs at most this much; further apart it is another asset. */
const MAX_PRICE_RATIO = 1.5;

/** A base as the number of coins it prices and their name: 1000PEPE is 1000 of PEPE. */
export function splitBase(base: string): { multiplier: number; coin: string } {
  const [, prefix, coin] = MULTIPLIED.exec(base) ?? [];
  if (prefix === undefined || coin === undefined) return { multiplier: 1, coin: base };
  return { multiplier: prefix === '1M' ? 1_000_000 : Number(prefix), coin };
}

/** What a price of the ticker is multiplied by to be a price of `base`; undefined when it is another coin. */
export function scaleTo(base: string, ticker: Pick<Ticker, 'base'>): number | undefined {
  const wanted = splitBase(base);
  const offered = splitBase(ticker.base);
  return wanted.coin === offered.coin ? wanted.multiplier / offered.multiplier : undefined;
}

/** Whether two prices in the same unit can be of the same asset. */
export function isSamePrice(price: number, reference: number): boolean {
  const ratio = Math.max(price, reference) / Math.min(price, reference);
  // Rounded so that 2.1 / 1.4 is 1.5, not 1.5000000000000002.
  return Number(ratio.toPrecision(12)) <= MAX_PRICE_RATIO;
}
