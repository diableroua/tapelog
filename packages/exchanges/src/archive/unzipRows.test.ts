import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { archiveFolder } from '../node/index.ts';
import { zipSingle } from './fixtures/zipSingle.ts';
import { unzipRows } from './unzipRows.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tapelog-zip-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const save = (zip: Buffer) => {
  writeFileSync(join(dir, 'day.zip'), zip);
  return archiveFolder(dir).open('day.zip');
};
const decoder = new TextDecoder();
/** Lines of different lengths, so that chunks of the inflated text end inside them. */
const lines = Array.from({ length: 40_000 }, (_, i) => `${i},${'x'.repeat(i % 37)}`);

it('gives the rows of a large file in batches that never cut a row', async () => {
  const zip = await save(zipSingle(`header\n${lines.join('\n')}\n`));
  const batches = await Array.fromAsync(unzipRows(zip, (text) => decoder.decode(text).split('\n')));
  expect(batches.length).toBeGreaterThan(1);
  const rows = batches.flat().filter((row) => row !== '' && row !== 'header');
  expect(rows).toEqual(lines);
});

it('gives the last row without a line end', async () => {
  const zip = await save(zipSingle('a\nb'));
  expect(await Array.fromAsync(unzipRows(zip, (text) => [decoder.decode(text)]))).toEqual([
    ['a\n'],
    ['b'],
  ]);
});

it('refuses a zip with more than one file', async () => {
  const zip = await save(zipSingle('a\n', 2));
  await expect(Array.fromAsync(unzipRows(zip, () => []))).rejects.toThrow(
    'Expected a zip with one file',
  );
});

it('says why a zip does not unpack', async () => {
  const zip = zipSingle('a\n');
  zip.fill(0xff, 42, 44); // the start of the packed data
  await expect(Array.fromAsync(unzipRows(await save(zip), () => []))).rejects.toThrow(
    'invalid block type',
  );
});

it('releases the file when the reader stops early', async () => {
  const zip = await save(zipSingle(`${lines.join('\n')}\n`));
  for await (const batch of unzipRows(zip, (text) => [text.length])) if (batch.length) break;
  // Windows refuses to delete a file that is still open.
  expect(() => rmSync(join(dir, 'day.zip'))).not.toThrow();
});
