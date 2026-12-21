import { MINUTE, type Trade } from '@tapelog/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecentIds } from './RecentIds.ts';
import type { TradePoint } from './types.ts';

const trade = (id: string, ts: number): Trade => ({ id, ts, price: 1, qty: 1, side: 1 });
const trades = (...list: [string, number][]) => list.map(([id, ts]) => trade(id, ts));

function setup(after?: TradePoint) {
	const passed: [Trade['id'], boolean][] = [];
	const recent = new RecentIds((t, isNext) => passed.push([t.id, isNext]), after);
	return { passed, recent };
}

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => void (log = vi.spyOn(console, 'error').mockImplementation(() => {})));
afterEach(() => vi.restoreAllMocks());

describe('push', () => {
	it('drops trades that a new subscription sends again', () => {
		const { passed, recent } = setup();
		recent.reconnect();
		for (const t of trades(['a', 1], ['b', 2], ['c', 2])) recent.push(t);
		recent.reconnect();
		// The new connection repeats a, b and c, and brings d in the same millisecond as b and c.
		for (const t of trades(['a', 1], ['b', 2], ['c', 2], ['d', 2], ['e', 3])) recent.push(t);
		expect(passed).toEqual([
			['a', false],
			['b', true],
			['c', true],
			['d', false],
			['e', true],
		]);
		expect(log).not.toHaveBeenCalled();
	});

	it('drops a resent trade on the same connection', () => {
		const { passed, recent } = setup();
		recent.reconnect();
		for (const t of trades(['a', 1], ['b', 1], ['a', 1], ['c', 2], ['b', 1])) recent.push(t);
		expect(passed).toEqual([
			['a', false],
			['b', true],
			['c', true],
		]);
		expect(log).not.toHaveBeenCalled();
	});

	it('marks the first trade after every reconnection, even after a pause', () => {
		const { passed, recent } = setup();
		recent.reconnect();
		recent.push(trade('a', 1));
		recent.reconnect();
		recent.reconnect();
		recent.push(trade('b', 5));
		recent.push(trade('c', 6));
		expect(passed).toEqual([
			['a', false],
			['b', false],
			['c', true],
		]);
	});

	it('reports an unknown older trade on the same connection and marks the next trade', () => {
		const { passed, recent } = setup();
		for (const t of trades(['a', 10], ['b', 20], ['late', 15], ['c', 30], ['d', 40])) recent.push(t);
		expect(passed).toEqual([
			['a', false],
			['b', true],
			['c', false],
			['d', true],
		]);
		expect(log).toHaveBeenCalledOnce();
		expect(String(log.mock.calls[0]![0])).toContain('late');
	});

	it('forgets ids a minute behind the last trade', () => {
		const { passed, recent } = setup();
		for (const t of trades(['a', 0], ['b', MINUTE], ['a', MINUTE], ['c', MINUTE + 1], ['a', MINUTE + 1])) {
			recent.push(t);
		}
		expect(passed.map(([id]) => id)).toEqual(['a', 'b', 'c', 'a']);
	});
});

describe('snapshot', () => {
	it('passes only the new trades of a snapshot that reaches past the last trade, as next', () => {
		const { passed, recent } = setup();
		for (const t of trades(['a', 1], ['b', 2], ['c', 3], ['d', 3])) recent.push(t);
		recent.reconnect();
		recent.snapshot(trades(['b', 2], ['c', 3], ['d', 3], ['e', 3], ['f', 4]));
		recent.push(trade('g', 5));
		expect(passed).toEqual([
			['a', false],
			['b', true],
			['c', true],
			['d', true],
			['e', true],
			['f', true],
			['g', true],
		]);
		expect(log).not.toHaveBeenCalled();
	});

	it('proves nothing when its oldest trade shares the millisecond of the last one, which may be cut', () => {
		const { passed, recent } = setup();
		for (const t of trades(['a', 1], ['b', 2])) recent.push(t);
		recent.snapshot(trades(['b', 2], ['c', 2], ['d', 3]));
		expect(passed).toEqual([
			['a', false],
			['b', true],
			['c', false],
			['d', true],
		]);
	});

	it('marks the first trade when it starts after the last one', () => {
		const { passed, recent } = setup();
		recent.push(trade('a', 1));
		recent.snapshot(trades(['b', 5], ['c', 6]));
		expect(passed).toEqual([
			['a', false],
			['b', false],
			['c', true],
		]);
	});

	it('passes everything of the first snapshot, the first trade not as next', () => {
		const { passed, recent } = setup();
		recent.snapshot(trades(['a', 1], ['b', 2]));
		expect(passed).toEqual([
			['a', false],
			['b', true],
		]);
	});

	it('reports a trade of the current run that was never passed', () => {
		const { passed, recent } = setup();
		for (const t of trades(['a', 1], ['b', 3], ['c', 5])) recent.push(t);
		recent.snapshot(trades(['a', 1], ['b', 3], ['missed', 4], ['c', 5], ['d', 6], ['e', 7]));
		expect(passed.slice(3)).toEqual([
			['d', false],
			['e', true],
		]);
		expect(log).toHaveBeenCalledOnce();
		expect(String(log.mock.calls[0]![0])).toContain('missed');
	});

	it('does not report trades older than the first trade after a known loss', () => {
		const { passed, recent } = setup();
		for (const t of trades(['a', 1], ['b', 3])) recent.push(t);
		recent.reconnect();
		// The trade at 4 is in the hole before c, which the loader fills.
		recent.push(trade('c', 5));
		recent.snapshot(trades(['b', 3], ['in hole', 4], ['c', 5], ['d', 6]));
		expect(passed).toEqual([
			['a', false],
			['b', true],
			['c', false],
			['d', true],
		]);
		expect(log).not.toHaveBeenCalled();
	});

	it('reports a snapshot that covers the time of the last trade but lacks it', () => {
		const { passed, recent } = setup();
		for (const t of trades(['a', 1], ['b', 3])) recent.push(t);
		recent.snapshot(trades(['a', 1], ['c', 4]));
		expect(passed.at(-1)).toEqual(['c', false]);
		expect(log).toHaveBeenCalledOnce();
	});
});

describe('after a restart', () => {
	/** The last stored trade, and trades of the exchange before and after it. */
	const stored = { id: 's2', ts: 10 };
	const history = trades(['s0', 9], ['s1', 10], ['s2', 10], ['n0', 10], ['n1', 11]);

	it('drops stored trades and continues them when the snapshot covers the last one', () => {
		const { passed, recent } = setup(stored);
		recent.snapshot(history);
		expect(passed).toEqual([
			['n0', true],
			['n1', true],
		]);
		expect(log).not.toHaveBeenCalled();
	});

	it('marks the first trade when the snapshot does not reach back to the stored trade', () => {
		const { passed, recent } = setup(stored);
		recent.snapshot(history.slice(3));
		expect(passed).toEqual([
			['n0', false],
			['n1', true],
		]);
	});

	it('marks the first trade of a stream without a snapshot', () => {
		const { passed, recent } = setup(stored);
		recent.push(trade('s2', 10));
		recent.push(trade('n1', 11));
		expect(passed).toEqual([['n1', false]]);
	});
});
