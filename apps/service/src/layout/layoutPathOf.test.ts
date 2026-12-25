import { join } from 'node:path';
import { expect, it } from 'vitest';
import { layoutPathOf } from './layoutPathOf.ts';

// Rule: the layout is kept beside the database, in a file named after it (docs/spec.md, apps/service/CLAUDE.md).
it('names the layout file after the database, in its folder', () => {
  expect(layoutPathOf('data/tapelog.db')).toBe(join('data', 'tapelog.layout.json'));
  expect(layoutPathOf('/tmp/run-2/test.db')).toBe(join('/tmp/run-2', 'test.layout.json'));
  expect(layoutPathOf('data/tapelog')).toBe(join('data', 'tapelog.layout.json'));
  // Only the last extension of the file goes, never a dot in a folder.
  expect(layoutPathOf('my.data/tape.v2.db')).toBe(join('my.data', 'tape.v2.layout.json'));
  expect(layoutPathOf('my.data/tapelog')).toBe(join('my.data', 'tapelog.layout.json'));
});
