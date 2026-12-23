import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// CLAUDE.md: core has no dependencies, DOM, Node API, timers or system clock; time comes only from data.
// The hook .claude/hooks/check-core.mjs checks edits made by tools, this checks every file on each test run.
const root = fileURLToPath(new URL('.', import.meta.url));
const files = (readdirSync(root, { recursive: true }) as string[])
	.map((path) => path.replaceAll('\\', '/'))
	.filter((path) => path.endsWith('.ts') && !path.endsWith('.test.ts'));

const RULES: [RegExp, string][] = [
	[/(?:\bfrom|\bimport|\bimport\(|\brequire\()\s*['"](?!\.\.?\/)/, 'import of a package or Node module'],
	[/\bDate\.now\b|\bnew Date\(\s*\)|\bperformance\.now\b/, 'system clock'],
	[/\bset(?:Timeout|Interval|Immediate)\b|\bqueueMicrotask\b/, 'timer'],
	[/\bMath\.random\b/, 'unseeded randomness'],
	[
		/\b(?:window|document|localStorage|process|globalThis)\.|\bfetch\(|\bWebSocket\b|\bBuffer\b/,
		'DOM, network or Node API',
	],
];

it('core code imports only its own files and uses no clock, timer, DOM or Node API', () => {
	expect(files).toContain('levels/levelOf.ts');
	const broken = files.flatMap((path) =>
		readFileSync(root + path, 'utf8')
			.split('\n')
			.flatMap((line, i) =>
				/^\s*(?:\/\/|\*|\/\*)/.test(line)
					? []
					: RULES.filter(([rule]) => rule.test(line)).map(([, name]) => `${path}:${i + 1} ${name}`),
			),
	);
	expect(broken).toEqual([]);
});
