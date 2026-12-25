/** Aggressor side: 1 buy, -1 sell. */
export type Side = 1 | -1;

export interface Trade {
  /** Unique within a market. Its form depends on the exchange. */
  id: number | string;
  ts: number;
  price: number;
  qty: number;
  side: Side;
}

/** A price at a moment: a trade or a point of a bar. */
export type Tick = Pick<Trade, 'ts' | 'price'>;

export interface Series {
  side: Side;
  startTs: number;
  lastTs: number;
  knownTs: number;
  priceBefore: number;
  lastPrice: number;
  usd: number;
  trades: number;
  effectBps: number;
}
