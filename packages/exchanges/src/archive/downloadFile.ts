import { retry } from '../retry.ts';
import type { ArchiveFiles } from './ArchiveFiles.ts';

const ATTEMPTS = 4;
/** A download fails when nothing arrives for this long, however long the whole file takes. */
const STALL_MS = 60_000;

interface Options {
  /** Whose file it is, for error messages. */
  name: string;
  /** A file whose first word is the SHA-256 of the download in hex. */
  sha256Url?: string;
  stallMs?: number;
}

/** The response read by `read`, undefined when the file does not exist. Aborts when nothing arrives for stallMs. */
async function request<T>(
  url: string,
  name: string,
  stallMs: number,
  read: (response: Response) => Promise<T>,
): Promise<T | undefined> {
  const stall = new AbortController();
  const { signal } = stall;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const progress = () => {
    clearTimeout(timer);
    timer = setTimeout(
      () => stall.abort(new Error(`${name} sent nothing for ${stallMs / 1000} s`)),
      stallMs,
    );
  };
  progress();
  try {
    const response = await fetch(url, { signal });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`${name} ${response.status}`);
    const watched = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(chunk, controller) {
        progress();
        controller.enqueue(chunk);
      },
    });
    return await read(new Response(response.body?.pipeThrough(watched, { signal })));
  } catch (error) {
    // Aborting gives a generic error; the reason says what happened.
    throw signal.aborted ? signal.reason : error;
  } finally {
    clearTimeout(timer);
  }
}

/** Web Crypto hashes no streams, so the file is held in memory for a moment. */
const sha256Of = async (file: Blob) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())).toHex();

/**
 * Saves the file at url among the files once, false when it is not published. It is written to a `.part` file first,
 * so an interrupted download never looks complete.
 */
export async function downloadFile(
  url: string,
  files: ArchiveFiles,
  file: string,
  { name, sha256Url, stallMs = STALL_MS }: Options,
): Promise<boolean> {
  if ((await files.names()).includes(file)) return true;
  const checksum =
    sha256Url === undefined
      ? null
      : await retry(ATTEMPTS, () => request(sha256Url, name, stallMs, (r) => r.text()));
  // A file without its published checksum is not complete yet.
  if (checksum === undefined) return false;

  const part = `${file}.part`;
  const save = async ({ body }: Response) => {
    await files.write(part, body ?? new Blob().stream());
    return true;
  };
  try {
    if (!(await retry(ATTEMPTS, () => request(url, name, stallMs, save)))) return false;
    if (checksum !== null && (await sha256Of(await files.open(part))) !== checksum.split(/\s/)[0])
      throw new Error(`Checksum mismatch: ${url}`);
    await files.rename(part, file);
    return true;
  } finally {
    // Nothing is left of a failed download: a part of an archive takes space and is never read.
    await files.delete(part);
  }
}
