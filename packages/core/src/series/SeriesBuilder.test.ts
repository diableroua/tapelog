import { describe, expect, it } from 'vitest';
import { SeriesBuilder, type Side, type Trade } from './index.ts';

let id = 0;
const trade = (ts: number, price: number, qty: number, side: Side): Trade => ({ id: id++, ts, price, qty, side });

describe('SeriesBuilder', () => {
	it('matches a hand-calculated example', () => {
		const builder = new SeriesBuilder(50);
		const closed = [
			trade(0, 1000, 1, -1),
			trade(100, 1001, 2, 1),
			trade(120, 1000, 1, -1), // an opposite trade does not break the buy series
			trade(150, 1002, 3, 1), // pause of exactly 50 ms
			trade(201, 1002, 1, 1), // pause of 51 ms: new series
		].flatMap((t) => builder.push(t));

		expect(closed).toHaveLength(2);
		expect(closed[0]).toMatchObject({ side: -1, knownTs: 170, priceBefore: 1001, lastPrice: 1000, usd: 1000 });
		expect(closed[0]!.effectBps).toBeCloseTo(9.99, 2); // 1001 → 1000 down
		expect(closed[1]).toMatchObject({ side: 1, startTs: 100, knownTs: 200, trades: 2, usd: 2002 + 3006 });
		expect(closed[1]!.effectBps).toBeCloseTo(20, 6); // 1000 → 1002 up
	});

	it('starts a series at the first trade when the price before it is given', () => {
		expect(new SeriesBuilder(50).push(trade(0, 1000, 1, 1))).toEqual([]);
		const builder = new SeriesBuilder(50, 999);
		builder.push(trade(0, 1000, 1, 1));
		expect(builder.advance(Infinity)).toMatchObject([{ startTs: 0, priceBefore: 999, lastPrice: 1000, trades: 1 }]);
	});

	describe('ignores off-book trades', () => {
		const offBook = (ts: number, price: number, side: Side): Trade => ({
			...trade(ts, price, 5, side),
			offBook: true,
		});

		it('inside a series: no split, no extension, no price before', () => {
			const builder = new SeriesBuilder(50);
			const closed = [
				trade(0, 1000, 1, -1), // only sets the price
				offBook(10, 900, 1), // would set the price before the buys
				trade(20, 1001, 1, 1),
				offBook(30, 1100, -1), // would open a sell series
				trade(40, 1002, 1, 1), // still the same buy series
				offBook(80, 1200, 1), // would extend the buys up to the next one
				trade(100, 1003, 1, 1), // 60 ms after the last book buy: a new series
				trade(200, 1004, 1, 1),
			].flatMap((t) => builder.push(t));

			expect(closed.map(({ side, startTs, knownTs, trades }) => ({ side, startTs, knownTs, trades }))).toEqual([
				{ side: 1, startTs: 20, knownTs: 90, trades: 2 },
				{ side: 1, startTs: 100, knownTs: 150, trades: 1 },
			]);
			expect(closed[0]).toMatchObject({ priceBefore: 1000, lastPrice: 1002, usd: 1001 + 1002 });
			expect(closed[1]).toMatchObject({ priceBefore: 1002, lastPrice: 1003 });
		});

		it('after a pause: opens no series and sets no price', () => {
			const builder = new SeriesBuilder(50);
			expect(builder.push(trade(0, 1000, 1, 1))).toEqual([]);
			expect(builder.push(offBook(100, 1100, -1))).toEqual([]);
			expect(builder.advance(Infinity)).toEqual([]); // the first trade had no price before it
			expect(builder.push(offBook(200, 1200, 1))).toEqual([]);
			builder.push(trade(300, 1001, 1, 1));
			expect(builder.advance(Infinity)).toMatchObject([{ startTs: 300, priceBefore: 1000, trades: 1 }]);
		});
	});
});
