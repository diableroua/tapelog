import { DAY, HOUR, isoDay } from '@tapelog/core';
import { describe, expect, it } from 'vitest';
import { loadHole, type Sources } from './loadHole.ts';
import type { BinanceTrade } from './types.ts';

/** One trade an hour from day 0, id 100 and on. Now is 12:00 of day 3. */
const all: BinanceTrade[] = Array.from({ length: 84 }, (_, i) => ({
	id: 100 + i,
	ts: i * HOUR,
	price: 1,
	qty: 1,
	side: 1,
}));
const point = (i: number) => ({ id: all[i]!.id, ts: all[i]!.ts });

function setup(published = ['1970-01-01', '1970-01-02', '1970-01-03']) {
	const used: string[] = [];
	const sources: Sources = {
		readDay: async (day) => {
			used.push(day);
			return published.includes(day) ? all.filter((t) => isoDay(t.ts) === day) : undefined;
		},
		tradesFrom: async (id) => {
			used.push(`rest ${id}`);
			return all.filter((t) => t.id >= id).slice(0, 10);
		},
		now: () => 3 * DAY + 12 * HOUR,
	};
	return { used, sources };
}

async function load(hole: Parameters<typeof loadHole>[0], sources: Sources) {
	const ids: number[] = [];
	for await (const batch of loadHole(hole, sources)) ids.push(...batch.map((t) => t.id));
	return ids;
}
const ids = (from: number, to: number) => all.slice(from, to).map((t) => t.id);

describe('loadHole', () => {
	it('starts from archives and finishes today through REST', async () => {
		const { used, sources } = setup();
		expect(await load({ after: undefined, fromTs: DAY, before: point(80) }, sources)).toEqual(ids(24, 80));
		expect(used).toEqual(['1970-01-02', '1970-01-03', 'rest 172']);
	});

	it('continues after a stored trade in the middle of a day', async () => {
		const { used, sources } = setup();
		expect(await load({ after: point(30), fromTs: 0, before: point(50) }, sources)).toEqual(ids(31, 50));
		expect(used).toEqual(['1970-01-02', '1970-01-03']);
	});

	it('uses REST when a day is not published yet', async () => {
		const { used, sources } = setup(['1970-01-01']);
		expect(await load({ after: point(20), fromTs: 0, before: point(30) }, sources)).toEqual(ids(21, 30));
		expect(used).toEqual(['1970-01-01', '1970-01-02', 'rest 124']);
	});

	it('yields nothing for an empty hole', async () => {
		const { used, sources } = setup();
		expect(await load({ after: point(5), fromTs: 0, before: point(6) }, sources)).toEqual([]);
		expect(used).toEqual([]);
	});

	it('refuses data with missing trades', async () => {
		const { sources } = setup();
		const broken = { ...sources, readDay: async () => all.filter((t) => t.id !== 110) };
		await expect(load({ after: undefined, fromTs: 0, before: point(50) }, broken)).rejects.toThrow(
			'Missing trades 110–110',
		);
	});
});
