import { createHash } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const ATTEMPTS = 4;
/** A download fails when nothing arrives for this long, however long the whole file takes. */
const STALL_MS = 60_000;

type Options = {
	/** Whose file it is, for error messages. */
	name: string;
	/** A file whose first word is the SHA-256 of the download in hex. */
	sha256Url?: string;
	stallMs?: number;
};

/** Reads a response, calling progress whenever data arrives, and stops at the signal. */
type Reader<T> = (response: Response, progress: () => void, signal: AbortSignal) => Promise<T>;

// A promise around the global timer, so that tests can skip the waiting with fake timers.
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function retry<T>(run: () => Promise<T>): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		try {
			return await run();
		} catch (error) {
			if (attempt === ATTEMPTS) throw error;
			await sleep(1000 * 2 ** attempt);
		}
	}
}

/** The response read by `read`, undefined when the file does not exist. Aborts when nothing arrives for stallMs. */
async function request<T>(url: string, name: string, stallMs: number, read: Reader<T>): Promise<T | undefined> {
	const stall = new AbortController();
	let timer: NodeJS.Timeout | undefined;
	const progress = () => {
		clearTimeout(timer);
		timer = setTimeout(() => stall.abort(new Error(`${name} sent nothing for ${stallMs / 1000} s`)), stallMs);
	};
	progress();
	try {
		const response = await fetch(url, { signal: stall.signal });
		if (response.status === 404) return undefined;
		if (!response.ok) throw new Error(`${name} ${response.status}`);
		return await read(response, progress, stall.signal);
	} catch (error) {
		// Aborting gives a generic error; the reason says what happened.
		throw stall.signal.aborted ? stall.signal.reason : error;
	} finally {
		clearTimeout(timer);
	}
}

/** Writes the body to path chunk by chunk, so a large file is never held in memory. Returns its SHA-256 in hex. */
const saveTo =
	(path: string): Reader<string> =>
	async (response, progress, signal) => {
		const hash = createHash('sha256');
		const body = response.body ? Readable.fromWeb(response.body) : Readable.from([]);
		async function* hashed(chunks: AsyncIterable<Buffer>) {
			for await (const chunk of chunks) {
				progress();
				hash.update(chunk);
				yield chunk;
			}
		}
		await mkdir(dirname(path), { recursive: true });
		await pipeline(body, hashed, createWriteStream(path), { signal });
		return hash.digest('hex');
	};

/**
 * Saves the file at url to path once, false when it is not published. It is written to a `.part` file first,
 * so an interrupted download never looks complete.
 */
export async function downloadFile(
	url: string,
	path: string,
	{ name, sha256Url, stallMs = STALL_MS }: Options,
): Promise<boolean> {
	if (existsSync(path)) return true;
	const checksum =
		sha256Url === undefined ? null : await retry(() => request(sha256Url, name, stallMs, (r) => r.text()));
	// A file without its published checksum is not complete yet.
	if (checksum === undefined) return false;

	const part = `${path}.part`;
	const sha256 = await retry(() => request(url, name, stallMs, saveTo(part)));
	if (sha256 === undefined) return false;
	if (checksum !== null && sha256 !== checksum.split(/\s/)[0]) {
		await rm(part, { force: true });
		throw new Error(`Checksum mismatch: ${url}`);
	}
	await rename(part, path);
	return true;
}
