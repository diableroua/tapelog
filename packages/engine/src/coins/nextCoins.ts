import type { Ticker } from '@tapelog/contracts';
import { HOUR } from '@tapelog/core';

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

/** Turnover of every coin, its crypto tickers added up. */
export function turnoverOf(tickers: Ticker[]): Map<string, number> {
  const turnover = new Map<string, number>();
  for (const { base, volumeUsd, isCrypto } of tickers) {
    if (isCrypto === true) turnover.set(base, (turnover.get(base) ?? 0) + volumeUsd);
  }
  return turnover;
}

/**
 * The coins to record after a check at `now`: a coin comes in at `inUsd` and leaves once it has stayed below `outUsd`
 * for `outMs`. A coin without a turnover has none.
 */
export function nextCoins(
  chosen: ChosenCoin[],
  turnover: Map<string, number>,
  { inUsd, outUsd, outMs }: CoinLimits,
  now: number,
): ChosenCoin[] {
  const kept = chosen.flatMap<ChosenCoin>(({ base, belowMs, checkedTs }) => {
    if ((turnover.get(base) ?? 0) >= outUsd) return [{ base, belowMs: null, checkedTs: now }];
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
