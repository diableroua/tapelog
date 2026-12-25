import { expect, it } from 'vitest';
import { stampLines } from './stampLines.ts';

/** A stamped output whose clock moves on by one second at each write. */
function output() {
  const written: string[] = [];
  const stream = { write: (chunk: string | Uint8Array) => written.push(String(chunk)) > 0 };
  let ts = Date.UTC(2026, 11, 24, 9, 30);
  stampLines(stream, () => {
    ts += 1000;
    return new Date(ts);
  });
  return { stream, text: () => written.join('') };
}

it('starts every line with the UTC time and keeps the indentation of a stack', () => {
  const { stream, text } = output();
  stream.write('Tapelog\n');
  stream.write('Error: x\n    at a.ts:1\n\n    at b.ts:2\n');
  expect(text()).toBe(
    [
      '2026-12-24T09:30:01.000Z Tapelog',
      '2026-12-24T09:30:02.000Z Error: x',
      '2026-12-24T09:30:02.000Z     at a.ts:1',
      '2026-12-24T09:30:02.000Z ',
      '2026-12-24T09:30:02.000Z     at b.ts:2',
      '',
    ].join('\n'),
  );
});

it('puts one time on a line written in parts, bytes too', () => {
  const { stream, text } = output();
  stream.write('one ');
  stream.write('');
  stream.write(Buffer.from('line\nnext'));
  stream.write('\n');
  expect(text()).toBe('2026-12-24T09:30:01.000Z one line\n2026-12-24T09:30:02.000Z next\n');
});
