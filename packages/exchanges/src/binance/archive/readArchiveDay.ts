import { readFile } from 'node:fs/promises';
import type { Instrument } from '@tapelog/contracts';
import { unzipSingle } from '../../archive/unzipSingle.ts';
import type { SequentialTrade } from '../../sequential/loadHole.ts';
import { downloadDay } from './downloadDay.ts';
import { parseAggTrades } from './parseAggTrades.ts';

/** All trades of a UTC day, undefined when its archive is not published. */
export async function readArchiveDay(
	dir: string,
	base: string,
	{ symbol, contractSize }: Instrument,
	day: string,
): Promise<Iterable<SequentialTrade> | undefined> {
	const path = await downloadDay(dir, base, symbol, day);
	return path === undefined ? undefined : parseAggTrades(await unzipSingle(await readFile(path)), contractSize);
}
