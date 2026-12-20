import { bounds } from '../../lib';
import type { LevelQuery } from './types';

/** Request parameters of a query at this moment. */
export const toParams = ({ market, period, step, xBps, horizonMin }: LevelQuery, now: number) => ({
	market,
	...bounds(period, now),
	step,
	x: xBps,
	horizon: horizonMin * 60_000,
});

/** Same rule as in the service: the small shift keeps edge prices in the upper level. */
export const levelOf = (price: number, step: number) => Math.floor(price / step + 1e-9);

/** Levels that reach into ±rangePct around the price. 0 keeps all. */
export function inRange<T extends { price: number }>(
	rows: T[],
	step: number,
	price: number | null,
	rangePct: number,
): T[] {
	if (!rangePct || price === null) return rows;
	const reach = (price * rangePct) / 100;
	return rows.filter((row) => row.price + step > price - reach && row.price <= price + reach);
}
