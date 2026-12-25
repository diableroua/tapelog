const HOUR = 3600_000;

export const PERIODS = { '1h': HOUR, '4h': 4 * HOUR, '24h': 24 * HOUR, '7d': 168 * HOUR };

/** The last hours or days up to now, or fixed bounds. */
export type Period = { name: keyof typeof PERIODS } | { name: 'custom'; from: number; to: number };

export function bounds(period: Period, now: number): { from: number; to: number } {
  if (period.name === 'custom') return { from: period.from, to: period.to };
  return { from: now - PERIODS[period.name], to: now + 1 };
}
