import { readFile } from 'node:fs/promises';
import type { Instrument } from '@tapelog/contracts';
import type { BinanceTrade } from '../types.ts';
import { downloadDay } from './downloadDay.ts';
import { parseAggTrades } from './parseAggTrades.ts';
import { unzipSingle } from './unzipSingle.ts';

/** All trades of a UTC day, undefined when its archive is not published. */
export async function readArchiveDay(
	dir: string,
	base: string,
	{ symbol, contractSize }: Instrument,
	day: string,
): Promise<Iterable<BinanceTrade> | undefined> {
	const path = await downloadDay(dir, base, symbol, day);
	return path === undefined ? undefined : parseAggTrades(await unzipSingle(await readFile(path)), contractSize);
}
