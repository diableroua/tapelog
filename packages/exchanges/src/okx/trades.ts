import type { Instrument } from '@tapelog/contracts';
import type { SequentialTrade } from '../sequential/loadHole.ts';

/** A trade of the stream and of REST. */
export interface RawTrade {
  tradeId: string;
  px: string;
  sz: string;
  side: string;
  ts: string;
}

/** Coins in one contract. Every OKX swap has a contract size. */
export function contractOf({ symbol, contractSize }: Instrument): number {
  if (contractSize === null) throw new Error(`OKX ${symbol} has no contract size`);
  return contractSize;
}

/**
 * Sizes are in contracts, side is the taker's. Trades with source 1 (enhanced liquidity orders) are ordinary trades.
 */
export const parseTrade = (
  { tradeId, ts, px, sz, side }: RawTrade,
  contract: number,
): SequentialTrade => ({
  id: Number(tradeId),
  ts: Number(ts),
  price: Number(px),
  qty: Number(sz) * contract,
  side: side === 'buy' ? 1 : -1,
});
