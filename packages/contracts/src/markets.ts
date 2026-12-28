export const MARKET_TYPES = ['spot', 'usdm', 'coinm'] as const;
/** Spot, futures settled in dollars, futures settled in the coin. */
export type MarketType = (typeof MARKET_TYPES)[number];

/** One type of market on one exchange. GET /api/venues */
export interface Venue {
  exchange: string;
  type: MarketType;
}

/** What has to be known about a ticker to read its trades. */
export interface Instrument {
  symbol: string;
  /** Size of one contract in the exchange's own unit, null when trade sizes are in coins. Only its connector reads it. */
  contractSize: number | null;
}

/** A ticker offered by an exchange. GET /api/tickers */
export type Ticker = Instrument & {
  /**
   * The priced unit of the coin, with any multiplier prefix: BTC for BTCUSDT and BTCUSD_PERP, 1000PEPE on Binance
   * and Bybit, kPEPE on Hyperliquid normalized to 1000PEPE by its connector, PEPE on OKX. The same base means the
   * same priced unit on every exchange, but not always the same asset: a name can be another one, so prices are
   * compared too.
   */
  base: string;
  tickSize: number;
  price: number;
  volumeUsd: number;
  /** Told by Binance futures only: false for stocks, indices and commodities. Absent where the exchange does not say. */
  isCrypto?: boolean;
};

/** A recorded ticker. GET /api/markets */
export type Market = Instrument & {
  id: number;
  exchange: string;
  type: MarketType;
  /** See Ticker.base. */
  base: string;
  /** A price here is the exchange's price times this; 1 unless the exchange counts the coin in another unit than Binance. */
  scale: number;
  tickSize: number;
  /** Base level step and the steps offered by the interface, all multiples of it. */
  baseStep: number;
  steps: number[];
};
