import { DEFAULTS, type Params } from '../params.ts';
import type { Ranks } from './SeriesRanker.ts';

/** undefined when the series is not large enough or its effect is neither strong nor weak. */
export function labelOf(
  { sizeRank, efficiency }: Ranks,
  effectBps: number,
  { labelMinSizeRank, pushedMin, absorbedMax }: Params = DEFAULTS,
): 'pushed' | 'absorbed' | undefined {
  if (efficiency === undefined || sizeRank < labelMinSizeRank) return undefined;
  if (efficiency >= pushedMin && effectBps > 0) return 'pushed';
  return efficiency <= absorbedMax ? 'absorbed' : undefined;
}
