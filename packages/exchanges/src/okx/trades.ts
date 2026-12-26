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

const HEADER = 'instrument_name,';
const decoder = new TextDecoder('latin1');

/** Coins in one contract. Every OKX swap has a contract size. */
export function contractOf({ symbol, contractSize }: Instrument): number {
  if (contractSize === null) throw new Error(`OKX ${symbol} has no contract size`);
  return contractSize;
}

/**
 * The same fields in every source. Sizes are in contracts, side is the taker's.
 * Trades with source 1 (enhanced liquidity orders) are ordinary trades.
 */
function toTrade(
  id: string,
  ts: string,
  px: string,
  sz: string,
  side: string,
  contract: number,
): SequentialTrade {
  return {
    id: Number(id),
    ts: Number(ts),
    price: Number(px),
    qty: Number(sz) * contract,
    side: side === 'buy' ? 1 : -1,
  };
}

export const parseTrade = ({ tradeId, ts, px, sz, side }: RawTrade, contract: number) =>
  toTrade(tradeId, ts, px, sz, side, contract);

/**
 * Whole lines of a daily archive, oldest first: instrument_name,trade_id,side,price,size,created_time,source. The
 * first part of a day starts with this header.
 */
export function* parseArchive(lines: Uint8Array, contract: number): Generator<SequentialTrade> {
  const csv = decoder.decode(lines);
  const start = csv.startsWith(HEADER) ? csv.indexOf('\n') + 1 : 0;
  for (let at = start; at < csv.length;) {
    const end = csv.indexOf('\n', at);
    const lineEnd = end < 0 ? csv.length : end;
    const [, id, side, px, sz, ts] = csv.slice(at, lineEnd).split(',');
    at = lineEnd + 1;
    yield toTrade(id!, ts!, px!, sz!, side!, contract);
  }
}
