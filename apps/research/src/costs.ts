/** Exchange fee per side, in bps. */
export const FEE_BPS = 5;

/** Costs of a case in bps: the fee and the slippage, on entry and on exit. */
export const roundTripBps = (slippageBps: number) => 2 * (FEE_BPS + slippageBps);

/**
 * Mean move over the horizon by hour of day: the baseline for a buy. `seconds` holds the price of the first trade
 * of each second from `fromTs`, 0 for a second without trades.
 */
export function hourlyDrift(
  seconds: Float64Array,
  fromTs: number,
  start: number,
  end: number,
  horizonMs: number,
): number[] {
  const sums = new Array<number>(24).fill(0);
  const counts = new Array<number>(24).fill(0);
  const shift = horizonMs / 1000;
  const last = (end - fromTs) / 1000 - shift;
  for (let s = (start - fromTs) / 1000; s < last; s++) {
    const a = seconds[s]!;
    const b = seconds[s + shift]!;
    if (a === 0 || b === 0) continue;
    const hour = Math.floor((fromTs + s * 1000) / 3_600_000) % 24; // UTC hour of day of the move's start
    sums[hour]! += (b / a - 1) * 10_000;
    counts[hour]!++;
  }
  return sums.map((sum, hour) => sum / counts[hour]!);
}
