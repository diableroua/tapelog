import { DEFAULTS, MAX_LAG_MS } from '../params.ts';
import { toBps, type Series } from '../series/index.ts';
import { SECOND } from '../time.ts';
import type { Bar } from './types.ts';

const RETENTION_SEC = [10, 60, 300] as const;

export interface Aftermath {
  /** Move from the price before the series after 10 s, 1 min and 5 min, null if not known. */
  retention: (number | null)[];
  /** When at least half of the effect was lost, checked within 1 min. */
  revertedTs: number | null;
}

/** What happened after a series, from bars known by `now`. Precision is one second. */
export function aftermath(
  series: Pick<Series, 'side' | 'knownTs' | 'priceBefore' | 'lastPrice'>,
  bars: Bar[],
  now: number,
): Aftermath {
  const { side, knownTs, priceBefore, lastPrice } = series;
  const retention = RETENTION_SEC.map((sec) => {
    const at = knownTs + sec * SECOND;
    if (at > now) return null;
    const bar = bars.findLast((b) => b.ts + SECOND <= at);
    return bar && at - bar.ts <= MAX_LAG_MS ? toBps(priceBefore, bar.close, side) : null;
  });
  const limit = lastPrice - (lastPrice - priceBefore) * DEFAULTS.revertShare;
  const reverted = bars.find(
    (b) =>
      b.ts >= knownTs &&
      b.ts + SECOND <= Math.min(knownTs + DEFAULTS.revertMs, now) &&
      (side === 1 ? b.low <= limit : b.high >= limit),
  );
  return {
    retention,
    revertedTs: (lastPrice - priceBefore) * side > 0 && reverted ? reverted.ts + SECOND : null,
  };
}
