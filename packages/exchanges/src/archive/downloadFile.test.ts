import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { downloadFile } from './downloadFile.ts';

const URL = 'https://example.com/day.zip';
const BODY = 'trades of the day';
const SHA256 = createHash('sha256').update(BODY).digest('hex');

let dir: string;
let path: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'tapelog-download-'));
	path = join(dir, 'archive', 'day.zip');
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
	rmSync(dir, { recursive: true, force: true });
});

/** Answers with the given files, 404 for the rest. */
function serve(files: Record<string, string | number>) {
	const fetch = vi.fn(async (url: string) => {
		const file = files[url];
		if (file === undefined) return new Response(null, { status: 404 });
		return typeof file === 'number' ? new Response(null, { status: file }) : new Response(file);
	});
	vi.stubGlobal('fetch', fetch);
	return fetch;
}

it('saves a file whose checksum matches, and does not download it again', async () => {
	const fetch = serve({ [URL]: BODY, [`${URL}.CHECKSUM`]: `${SHA256}  day.zip\n` });
	expect(await downloadFile(URL, path, { name: 'Test', sha256Url: `${URL}.CHECKSUM` })).toBe(true);
	expect(readFileSync(path, 'utf8')).toBe(BODY);
	expect(existsSync(`${path}.part`)).toBe(false);
	expect(await downloadFile(URL, path, { name: 'Test', sha256Url: `${URL}.CHECKSUM` })).toBe(true);
	expect(fetch).toHaveBeenCalledTimes(2);
});

it('saves a file without a checksum when none is expected', async () => {
	serve({ [URL]: BODY });
	expect(await downloadFile(URL, path, { name: 'Test' })).toBe(true);
	expect(readFileSync(path, 'utf8')).toBe(BODY);
});

it('reports an unpublished file or checksum', async () => {
	serve({ [URL]: BODY });
	expect(await downloadFile(`${URL}.missing`, path, { name: 'Test' })).toBe(false);
	expect(await downloadFile(URL, path, { name: 'Test', sha256Url: `${URL}.CHECKSUM` })).toBe(false);
	expect(existsSync(path)).toBe(false);
});

it('refuses a file whose checksum differs', async () => {
	serve({ [URL]: `${BODY}!`, [`${URL}.CHECKSUM`]: SHA256 });
	await expect(downloadFile(URL, path, { name: 'Test', sha256Url: `${URL}.CHECKSUM` })).rejects.toThrow(
		'Checksum mismatch',
	);
	expect(existsSync(path)).toBe(false);
});

it('tries again after a server error, then gives up', async () => {
	vi.useFakeTimers();
	const fetch = serve({ [URL]: 503 });
	const download = downloadFile(URL, path, { name: 'Test' });
	const failed = expect(download).rejects.toThrow('Test 503');
	await vi.runAllTimersAsync();
	await failed;
	expect(fetch).toHaveBeenCalledTimes(4);

	fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
	fetch.mockResolvedValueOnce(new Response(BODY));
	const retried = downloadFile(URL, path, { name: 'Test' });
	await vi.runAllTimersAsync();
	expect(await retried).toBe(true);
});
