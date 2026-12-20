import { DAY, random, type Trade } from '@tapelog/core';

/** Bursts of trades a few seconds apart, with ids from 1000. */
export function makeTrades(days: number): Trade[] {
	const next = random(5);
	const result: Trade[] = [];
	let ts = 0;
	let price = 50_000;
	while (ts < days * DAY) {
		ts += 1000 + Math.floor(next() * 8000);
		const side = next() > 0.5 ? 1 : -1;
		for (let i = Math.floor(next() * 4); i >= 0; i--) {
			ts += Math.floor(next() * 30);
			price += (side * Math.round(next() * 40)) / 10 - (price - 50_000) / 2000;
			price = Math.round(price * 10) / 10;
			result.push({ id: 1000 + result.length, ts, price, qty: next() ** 6 * 5, side });
		}
	}
	return result;
}
