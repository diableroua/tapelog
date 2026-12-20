import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const ATTEMPTS = 4;

/** undefined when the file does not exist. */
async function get(url: string): Promise<Buffer | undefined> {
	for (let attempt = 1; ; attempt++) {
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(180_000) });
			if (response.status === 404) return undefined;
			if (!response.ok) throw new Error(`Binance archive ${response.status}`);
			return Buffer.from(await response.arrayBuffer());
		} catch (error) {
			if (attempt === ATTEMPTS) throw error;
			await sleep(1000 * 2 ** attempt);
		}
	}
}

/** Path of the archive for a day, downloaded once and checked. undefined when it is not published. */
export async function downloadDay(dir: string, base: string, symbol: string, day: string): Promise<string | undefined> {
	const name = `${symbol}-aggTrades-${day}.zip`;
	const path = join(dir, name);
	if (existsSync(path)) return path;
	const url = `${base}/${encodeURIComponent(symbol)}/${encodeURIComponent(name)}`;
	const [zip, checksum] = await Promise.all([get(url), get(`${url}.CHECKSUM`)]);
	if (!zip || !checksum) return undefined;
	const expected = checksum.toString().split(/\s/)[0];
	if (createHash('sha256').update(zip).digest('hex') !== expected) {
		throw new Error(`Checksum mismatch: ${name}`);
	}
	await mkdir(dir, { recursive: true });
	await writeFile(`${path}.part`, zip);
	await rename(`${path}.part`, path);
	return path;
}
