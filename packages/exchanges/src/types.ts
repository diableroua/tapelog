import type { Instrument, MarketType, Ticker } from '@tapelog/contracts';
import type { Trade } from '@tapelog/core';

/** A ticker that trades now. What the answer of the exchange did not tell is null: unknown, neither zero nor delisted. */
export type ListedTicker = Omit<Ticker, 'tickSize' | 'price' | 'volumeUsd'> & {
  tickSize: number | null;
  price: number | null;
  volumeUsd: number | null;
};

export type TradePoint = Pick<Trade, 'id' | 'ts'>;

/** Missing trades between two stored ones. */
export interface Hole {
  /** The last trade before the hole. */
  after: TradePoint;
  /** The first trade after the hole. */
  before: TradePoint;
}

export interface StreamHandlers {
  /**
   * isNext is true when no trade was missed since the previous one. Duplicates are not passed on.
   * - Consecutive ids (Binance, OKX): the trade's id is the previous id + 1.
   * - Unordered ids (Bybit, Hyperliquid): the trade came on the same connection as the previous one,
   *   so the first trade of every new connection is not next.
   */
  onTrade: (trade: Trade, isNext: boolean) => void;
  /**
   * Trades between two passed trades turned out to be missing, though the later one was passed as next. Only
   * connectors with unordered ids call it: when a list of latest trades has trades that never came, or a trade
   * comes late on the same connection. Called once for each later trade.
   */
  onMissed: (after: TradePoint, before: TradePoint) => void;
  onState: (isConnected: boolean) => void;
}

/**
 * Everything the terminal needs from one type of market on an exchange. Only the connector knows addresses,
 * limits, message formats, units of size and how trade ids show that something is missing.
 */
export interface Exchange {
  readonly name: string;
  readonly type: MarketType;
  /**
   * Tickers that trade now, quoted in dollars or dollar stablecoins, the most traded first. One without a price is
   * listed too: left out, it would count as delisted.
   */
  listTickers(): Promise<ListedTicker[]>;
  /**
   * Keeps a live stream open until the returned function is called. `after` is the last stored trade: the stream
   * must not pass it or the ones before it again, and passes the first new trade as next only when it is certain
   * that nothing was missed since `after` (consecutive ids, or a list of latest trades that reaches back past it).
   */
  openStream(instrument: Instrument, handlers: StreamHandlers, after?: TradePoint): () => void;
  /**
   * All trades of the hole in order, in batches. Throws when any of them cannot be loaded: a HistoryLimit when the
   * exchange does not offer them by its own rules, any other error when something failed.
   */
  loadHole(instrument: Instrument, hole: Hole): AsyncIterable<Trade[]>;
}
