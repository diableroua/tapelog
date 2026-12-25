import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { archiveFolder } from '../node/index.ts';
import type { ArchiveFiles } from './ArchiveFiles.ts';
import { downloadFile } from './downloadFile.ts';

const URL = 'https://example.com/day.zip';
const BODY = 'trades of the day';
const SHA256 = createHash('sha256').update(BODY).digest('hex');

let dir: string;
let path: string;
let files: ArchiveFiles;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tapelog-download-'));
  path = join(dir, 'archive', 'day.zip');
  files = archiveFolder(join(dir, 'archive'));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

/** Answers with the given files, 404 for the rest. */
function serve(bodies: Record<string, string | number>) {
  const fetch = vi.fn(async (url: string) => {
    const file = bodies[url];
    if (file === undefined) return new Response(null, { status: 404 });
    return typeof file === 'number' ? new Response(null, { status: file }) : new Response(file);
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

/**
 * Moves fake time on until the check passes, letting real file operations finish in between. Checks look only at the
 * end, so 2 s steps are enough; four stalls and the waits between them take 54 s, which would be 108 smaller steps.
 */
const until = (check: () => void) =>
  vi.waitFor(
    async () => {
      await vi.advanceTimersByTimeAsync(2000);
      check();
    },
    { timeout: 4000, interval: 5 },
  );

it('saves a file whose checksum matches, and does not download it again', async () => {
  const fetch = serve({ [URL]: BODY, [`${URL}.CHECKSUM`]: `${SHA256}  day.zip\n` });
  expect(
    await downloadFile(URL, files, 'day.zip', { name: 'Test', sha256Url: `${URL}.CHECKSUM` }),
  ).toBe(true);
  expect(readFileSync(path, 'utf8')).toBe(BODY);
  expect(existsSync(`${path}.part`)).toBe(false);
  expect(
    await downloadFile(URL, files, 'day.zip', { name: 'Test', sha256Url: `${URL}.CHECKSUM` }),
  ).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('saves a file without a checksum when none is expected', async () => {
  serve({ [URL]: BODY });
  expect(await downloadFile(URL, files, 'day.zip', { name: 'Test' })).toBe(true);
  expect(readFileSync(path, 'utf8')).toBe(BODY);
});

it('reports an unpublished file or checksum', async () => {
  serve({ [URL]: BODY });
  expect(await downloadFile(`${URL}.missing`, files, 'day.zip', { name: 'Test' })).toBe(false);
  expect(
    await downloadFile(URL, files, 'day.zip', { name: 'Test', sha256Url: `${URL}.CHECKSUM` }),
  ).toBe(false);
  expect(existsSync(path)).toBe(false);
});

it('refuses a file whose checksum differs', async () => {
  serve({ [URL]: `${BODY}!`, [`${URL}.CHECKSUM`]: SHA256 });
  await expect(
    downloadFile(URL, files, 'day.zip', { name: 'Test', sha256Url: `${URL}.CHECKSUM` }),
  ).rejects.toThrow('Checksum mismatch');
  expect(existsSync(path)).toBe(false);
});

it('tries again after a server error, then gives up', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const fetch = serve({ [URL]: 503 });
  let error: unknown;
  downloadFile(URL, files, 'day.zip', { name: 'Test' }).catch((reason: unknown) => {
    error = reason;
  });
  await until(() => expect(error).toBeDefined());
  expect(String(error)).toContain('Test 503');
  expect(fetch).toHaveBeenCalledTimes(4);

  fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
  fetch.mockResolvedValueOnce(new Response(BODY));
  let isSaved: boolean | undefined;
  void downloadFile(URL, files, 'day.zip', { name: 'Test' }).then((result) => {
    isSaved = result;
  });
  await until(() => expect(isSaved).toBe(true));
  expect(readFileSync(path, 'utf8')).toBe(BODY);
});

/** A body whose chunks the test sends one by one. */
function controlledBody() {
  let control!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      control = controller;
    },
  });
  return {
    body,
    send: (text: string) => control.enqueue(new TextEncoder().encode(text)),
    end: () => control.close(),
  };
}

it('writes the body to the part file while it arrives', async () => {
  const { body, send, end } = controlledBody();
  vi.stubGlobal('fetch', async () => new Response(body));
  const download = downloadFile(URL, files, 'day.zip', { name: 'Test' });
  send('trades of ');
  await vi.waitFor(() => expect(readFileSync(`${path}.part`, 'utf8')).toBe('trades of '));
  expect(existsSync(path)).toBe(false);
  send('the day');
  end();
  expect(await download).toBe(true);
  expect(readFileSync(path, 'utf8')).toBe(BODY);
});

it('checks the checksum of a streamed body', async () => {
  const { body, send, end } = controlledBody();
  serve({ [`${URL}.CHECKSUM`]: SHA256 });
  const fetch = vi.mocked(globalThis.fetch);
  fetch
    .mockImplementationOnce(async () => new Response(SHA256))
    .mockImplementationOnce(async () => new Response(body));
  const download = downloadFile(URL, files, 'day.zip', {
    name: 'Test',
    sha256Url: `${URL}.CHECKSUM`,
  });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  send('trades of the night');
  end();
  await expect(download).rejects.toThrow('Checksum mismatch');
  expect(existsSync(path) || existsSync(`${path}.part`)).toBe(false);
});

it('starts again when nothing arrives for a while', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const stalled = controlledBody();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(stalled.body))
    .mockResolvedValueOnce(new Response(BODY));
  vi.stubGlobal('fetch', fetch);
  const download = downloadFile(URL, files, 'day.zip', { name: 'Test', stallMs: 10_000 });
  stalled.send('trades');
  await vi.waitFor(() => expect(readFileSync(`${path}.part`, 'utf8')).toBe('trades'));
  await vi.advanceTimersByTimeAsync(9_000);
  expect(fetch).toHaveBeenCalledTimes(1);
  await until(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(await download).toBe(true);
  expect(readFileSync(path, 'utf8')).toBe(BODY);
});

