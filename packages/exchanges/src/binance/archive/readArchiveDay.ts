import { join } from 'node:path';
import type { Instrument } from '@tapelog/contracts';
import { downloadFile } from '../../archive/downloadFile.ts';
import { readArchive } from '../../archive/readArchive.ts';
import { unzipRows } from '../../archive/unzipRows.ts';
import type { SequentialTrade } from '../../sequential/loadHole.ts';
import { parseAggTrades } from './parseAggTrades.ts';

/**
 * All trades of a UTC day in batches, read as a stream, undefined when its archive is not published. The archive is
 * downloaded once, checked against its checksum, and kept: research reads it.
 */
export async function readArchiveDay(
  dir: string,
  base: string,
  { symbol, contractSize }: Instrument,
  day: string,
): Promise<AsyncIterable<SequentialTrade[]> | undefined> {
  const name = `${symbol}-aggTrades-${day}.zip`;
  const path = join(dir, name);
  const url = `${base}/${encodeURIComponent(symbol)}/${encodeURIComponent(name)}`;
  return readArchive(
    path,
    () => downloadFile(url, path, { name: 'Binance archive', sha256Url: `${url}.CHECKSUM` }),
    () => unzipRows(path, (lines) => parseAggTrades(lines, contractSize)),
  );
}
