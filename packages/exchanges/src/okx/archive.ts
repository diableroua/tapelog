import { join } from 'node:path';
import { downloadFile } from '../archive/downloadFile.ts';
import { deleteOldDays, readArchive } from '../archive/readArchive.ts';
import { unzipRows } from '../archive/unzipRows.ts';
import type { SequentialTrade } from '../sequential/loadHole.ts';
import { parseArchive } from './trades.ts';

const ARCHIVE = 'https://www.okx.com/cdn/okex/traderecords/trades/daily';

/**
 * All trades of an archive day in batches, read as a stream, undefined when OKX has not published it. A day runs
 * from 16:00 UTC of the day before. OKX publishes no checksum. Days older than the history kept are deleted.
 */
export async function readArchiveDay(
  dir: string,
  instId: string,
  contract: number,
  day: string,
): Promise<AsyncIterable<SequentialTrade[]> | undefined> {
  const name = `${instId}-trades-${day}.zip`;
  const path = join(dir, name);
  const url = `${ARCHIVE}/${day.replaceAll('-', '')}/${encodeURIComponent(name)}`;
  await deleteOldDays(dir, Date.now());
  return readArchive(
    path,
    () => downloadFile(url, path, { name: 'OKX archive' }),
    () => unzipRows(path, (lines) => parseArchive(lines, contract)),
  );
}
