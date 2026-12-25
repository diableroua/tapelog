import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { LiveUpdate } from '@tapelog/contracts';
import { BadRequest } from './BadRequest.ts';
import { createGuard } from './createGuard.ts';
import { EventStream } from './EventStream.ts';
import { createRoutes, type Services } from './routes.ts';
import { sendFile } from './sendFile.ts';

/** The only body is a layout: a few KB. */
const MAX_BODY = 32_768;

/** The client went away while sending its request: nobody waits for an answer. */
class Aborted extends Error {}

/** The JSON body of a request. Reads it whole even when it is refused, so that the refusal reaches the client. */
async function readBody(req: IncomingMessage): Promise<unknown> {
  req.setEncoding('utf8');
  let text = '';
  try {
    for await (const chunk of req) if (text.length <= MAX_BODY) text += chunk;
  } catch {
    throw new Aborted();
  }
  if (text.length > MAX_BODY) throw new BadRequest('Request too large');
  try {
    return JSON.parse(text);
  } catch {
    throw new BadRequest('Invalid JSON');
  }
}

type Options = Services & {
  webRoot: string;
  /** 0 lets the system pick a free port, as tests do. */
  port: number;
  /** Extra origins allowed to call the API, for the Vite dev server. */
  origins?: string[];
};

/** Interface files, API and live updates, for this computer only. */
export function startServer({ webRoot, port, origins = [], ...services }: Options) {
  // Rebuilt from the real port once listening, which differs for port 0: requests come only after that.
  let isAllowed = createGuard(port, origins);
  const routes = createRoutes(services);
  const stream = new EventStream<LiveUpdate>();

  const answer = async (
    req: IncomingMessage,
    route: string,
    params: URLSearchParams,
    res: ServerResponse,
  ) => {
    const reply = (code: number, body: unknown) =>
      res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    // A closed response is answered or abandoned: queries still waiting for it are skipped, and fail with the reason.
    const abandoned = new AbortController();
    res.once('close', () => abandoned.abort());
    try {
      const handle = Object.hasOwn(routes, route) ? routes[route] : undefined;
      if (!handle) throw new BadRequest('Unknown request');
      const body = req.method === 'PUT' ? await readBody(req) : undefined;
      reply(200, await handle(params, abandoned.signal, body));
    } catch (error) {
      if (
        error instanceof Aborted ||
        (abandoned.signal.aborted && error === abandoned.signal.reason)
      )
        return; // nobody waits for it
      if (error instanceof BadRequest) {
        reply(400, { error: error.message });
        return;
      }
      console.error(error);
      reply(500, { error: 'Internal error' });
    }
  };

  const server = createServer((req, res) => {
    if (!isAllowed(req)) {
      res.writeHead(403).end();
      return;
    }
    const url = URL.parse(req.url ?? '/', `http://${req.headers.host}`);
    if (!url) {
      res.writeHead(400).end();
      return;
    }
    const { pathname, searchParams } = url;
    if (pathname === '/api/stream') stream.add(res);
    else if (pathname.startsWith('/api/'))
      void answer(req, `${req.method} ${pathname}`, searchParams, res);
    else void sendFile(webRoot, pathname, res);
  });
  server.once('listening', () => {
    isAllowed = createGuard((server.address() as AddressInfo).port, origins);
  });
  server.listen(port, '127.0.0.1');

  return {
    server,
    send: (update: LiveUpdate) => stream.send(update),
    close() {
      stream.close();
      server.close();
    },
  };
}
