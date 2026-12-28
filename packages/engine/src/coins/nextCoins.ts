import { HOUR } from '@tapelog/core';
import type { ListedTicker } from '@tapelog/exchanges';

/** A coin that is recorded by its turnover. */
export interface ChosenCoin {
  base: string;
  /** Counted time below the lower limit; null while the last check was not below it. */
  belowMs: number | null;
  /** When it was checked last. */
  checkedTs: number;
}

export interface CoinLimits {
  inUsd: number;
  outUsd: number;
  outMs: number;
}

/** A longer break between two checks counts as nothing: what the turnover did in it is unknown. */
export const MAX_CHECK_GAP_MS = 2 * HOUR;

export interface Turnover {
  /** What is known of every listed coin: at least this much. */
  usd: Map<string, number>;
  /** Coins with a ticker whose turnover is unknown, so that theirs can be higher. */
  incomplete: Set<string>;
}

/** Turnover of every coin, its crypto tickers added up. */
export function turnoverOf(tickers: ListedTicker[]): Turnover {
  const usd = new Map<string, number>();
  const incomplete = new Set<string>();
  for (const { base, volumeUsd, isCrypto } of tickers) {
    if (isCrypto === true) {
      usd.set(base, (usd.get(base) ?? 0) + (volumeUsd ?? 0));
      if (volumeUsd === null) incomplete.add(base);
    }
  }
  return { usd, incomplete };
}

/**
 * The coins to record after a check at `now`: a coin comes in at `inUsd` and leaves once it has stayed below `outUsd`
 * for `outMs`. A coin that is not listed has no turnover. One that may be below it or not stays as it was, as after a
 * check that failed.
 */
export function nextCoins(
  chosen: ChosenCoin[],
  { usd: turnover, incomplete }: Turnover,
  { inUsd, outUsd, outMs }: CoinLimits,
  now: number,
): ChosenCoin[] {
  const kept = chosen.flatMap<ChosenCoin>(({ base, belowMs, checkedTs }) => {
    if ((turnover.get(base) ?? 0) >= outUsd) return [{ base, belowMs: null, checkedTs: now }];
    if (incomplete.has(base)) return [{ base, belowMs, checkedTs }];
    const passed = now - checkedTs;
    // A negative time means the clock was set back.
    const counted = passed >= 0 && passed <= MAX_CHECK_GAP_MS ? passed : 0;
    const below = belowMs === null ? 0 : belowMs + counted;
    return below >= outMs ? [] : [{ base, belowMs: below, checkedTs: now }];
  });
  const known = new Set(chosen.map(({ base }) => base));
  const added = [...turnover]
    .filter(([base, usd]) => usd >= inUsd && !known.has(base))
    .map(([base]) => ({ base, belowMs: null, checkedTs: now }));
  return [...kept, ...added];
}
