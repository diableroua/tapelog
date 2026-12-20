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
		tradesSince: async (ts) => {
			used.push(`since ${ts / HOUR}`);
			return all.filter((t) => t.ts >= ts).slice(0, 10);
		},
		restDepthMs: 2 * DAY,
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

	it('refuses an archive that ends before the hole does', { timeout: 2000 }, async () => {
		const { used, sources } = setup();
		const broken = {
			...sources,
			readDay: async (day: string) => {
				if (used.length > 10) throw new Error('reads the same archive without end');
				return [...(await sources.readDay(day))!].filter((t) => t.id !== 112);
			},
		};
		const hole = { after: point(11), fromTs: 0, before: point(13) };
		await expect(load(hole, broken)).rejects.toThrow('Missing trades 112–112');
		expect(used).toEqual(['1970-01-01']);
	});

	it('refuses a REST answer without the next trades', async () => {
		const { sources } = setup();
		const broken = { ...sources, tradesFrom: async () => all.slice(81) };
		await expect(load({ after: point(79), fromTs: 0, before: point(81) }, broken)).rejects.toThrow(
			'Missing trades',
		);
	});

	it('asks for an unpublished archive only once', async () => {
		const { used, sources } = setup(['1970-01-01']);
		await load({ after: point(48), fromTs: 0, before: point(80) }, sources);
		expect(used.filter((name) => name === '1970-01-03')).toHaveLength(1);
		expect(used.filter((name) => name.startsWith('rest')).length).toBeGreaterThan(2);
	});

	it('uses REST when a day is not published yet', async () => {
		const { used, sources } = setup(['1970-01-01']);
		expect(await load({ after: point(20), fromTs: 0, before: point(50) }, sources)).toEqual(ids(21, 50));
		expect(used.slice(0, 3)).toEqual(['1970-01-01', '1970-01-02', 'rest 124']);
	});

	it('yields nothing for an empty hole', async () => {
		const { used, sources } = setup();
		expect(await load({ after: point(5), fromTs: 0, before: point(6) }, sources)).toEqual([]);
		expect(used).toEqual([]);
	});

	it('takes a short hole from the archive when REST no longer has it', async () => {
		const { used, sources } = setup();
		expect(await load({ after: point(23), fromTs: 0, before: point(25) }, sources)).toEqual([124]);
		expect(used).toEqual(['1970-01-01', '1970-01-02']);
	});

	describe('for a ticker that appeared later than the history starts', () => {
		/** Listed at 10:00 of day 1, its first trade has id 1. */
		const listed = all.slice(34).map((trade, i) => ({ ...trade, id: i + 1 }));
		const listing = (trades: BinanceTrade[], published: string[], restDepthMs = 2 * DAY) => ({
			...setup().sources,
			readDay: async (day: string) =>
				published.includes(day) ? trades.filter((t) => isoDay(t.ts) === day) : undefined,
			tradesFrom: async (id: number) => trades.filter((t) => t.id >= id).slice(0, 10),
			tradesSince: async (ts: number) => trades.filter((t) => t.ts >= ts).slice(0, 10),
			restDepthMs,
		});
		const hole = { after: undefined, fromTs: 0, before: listed[30]! };
		const expected = listed.slice(0, 30).map((t) => t.id);

		it('starts from its first trade', async () => {
			expect(await load(hole, listing(listed, ['1970-01-02', '1970-01-03']))).toEqual(expected);
			expect(await load(hole, listing(listed, [], Infinity))).toEqual(expected);
		});

		it('finds nothing when the hole ends with its first trade', async () => {
			expect(await load({ ...hole, before: listed[0]! }, listing(listed, []))).toEqual([]);
			expect(await load({ ...hole, before: listed[0]! }, listing(listed, ['1970-01-02']))).toEqual([]);
		});

		it('refuses to start in the middle when archives are missing', async () => {
			const later = listed.map((trade) => ({ ...trade, id: trade.id + 500 }));
			const late = { ...hole, before: later[30]! };
			await expect(load(late, listing(later, ['1970-01-02']))).rejects.toThrow('no archive');
		});
	});

	it('refuses data with missing trades', async () => {
		const { sources } = setup();
		const broken = { ...sources, readDay: async () => all.filter((t) => t.id !== 110) };
		await expect(load({ after: undefined, fromTs: 0, before: point(50) }, broken)).rejects.toThrow(
			'Missing trades 110–110',
		);
	});
});
