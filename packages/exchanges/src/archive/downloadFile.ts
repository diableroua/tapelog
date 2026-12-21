import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const ATTEMPTS = 4;
const TIMEOUT_MS = 180_000;

type Options = {
	/** Whose file it is, for error messages. */
	name: string;
	/** A file whose first word is the SHA-256 of the download in hex. */
	sha256Url?: string;
};

// A promise around the global timer, so that tests can skip the waiting with fake timers.
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** undefined when the file does not exist. */
async function get(url: string, name: string): Promise<Buffer | undefined> {
	for (let attempt = 1; ; attempt++) {
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
			if (response.status === 404) return undefined;
			if (!response.ok) throw new Error(`${name} ${response.status}`);
			return Buffer.from(await response.arrayBuffer());
		} catch (error) {
			if (attempt === ATTEMPTS) throw error;
			await sleep(1000 * 2 ** attempt);
		}
	}
}

/**
 * Saves the file at url to path once, false when it is not published. It is written to a `.part` file first,
 * so an interrupted download never looks complete.
 */
export async function downloadFile(url: string, path: string, { name, sha256Url }: Options): Promise<boolean> {
	if (existsSync(path)) return true;
	const [file, checksum] = await Promise.all([get(url, name), sha256Url === undefined ? null : get(sha256Url, name)]);
	// A file without its published checksum is not complete yet.
	if (!file || checksum === undefined) return false;
	if (checksum && createHash('sha256').update(file).digest('hex') !== checksum.toString().split(/\s/)[0]) {
		throw new Error(`Checksum mismatch: ${url}`);
	}
	await mkdir(dirname(path), { recursive: true });
	await writeFile(`${path}.part`, file);
	await rename(`${path}.part`, path);
	return true;
}
