import type { ServerResponse } from 'node:http';

/** A page that stopped reading is dropped. It reconnects by itself when it wakes up. */
const MAX_BUFFER = 8 * 1024 * 1024;

/** Sends the same updates to every open page. */
export class EventStream<T> {
  #clients = new Set<ServerResponse>();

  add(res: ServerResponse) {
    // no-transform: a server in between must not compress it, as that holds messages back until there are enough.
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
    });
    res.write(': open\n\n');
    this.#clients.add(res);
    res.on('close', () => this.#clients.delete(res));
  }

  send(update: T) {
    if (!this.#clients.size) return;
    const message = `data: ${JSON.stringify(update)}\n\n`;
    for (const client of this.#clients) {
      if (client.writableLength > MAX_BUFFER) client.destroy();
      else client.write(message);
    }
  }

  close() {
    for (const client of this.#clients) client.end();
  }
}
