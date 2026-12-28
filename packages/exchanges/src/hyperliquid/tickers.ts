import { readNumber, readPositive } from '../readNumber.ts';
import type { ListedTicker } from '../types.ts';

export interface RawAsset {
  name: string;
  szDecimals: number;
  isDelisted?: boolean;
}
export interface RawAssetContext {
  markPx: string | null;
  dayNtlVlm: string;
}
/** The answer to metaAndAssetCtxs: assets and their contexts in the same order. */
export type RawMeta = [{ universe: RawAsset[] }, RawAssetContext[]];

/** Prices of perpetuals have at most 6 decimals, minus the decimals of sizes. */
const MAX_DECIMALS = 6;
const SIGNIFICANT_FIGURES = 5;

/**
 * Hyperliquid has no fixed tick: prices have up to 5 significant figures, whole prices are always allowed, and
 * decimals are limited by the size decimals. So the tick of the current price is given, and it grows 10 times
 * where the price crosses a power of ten upwards. The base step is chosen once at 0.02% of the price, and the tick
 * is at most 0.01% of it, so the step stays a multiple of the tick until the price about doubles. After that some
 * levels can only stay empty, which does not make the stored levels wrong.
 */
export function tickSize(price: number, szDecimals: number): number {
  const significant = Number(`1e${Math.floor(Math.log10(price)) + 1 - SIGNIFICANT_FIGURES}`);
  return Math.max(Math.min(significant, 1), Number(`1e${szDecimals - MAX_DECIMALS}`));
}

/** kPEPE is priced per 1000 PEPE, which other exchanges call 1000PEPE. */
const baseOf = (name: string) => (/^k[A-Z]/.test(name) ? `1000${name.slice(1)}` : name);

/** Every perpetual is settled in USDC, so all of them are offered except the delisted ones. */
export function toTickers([{ universe }, contexts]: RawMeta): ListedTicker[] {
  return universe
    .flatMap(({ name, szDecimals, isDelisted }, i) => {
      if (isDelisted) return [];
      const price = readPositive(contexts[i]?.markPx);
      return [
        {
          symbol: name,
          base: baseOf(name),
          contractSize: null,
          tickSize: price && tickSize(price, szDecimals),
          price,
          volumeUsd: readNumber(contexts[i]?.dayNtlVlm),
        },
      ];
    })
    .sort((a, b) => (b.volumeUsd ?? -1) - (a.volumeUsd ?? -1));
}
