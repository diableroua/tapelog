import { DAY, dayStart, isoDay } from '@tapelog/core';
import type { ArchiveFiles } from './ArchiveFiles.ts';

/** Archives downloaded or read at once in the process: reading a busy day takes about 100 MB. */
const TURNS = 2;
/**
 * Days of archives kept: the service loads the last 8 days of history (`HISTORY_DAYS` in packages/engine), and an OKX
 * day starts at 16:00 UTC of the day before its name.
 */
const KEEP_DAYS = 9;
/** The day in an archive's name, like `BTCUSDT2026-12-20.csv.gz` or `BTC-USDT-SWAP-trades-2026-12-20.zip`. */
const DAY_NAME = /(\d{4}-\d{2}-\d{2})\.(?:csv\.gz|zip)$/;

let taken = 0;
const waiting: (() => void)[] = [];

/** Waits for a turn and gives the function that ends it. */
async function takeTurn(): Promise<() => void> {
  if (taken < TURNS) taken++;
  // The ending turn is handed over, so the count stays.
  else
    await new Promise<void>((resolve) => {
      waiting.push(resolve);
    });
  return () => {
    const next = waiting.shift();
    if (next) next();
    else taken--;
  };
}

/** Errors of the file system, unlike those of unpacking or parsing: a Blob's are DOMExceptions, Node's have a syscall. */
const isFileError = (error: unknown) =>
  error instanceof DOMException || (error instanceof Error && 'syscall' in error);

async function* readOnce<T>(
  files: ArchiveFiles,
  file: string,
  read: (archive: Blob) => AsyncIterable<T[]>,
): AsyncGenerator<T[]> {
  const end = await takeTurn();
  try {
    yield* read(await files.open(file));
  } catch (error) {
    // A file system error (busy, no access, too many open files) says nothing about the file.
    if (isFileError(error)) throw error;
    // A file that does not unpack or parse would fail every time.
    await files.delete(file).catch((deleteError: unknown) => {
      console.error(`${file}: could not delete the broken archive`, deleteError);
    });
    throw error;
  } finally {
    end();
  }
}

/**
 * The batches of an archive, undefined when it is not published. `download` saves it among the files when it is
 * missing and tells whether it is published. Only two archives are downloaded or read at once in the process, so
 * that feeds starting together do not run out of memory: a turn lasts from the first batch until the reading ends
 * or stops. A file that fails to read is deleted, so the next attempt downloads it again.
 */
export async function readArchive<T>(
  files: ArchiveFiles,
  file: string,
  download: () => Promise<boolean>,
  read: (archive: Blob) => AsyncIterable<T[]>,
): Promise<AsyncIterable<T[]> | undefined> {
  const end = await takeTurn();
  let isPublished: boolean;
  try {
    isPublished = await download();
  } finally {
    end();
  }
  return isPublished ? readOnce(files, file, read) : undefined;
}

/** Deletes archives of days older than the history that the service keeps. */
export async function deleteOldDays(files: ArchiveFiles, now: number) {
  const firstKept = isoDay(dayStart(now) - KEEP_DAYS * DAY);
  for (const name of await files.names()) {
    const day = DAY_NAME.exec(name)?.[1];
    // A file still being read cannot be deleted on Windows: it goes next time.
    if (day !== undefined && day < firstKept) await files.delete(name).catch(() => {});
  }
}
