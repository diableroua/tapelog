import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// CLAUDE.md: core has no dependencies, DOM, Node API, timers or system clock; time comes only from data.
// The hook .claude/hooks/check-core.mjs checks edits made by tools, this checks every file on each test run.
const root = fileURLToPath(new URL('.', import.meta.url));
const files = (readdirSync(root, { recursive: true }) as string[])
  .map((path) => path.replaceAll('\\', '/'))
  .filter((path) => path.endsWith('.ts') && !path.endsWith('.test.ts'));

// Each rule is matched against the whole file, so `\s*` also crosses line ends.
const RULES: [RegExp, string][] = [
  [
    /(?:\bfrom|\bimport|\bimport\s*\(|\brequire\s*\()\s*['"`](?!\.\.?\/)/g,
    'import of a package or Node module',
  ],
  [
    // A Date made from data, new Date(ts), is allowed; Date() and new Date without arguments read the clock.
    /\bDate\s*\.\s*now\b|(?<!\bnew\s+)\bDate\s*\(|\bnew\s+Date\s*(?:\(\s*\)|(?!\s*\())|\bperformance\s*\.\s*now\b/g,
    'system clock',
  ],
  [/\bset(?:Timeout|Interval|Immediate)\b|\bqueueMicrotask\b|\brequestAnimationFrame\b/g, 'timer'],
  [/\bMath\s*\.\s*random\b|\bcrypto\s*\./g, 'unseeded randomness'],
  [
    /\b(?:window|document|localStorage|process|globalThis)\s*\.|\bfetch\s*\(|\bWebSocket\b|\bBuffer\b/g,
    'DOM, network or Node API',
  ],
];

/** Comments blanked out, line ends kept so that positions keep their line; strings are kept for imports. */
const withoutComments = (source: string) =>
  source.replace(
    /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (token) => (token.startsWith('/') ? token.replace(/[^\n]/g, ' ') : token),
  );

/** The broken rules of a source, as `line rule`. */
function violations(source: string): string[] {
  const code = withoutComments(source);
  return RULES.flatMap(([rule, name]) =>
    [...code.matchAll(rule)].map(
      (match) => `${code.slice(0, match.index).split('\n').length} ${name}`,
    ),
  );
}

describe('the check of core sources', () => {
  it.each([
    ['const t = Date.now();', '1 system clock'],
    ['const t = Date\n\t.now();', '1 system clock'],
    ['const s = Date();', '1 system clock'],
    ['const d = new Date();', '1 system clock'],
    ['const d = new Date;', '1 system clock'],
    ['const d = new\n\tDate(\n);', '1 system clock'],
    ['const t = performance.now();', '1 system clock'],
    ['const id = crypto.randomUUID();', '1 unseeded randomness'],
    ['const r = Math\n\t.random();', '1 unseeded randomness'],
    ['setTimeout(() => {}, 1);', '1 timer'],
    ["import { readFileSync } from 'node:fs';", '1 import of a package or Node module'],
    ["import {\n\treadFileSync,\n} from\n\t'node:fs';", '3 import of a package or Node module'],
    ["const m = await import(\n\t'node:fs');", '1 import of a package or Node module'],
    ['const p = process\n\t.env;', '1 DOM, network or Node API'],
    ["const r = await fetch(\n\t'x');", '1 DOM, network or Node API'],
    ['const a = 1;\nconst b = Buffer.from([]);', '2 DOM, network or Node API'],
  ])('finds the violation in %j', (source, found) => {
    expect(violations(source)).toEqual([found]);
  });

  it.each([
    ["import { DAY } from './time.ts';"],
    ["export * from '../params.ts';"],
    ['const day = new Date(ts).toISOString();'],
    ['const day = new Date(\n\tts,\n).toISOString();'],
    ['const start = Date.UTC(2026, 0, 1);'],
    ['// Date.now() would read the clock\nconst a = 1;'],
    ['/**\n * Never setTimeout or new Date() here.\n */\nconst a = 1;'],
    ["const text = 'see http://example.com';"],
    ['const updated = lastDateSeen(ts);'],
  ])('lets %j pass', (source) => {
    expect(violations(source)).toEqual([]);
  });
});

it('core code imports only its own files and uses no clock, timer, DOM or Node API', () => {
  expect(files).toContain('levels/levelOf.ts');
  const broken = files.flatMap((path) =>
    violations(readFileSync(root + path, 'utf8')).map((found) => `${path}:${found}`),
  );
  expect(broken).toEqual([]);
});
