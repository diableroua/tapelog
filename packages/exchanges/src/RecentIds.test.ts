import type { Trade } from '@tapelog/core';
import { expect, it } from 'vitest';
import { RecentIds } from './RecentIds.ts';

const trade = (id: string, ts: number): Trade => ({ id, ts, price: 1, qty: 1, side: 1 });

function setup() {
	const passed: [Trade['id'], boolean][] = [];
	const recent = new RecentIds((t, isNext) => passed.push([t.id, isNext]));
	return { passed, recent };
}

it('drops trades that the snapshot of a new subscription sends again', () => {
	const { passed, recent } = setup();
	recent.reconnect();
	for (const t of [trade('a', 1), trade('b', 2), trade('c', 2)]) recent.push(t);
	recent.reconnect();
	// The snapshot repeats a, b and c, and brings d in the same millisecond as b and c.
	for (const t of [trade('a', 1), trade('b', 2), trade('c', 2), trade('d', 2), trade('e', 3)]) recent.push(t);
	expect(passed).toEqual([
		['a', false],
		['b', true],
		['c', true],
		['d', false],
		['e', true],
	]);
});

it('drops a resent trade on the same connection', () => {
	const { passed, recent } = setup();
	recent.reconnect();
	for (const t of [trade('a', 1), trade('b', 1), trade('a', 1), trade('c', 2), trade('b', 1)]) recent.push(t);
	expect(passed).toEqual([
		['a', false],
		['b', true],
		['c', true],
	]);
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

it('remembers ids of the last millisecond only', () => {
	const { passed, recent } = setup();
	recent.push(trade('0', 1));
	recent.push(trade('0', 2));
	expect(passed.map(([id]) => id)).toEqual(['0', '0']);
});
