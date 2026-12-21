import { expect, it } from 'vitest';
import { archiveMs, parseArchive } from './archive.ts';
import { readText } from './fixtures/readFixture.ts';

/** The text as chunks of the given length, as a stream would give it. */
async function* chunksOf(text: string, length: number) {
	for (let at = 0; at < text.length; at += length) yield text.slice(at, at + length);
}

const parse = async (chunks: AsyncIterable<string>, rounding?: 'truncate' | 'round') => {
	const trades = [];
	for await (const batch of parseArchive(chunks, rounding)) trades.push(...batch);
	return trades;
};

/** The first rows of the archive of 2026-12-20, with its header. */
const head = readText('archive-2026-12-20.head.csv');

it('reads archive rows oldest first, with sizes in coins and the taker side', async () => {
	const trades = await parse(chunksOf(head, head.length));
	expect(trades).toHaveLength(20);
	expect(trades[0]).toEqual({
		id: 'c2d7e21e-dfa9-5923-b385-d2c34ef0fdf2',
		ts: 1797724800092,
		price: 47052.7,
		qty: 0.018,
		side: 1,
	});
	expect(trades[2]).toMatchObject({ id: 'ddbac5b1-c315-5701-aa1c-c53dc6dae3fb', ts: 1797724800148, side: -1 });
});

it('gives the same trades whatever the chunks, lines split between them too', async () => {
	const whole = await parse(chunksOf(head, head.length));
	// 7 and 100 characters split rows, fields and the header everywhere; 1 splits every character.
	for (const length of [1, 7, 100]) expect(await parse(chunksOf(head, length))).toEqual(whole);
	// The file may end without a newline.
	expect(await parse(chunksOf(head.trimEnd(), 50))).toEqual(whole);
});

it('pads timestamps whose trailing zeros are stripped', async () => {
	const trades = await parse(chunksOf(readText('archive-short-timestamps.csv'), 64));
	expect(trades.map((trade) => trade.ts)).toEqual([
		1797724801005, 1797724801010, 1797724801078, 1797724801078, 1797724801078,
	]);
	expect(archiveMs('1797724801')).toBe(1797724801000);
	expect(archiveMs('1797724801.5')).toBe(1797724801500);
});

it('computes ms from the digits and refuses other forms', () => {
	expect(archiveMs('1797724801.0129', 'truncate')).toBe(1797724801012);
	expect(archiveMs('1797724800.0123', 'round')).toBe(1797724800012);
	expect(() => archiveMs('1797724801.01234')).toThrow('Bybit archive time');
	expect(() => archiveMs('1.79e9')).toThrow('Bybit archive time');
});

it('truncates by default and can round instead, keeping every trade in the day of its file', () => {
	expect(archiveMs('1797724801.0124')).toBe(1797724801012);
	expect(archiveMs('1797724801.0125', 'truncate')).toBe(1797724801012);
	expect(archiveMs('1797724801.0124', 'round')).toBe(1797724801012);
	expect(archiveMs('1797724801.0125', 'round')).toBe(1797724801013);
	// 2026-12-20 ends at 1797811200 s. Rounded up, the last trade would fall on the next day's first ms.
	expect(archiveMs('1797811199.9996', 'truncate')).toBe(1797811199999);
	expect(archiveMs('1797811199.9996', 'round')).toBe(1797811199999);
	expect(archiveMs('1797811199.9994', 'round')).toBe(1797811199999);
	expect(archiveMs('1797811199.9985', 'round')).toBe(1797811199999);
	expect(archiveMs('1797811199.9984', 'round')).toBe(1797811199998);
});
