import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const SKIPPED = new Set(['node_modules', '.git', 'data', 'dist', '.next']);
/** A folder or file in backticks: has a slash or a known extension. */
const PATH = /`([\w.][\w./-]*(?:\/|\/[\w.-]+|\.(?:tsx?|mjs|css|md)))`/g;
/** Kinds of files, not particular ones. */
const KINDS = new Set(['.tsx']);

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir || '.', { withFileTypes: true })) {
    if (SKIPPED.has(entry.name)) continue;
    const path = dir + entry.name;
    yield `/${path}`;
    if (entry.isDirectory()) yield* walk(`${path}/`);
  }
}

const paths = [...walk('')];
const guides = paths.filter((path) => /\/(CLAUDE|SKILL)\.md$/.test(path));

it.each(guides)('%s mentions only existing paths', (guide) => {
  const module = guide.slice(0, guide.lastIndexOf('/') + 1);
  const mentioned = [...readFileSync(`.${guide}`, 'utf8').matchAll(PATH)].map((match) => match[1]!);
  const exists = (path: string) =>
    paths.includes(`/${path}`) ||
    paths.some((known) => known.startsWith(module) && known.endsWith(`/${path}`));
  expect(mentioned.filter((path) => !KINDS.has(path) && !exists(path.replace(/\/$/, '')))).toEqual(
    [],
  );
});
