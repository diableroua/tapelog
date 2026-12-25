import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { extname, join, normalize } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
};

/** Sends a file of the interface. */
export async function sendFile(root: string, pathname: string, res: ServerResponse) {
  const path = normalize(pathname === '/' ? '/index.html' : pathname);
  const type = TYPES[extname(path)];
  const body =
    type && !path.includes('..')
      ? await readFile(join(root, path)).catch(() => undefined)
      : undefined;
  if (!body) {
    res.writeHead(404).end('Not found');
    return;
  }
  res
    .writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-cache' })
    .end(body);
}
