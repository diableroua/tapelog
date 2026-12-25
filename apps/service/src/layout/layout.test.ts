import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Layout } from '@tapelog/contracts';
import { expect, it, onTestFinished } from 'vitest';
import { LayoutFile } from './LayoutFile.ts';
import { parseLayout } from './parseLayout.ts';

const layout: Layout = {
  version: 1,
  root: {
    dir: 'column',
    children: ['filters', { dir: 'row', children: ['a', 'b'], sizes: [1, 2] }],
    sizes: [1, 9],
  },
  closed: ['marks'],
};

it('accepts only layouts of the known shape', () => {
  expect(parseLayout(layout)).toEqual(layout);
  expect(parseLayout({ version: 1, root: null, closed: [] })).toEqual({
    version: 1,
    root: null,
    closed: [],
  });
  const split = (children: unknown[], sizes: unknown[] = children.map(() => 1)) => ({
    dir: 'row',
    children,
    sizes,
  });
  /** `splits` nested splits, each with a window of its own: splits + 1 windows. */
  const chain = (splits: number): unknown =>
    Array.from({ length: splits }, (_, i) => i).reduce<unknown>(
      (node, i) => split([`w${i}`, node]),
      'last',
    );
  const bad = [
    null,
    'a',
    { ...layout, version: 2 },
    { ...layout, closed: 'marks' },
    { ...layout, closed: [7] },
    { ...layout, root: '' },
    { ...layout, root: 'x'.repeat(65) },
    { ...layout, root: { ...split(['a', 'b']), dir: 'diagonal' } },
    { ...layout, root: split([]) },
    { ...layout, root: split(['a']) },
    { ...layout, root: split(['a', 'b'], [1]) },
    { ...layout, root: split(['a', 'b'], [1, 0]) },
    { ...layout, root: split(['a', 'b'], [1, null]) },
    { ...layout, root: split(['a', 'a']) },
    { ...layout, root: split(['a', 5]) },
    { ...layout, root: split(Array.from({ length: 65 }, (_, i) => `w${i}`)) },
    { ...layout, root: chain(64) },
  ];
  for (const value of bad) expect(parseLayout(value)).toBeNull();
  // The deepest tree of 64 windows: every split holds one window and the next split.
  expect(parseLayout({ ...layout, root: chain(63) })).toEqual({ ...layout, root: chain(63) });
});

it('keeps the layout in a file and reads a missing or broken one as none', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tapelog-layout-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'layout.json');
  const file = new LayoutFile(path);
  expect(file.read()).toBeNull();
  file.write(layout);
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(layout);
  expect(new LayoutFile(path).read()).toEqual(layout);
  const changed = { ...layout, closed: [] };
  file.write(changed);
  expect(file.read()).toEqual(changed);
  expect(readdirSync(dirname(path))).toEqual(['layout.json']);
  writeFileSync(path, '{"version":1,');
  expect(file.read()).toBeNull();
  writeFileSync(path, JSON.stringify({ ...layout, version: 0 }));
  expect(file.read()).toBeNull();
});

it('leaves the old layout file whole when writing a new one fails', () => {
  // Rule: the write is whole or not at all (LayoutFile.write), so a failed save leaves the file alone (docs/spec.md).
  const dir = mkdtempSync(join(tmpdir(), 'tapelog-layout-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'layout.json');
  const file = new LayoutFile(path);
  file.write(layout);
  // The new layout goes to a temp file first: a folder in its place makes writing fail before the old file is touched.
  mkdirSync(`${path}.${process.pid}.tmp`);
  expect(() => file.write({ ...layout, closed: [] })).toThrow(/EISDIR|EPERM/);
  expect(file.read()).toEqual(layout);
});
