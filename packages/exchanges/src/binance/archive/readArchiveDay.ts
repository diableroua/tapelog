import type { Instrument } from '@tapelog/contracts';
import { unzipRows } from '../../archive/unzipRows.ts';
import type { SequentialTrade } from '../../sequential/loadHole.ts';
import { downloadDay } from './downloadDay.ts';
import { parseAggTrades } from './parseAggTrades.ts';

/** All trades of a UTC day in batches, read as a stream, undefined when its archive is not published. */
export async function readArchiveDay(
	dir: string,
	base: string,
	{ symbol, contractSize }: Instrument,
	day: string,
): Promise<AsyncIterable<SequentialTrade[]> | undefined> {
	const path = await downloadDay(dir, base, symbol, day);
	return path === undefined ? undefined : unzipRows(path, (lines) => parseAggTrades(lines, contractSize));
}
