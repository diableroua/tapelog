import type { Ticker } from '@tapelog/contracts';

export interface RawInstrument {
  symbol: string;
  contractType: string;
  status: string;
  /** With the multiplier prefix: 1000BONK for 1000BONKUSDT. */
  baseCoin: string;
  quoteCoin: string;
  /** When trading started, ms as text. */
  launchTime: string;
  /** A number as text with trailing zeros, such as "0.10". */
  priceFilter: { tickSize: string };
}
/** turnover24h is the volume in USDT. */
export interface RawTicker {
  symbol: string;
  lastPrice: string;
  turnover24h: string;
}

const isOffered = ({ contractType, quoteCoin, status }: RawInstrument) =>
  contractType === 'LinearPerpetual' && quoteCoin === 'USDT' && status === 'Trading';

/** Trading perpetuals settled in USDT, the most traded first. Sizes are in coins. */
export function toTickers(instruments: RawInstrument[], tickers: RawTicker[]): Ticker[] {
  const bySymbol = new Map(tickers.map((ticker) => [ticker.symbol, ticker]));
  return instruments
    .filter(isOffered)
    .flatMap(({ symbol, baseCoin, priceFilter }) => {
      const ticker = bySymbol.get(symbol);
      const price = Number(ticker?.lastPrice);
      if (!ticker || !(price > 0)) return [];
      const tickSize = Number(priceFilter.tickSize);
      return [
        {
          symbol,
          base: baseCoin,
          contractSize: null,
          tickSize,
          price,
          volumeUsd: Number(ticker.turnover24h),
        },
      ];
    })
    .sort((a, b) => b.volumeUsd - a.volumeUsd);
}
