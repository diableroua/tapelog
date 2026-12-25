import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { expect, it } from 'vitest';
import { EventStream } from './EventStream.ts';

/** A page whose unsent bytes we set: `writableLength` is what Node holds back for a client that stopped reading. */
class Page extends EventEmitter {
  writableLength = 0;

  written: string[] = [];

  isDestroyed = false;

  writeHead() {
    return this;
  }

  write(text: string) {
    this.written.push(text);
    return true;
  }

  end() {}

  destroy() {
    this.isDestroyed = true;
    this.emit('close');
  }
}

const MB8 = 8 * 1024 * 1024;

it('drops a page that stopped reading once it holds more than 8 MB, and keeps sending to the others', () => {
  const stream = new EventStream<number>();
  const [stuck, full, reading] = [new Page(), new Page(), new Page()];
  for (const page of [stuck, full, reading]) stream.add(page as unknown as ServerResponse);
  stuck.writableLength = MB8 + 1;
  full.writableLength = MB8; // at the limit, not past it
  stream.send(1);
  expect(stuck.isDestroyed).toBe(true);
  expect(full.isDestroyed).toBe(false);
  expect(stuck.written).toEqual([': open\n\n']);
  expect(full.written).toEqual([': open\n\n', 'data: 1\n\n']);
  expect(reading.written).toEqual([': open\n\n', 'data: 1\n\n']);
  // A dropped page gets nothing more, even after it catches up.
  stuck.writableLength = 0;
  stream.send(2);
  expect(stuck.written).toEqual([': open\n\n']);
  expect(reading.written).toEqual([': open\n\n', 'data: 1\n\n', 'data: 2\n\n']);
});
