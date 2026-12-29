import { readNumber, readPositive } from '../readNumber.ts';
import type { ListedTicker } from '../types.ts';

/** Level volume and series sizes are in dollars, so only dollars and dollar stablecoins are offered. */
const DOLLARS = new Set(['USD', 'USDT', 'USDC', 'FDUSD', 'USD1']);

export interface RawSymbol {
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  status: string;
  /** What a futures contract is of: COIN for crypto, else a stock, index, commodity and so on. */
  underlyingType?: string;
  filters: { filterType: string; tickSize?: string }[];
}

export interface RawStats {
  symbol: string;
  lastPrice: string;
  quoteVolume: string;
}

export function toTickers(symbols: RawSymbol[], stats: RawStats[]): ListedTicker[] {
  const statsOf = new Map(stats.map((item) => [item.symbol, item]));
  return symbols
    .filter(({ status, quoteAsset }) => status === 'TRADING' && DOLLARS.has(quoteAsset))
    .map(({ symbol, baseAsset, underlyingType, filters }) => {
      const { lastPrice, quoteVolume } = statsOf.get(symbol) ?? {};
      return {
        symbol,
        base: baseAsset,
        contractSize: null,
        tickSize: readPositive(
          filters.find((filter) => filter.filterType === 'PRICE_FILTER')?.tickSize,
        ),
        price: readPositive(lastPrice),
        volumeUsd: readNumber(quoteVolume),
        ...(underlyingType !== undefined && { isCrypto: underlyingType === 'COIN' }),
      };
    })
    .sort((a, b) => (b.volumeUsd ?? -1) - (a.volumeUsd ?? -1));
}
