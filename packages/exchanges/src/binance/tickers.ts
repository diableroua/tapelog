import type { Ticker } from '@tapelog/contracts';

/** Level volume and series sizes are in dollars, so only dollars and dollar stablecoins are offered. */
const DOLLARS = new Set(['USD', 'USDT', 'USDC', 'FDUSD', 'USD1']);

export interface RawSymbol {
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  /** Coin-settled futures call it contractStatus. */
  status?: string;
  contractStatus?: string;
  contractType?: string;
  /** What a futures contract is of: COIN for crypto, else a stock, index, commodity and so on. */
  underlyingType?: string;
  contractSize?: number;
  filters: { filterType: string; tickSize?: string }[];
}
/** For coin-settled futures volume is in contracts, and there is no quoteVolume. */
export interface RawStats {
  symbol: string;
  lastPrice: string;
  volume: string;
  quoteVolume?: string;
}

/** Binance publishes no archives for the next quarter of coin-settled futures, so their history cannot be loaded. */
const hasHistory = ({ contractSize, contractType }: RawSymbol) =>
  contractSize === undefined || contractType !== 'NEXT_QUARTER';

export function toTickers(symbols: RawSymbol[], stats: RawStats[]): Ticker[] {
  const statsOf = new Map(stats.map((item) => [item.symbol, item]));
  return symbols
    .filter(
      (item) => (item.status ?? item.contractStatus) === 'TRADING' && DOLLARS.has(item.quoteAsset),
    )
    .filter(hasHistory)
    .map(({ symbol, baseAsset, contractSize, underlyingType, filters }) => {
      const { lastPrice, volume, quoteVolume } = statsOf.get(symbol) ?? {};
      return {
        symbol,
        base: baseAsset,
        contractSize: contractSize ?? null,
        tickSize: Number(filters.find((filter) => filter.filterType === 'PRICE_FILTER')?.tickSize),
        price: Number(lastPrice ?? 0),
        volumeUsd: contractSize ? contractSize * Number(volume ?? 0) : Number(quoteVolume ?? 0),
        ...(underlyingType !== undefined && { isCrypto: underlyingType === 'COIN' }),
      };
    })
    .filter(({ price, tickSize }) => price > 0 && tickSize > 0)
    .sort((a, b) => b.volumeUsd - a.volumeUsd);
}