it('gives up a download that keeps stalling, with the reason', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('fetch', async () => new Response(controlledBody().body));
  let error: unknown;
  downloadFile(URL, files, 'day.zip', { name: 'Test', stallMs: 10_000 }).catch(
    (reason: unknown) => {
      error = reason;
    },
  );
  await until(() => expect(error).toBeDefined());
  expect(String(error)).toContain('Test sent nothing for 10 s');
  expect(existsSync(path)).toBe(false);
});

it('removes the part file when the last attempt fails', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const fetch = vi.fn(async () => {
    const stalled = controlledBody();
    stalled.send('trades');
    return new Response(stalled.body);
  });
  vi.stubGlobal('fetch', fetch);
  let error: unknown;
  downloadFile(URL, files, 'day.zip', { name: 'Test', stallMs: 10_000 }).catch(
    (reason: unknown) => {
      error = reason;
    },
  );
  await vi.waitFor(() => expect(readFileSync(`${path}.part`, 'utf8')).toBe('trades'));
  await until(() => expect(error).toBeDefined());
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(existsSync(`${path}.part`)).toBe(false);
});

it('waits for a slow download as long as data keeps coming', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { body, send, end } = controlledBody();
  const fetch = vi.fn(async () => new Response(body));
  vi.stubGlobal('fetch', fetch);
  const part = `${path}.part`;
  const download = downloadFile(URL, files, 'day.zip', { name: 'Test' });
  // Ten minutes in all, far beyond any fixed timeout, but never a minute without data.
  for (let i = 1; i <= 20; i++) {
    send('x');
    await vi.waitFor(() => expect(readFileSync(part, 'utf8')).toHaveLength(i), {
      interval: 5,
    });
    await vi.advanceTimersByTimeAsync(30_000);
  }
  end();
  expect(await download).toBe(true);
  expect(readFileSync(path, 'utf8')).toBe('x'.repeat(20));
  expect(fetch).toHaveBeenCalledOnce();
});
