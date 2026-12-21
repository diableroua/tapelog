import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { downloadFile } from '../archive/downloadFile.ts';
import { unzipSingle } from '../archive/unzipSingle.ts';
import type { SequentialTrade } from '../sequential/loadHole.ts';
import { parseArchive } from './trades.ts';

const ARCHIVE = 'https://www.okx.com/cdn/okex/traderecords/trades/daily';

/**
 * All trades of an archive day, undefined when OKX has not published it. A day runs from 16:00 UTC of the day before.
 * OKX publishes no checksum.
 */
export async function readArchiveDay(
	dir: string,
	instId: string,
	contract: number,
	day: string,
): Promise<Iterable<SequentialTrade> | undefined> {
	const name = `${instId}-trades-${day}.zip`;
	const path = join(dir, name);
	const url = `${ARCHIVE}/${day.replaceAll('-', '')}/${encodeURIComponent(name)}`;
	const isPublished = await downloadFile(url, path, { name: 'OKX archive' });
	return isPublished ? parseArchive(await unzipSingle(await readFile(path)), contract) : undefined;
}
