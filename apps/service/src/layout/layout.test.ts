import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Layout } from '@tapelog/contracts';
import { expect, it } from 'vitest';
import { LayoutFile } from './LayoutFile.ts';
import { parseLayout } from './parseLayout.ts';

const layout: Layout = {
	version: 1,
	root: { dir: 'column', children: ['filters', { dir: 'row', children: ['a', 'b'], sizes: [1, 2] }], sizes: [1, 9] },
	closed: ['marks'],
};

it('accepts only layouts of the known shape', () => {
	expect(parseLayout(layout)).toEqual(layout);
	expect(parseLayout({ version: 1, root: null, closed: [] })).toEqual({ version: 1, root: null, closed: [] });
	const split = (children: unknown[], sizes: unknown[] = children.map(() => 1)) => ({ dir: 'row', children, sizes });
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
		{ ...layout, root: split(['a', 'b'], [1]) },
		{ ...layout, root: split(['a', 'b'], [1, 0]) },
		{ ...layout, root: split(['a', 'b'], [1, null]) },
		{ ...layout, root: split(['a', 'a']) },
		{ ...layout, root: split(['a', 5]) },
		{ ...layout, root: split(Array.from({ length: 65 }, (_, i) => `w${i}`)) },
		{ ...layout, root: Array.from({ length: 9 }).reduce<unknown>((node) => split([node, 'b']), 'a') },
	];
	for (const value of bad) expect(parseLayout(value)).toBeNull();
});

it('keeps the layout in a file and reads a missing or broken one as none', () => {
	const path = join(mkdtempSync(join(tmpdir(), 'tapelog-layout-')), 'layout.json');
	const file = new LayoutFile(path);
	expect(file.read()).toBeNull();
	file.write(layout);
	expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(layout);
	expect(new LayoutFile(path).read()).toEqual(layout);
	writeFileSync(path, '{"version":1,');
	expect(file.read()).toBeNull();
	writeFileSync(path, JSON.stringify({ ...layout, version: 0 }));
	expect(file.read()).toBeNull();
});
