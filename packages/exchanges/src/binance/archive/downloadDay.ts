import { join } from 'node:path';
import { downloadFile } from '../../archive/downloadFile.ts';

/** Path of the archive for a day, downloaded once and checked. undefined when it is not published. */
export async function downloadDay(dir: string, base: string, symbol: string, day: string): Promise<string | undefined> {
	const name = `${symbol}-aggTrades-${day}.zip`;
	const path = join(dir, name);
	const url = `${base}/${encodeURIComponent(symbol)}/${encodeURIComponent(name)}`;
	const isPublished = await downloadFile(url, path, { name: 'Binance archive', sha256Url: `${url}.CHECKSUM` });
	return isPublished ? path : undefined;
}
