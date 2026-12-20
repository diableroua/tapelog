import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { openStorage } from './Storage.ts';

function withFile(test: (path: string) => void) {
	const dir = mkdtempSync(join(tmpdir(), 'tapelog-'));
	try {
		test(join(dir, 'test.db'));
	} finally {
		rmSync(dir, { recursive: true });
	}
}

it('upgrades a database made before versions were counted', () =>
	withFile((path) => {
		const old = new DatabaseSync(path);
		old.exec(`CREATE TABLE segments (
      market INTEGER, fromId INTEGER, toId INTEGER, fromTs INTEGER, toTs INTEGER, PRIMARY KEY (market, fromId)
    ) WITHOUT ROWID; INSERT INTO segments VALUES (0, 10, 20, 100, 200), (0, 30, 40, 300, 400)`);
		old.close();
		for (let i = 0; i < 2; i++) {
			const storage = openStorage(path);
			expect(storage.segments.list(0)).toEqual([
				{ id: 1, firstId: 10, lastId: 20, fromTs: 100, toTs: 200 },
				{ id: 2, firstId: 30, lastId: 40, fromTs: 300, toTs: 400 },
			]);
			storage.close();
		}
	}));

it('refuses a database of a newer version', () =>
	withFile((path) => {
		const newer = new DatabaseSync(path);
		newer.exec('PRAGMA user_version = 999');
		newer.close();
		expect(() => openStorage(path)).toThrow('newer version');
	}));

it('extends and joins segments with text ids', () => {
	const { segments, close } = openStorage(':memory:');
	const left = segments.add(0, { firstId: 'a', lastId: 'b', fromTs: 1, toTs: 2 });
	const right = segments.add(0, { firstId: 'x', lastId: 'y', fromTs: 5, toTs: 6 });
	segments.extend(left, 'w', 4);
	segments.join(left, right);
	expect(segments.list(0)).toEqual([{ id: right, firstId: 'a', lastId: 'y', fromTs: 1, toTs: 6 }]);
	close();
});

it('saves a batch completely or not at all', () => {
	const storage = openStorage(':memory:');
	const bar = { ts: 0, open: 1, high: 1, low: 1, close: 1 };
	const trades = { firstId: 1, lastId: 2, fromTs: 0, toTs: 5 };
	const broken = { knownTs: 1, side: 1 as const, size: {} as number, effect: 1, sizeClass: null };
	expect(() => storage.save(0, { trades, bars: [bar], cells: [], series: [], ranks: [broken] }, undefined)).toThrow();
	expect(storage.bars.range(0, 0, 10)).toEqual([]);
	expect(storage.segments.list(0)).toEqual([]);
	storage.close();
});
