import type { Side, Trade } from '@tapelog/core';

type RawSide = 'Buy' | 'Sell';

/** A trade in the stream. S is the taker side, v the size in coins, T the time in ms. */
export interface RawStreamTrade {
  T: number;
  S: RawSide;
  v: string;
  p: string;
  i: string;
}

/** A trade of REST recent-trade, the same trade as in the stream under other names. */
export interface RawRestTrade {
  execId: string;
  time: string;
  side: RawSide;
  size: string;
  price: string;
}

/** Every side in Bybit data is the taker's. */
export const sideOf = (side: string): Side => (side === 'Buy' ? 1 : -1);

/**
 * The trades of a stream message in their order. Block (BT) and RPI trades are ordinary trades: the archive has no
 * BT column, so history could not drop them, and history and live data must give the same result.
 */
export const streamTrades = (data: RawStreamTrade[]): Trade[] =>
  data.map(({ T, S, v, p, i }) => ({
    id: i,
    ts: T,
    price: Number(p),
    qty: Number(v),
    side: sideOf(S),
  }));

/** REST lists the newest trade first. Reversed, trades of one millisecond are in the order of the stream. */
export const restTrades = (list: RawRestTrade[]): Trade[] =>
  list
    .map(({ execId, time, side, size, price }) => ({
      id: execId,
      ts: Number(time),
      price: Number(price),
      qty: Number(size),
      side: sideOf(side),
    }))
    .reverse();
