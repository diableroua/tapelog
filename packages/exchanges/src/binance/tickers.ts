import { readNumber, readPositive } from '../readNumber.ts';
import type { ListedTicker } from '../types.ts';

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

export function toTickers(symbols: RawSymbol[], stats: RawStats[]): ListedTicker[] {
  const statsOf = new Map(stats.map((item) => [item.symbol, item]));
  return symbols
    .filter(
      (item) => (item.status ?? item.contractStatus) === 'TRADING' && DOLLARS.has(item.quoteAsset),
    )
    .filter(hasHistory)
    .map(({ symbol, baseAsset, contractSize, underlyingType, filters }) => {
      const { lastPrice, volume, quoteVolume } = statsOf.get(symbol) ?? {};
      const contracts = readNumber(volume);
      return {
        symbol,
        base: baseAsset,
        contractSize: contractSize ?? null,
        tickSize: readPositive(
          filters.find((filter) => filter.filterType === 'PRICE_FILTER')?.tickSize,
        ),
        price: readPositive(lastPrice),
        volumeUsd: contractSize ? contracts && contractSize * contracts : readNumber(quoteVolume),
        ...(underlyingType !== undefined && { isCrypto: underlyingType === 'COIN' }),
      };
    })
    .sort((a, b) => (b.volumeUsd ?? -1) - (a.volumeUsd ?? -1));
}
