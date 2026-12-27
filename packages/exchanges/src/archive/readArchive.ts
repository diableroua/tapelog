import type { ArchiveFiles } from './ArchiveFiles.ts';

/** Archives downloaded or read at once in the process: reading a busy day takes about 100 MB. */
const TURNS = 2;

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
