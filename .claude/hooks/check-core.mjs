// Keeps packages/core pure: no external imports, clock, timers, DOM or Node API.
import { readFileSync } from 'node:fs';

const { tool_input } = JSON.parse(readFileSync(0, 'utf8'));
const file = (tool_input?.file_path ?? '').replaceAll('\\', '/');
if (!/packages\/core\/src\/.*\.ts$/.test(file) || file.endsWith('.test.ts')) process.exit(0);

const rules = [
  [/(?:\bfrom|\bimport|\bimport\(|\brequire\()\s*['"](?!\.)/, 'external import'],
  [/\bDate\.now\b|\bnew Date\(\s*\)|\bperformance\.now\b/, 'system clock'],
  [/\bset(?:Timeout|Interval|Immediate)\b/, 'timer'],
  [/\bMath\.random\b/, 'unseeded randomness'],
  [
    /\b(?:window|document|localStorage|process)\.|\bfetch\(|\bnew WebSocket\b/,
    'DOM, network or Node API',
  ],
];

const errors = readFileSync(file, 'utf8')
  .split('\n')
  .flatMap((line, i) =>
    /^\s*(?:\/\/|\*|\/\*)/.test(line)
      ? []
      : rules.filter(([re]) => re.test(line)).map(([, name]) => `${file}:${i + 1} ${name}`),
  );

if (errors.length) {
  console.error(`core must stay pure (see CLAUDE.md):\n${errors.join('\n')}`);
  process.exit(2);
}
