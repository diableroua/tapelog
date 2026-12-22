import { createServer, type ServerResponse } from 'node:http';
import type { LiveUpdate } from '@tapelog/contracts';
import { BadRequest } from './BadRequest.ts';
import { createGuard } from './createGuard.ts';
import { EventStream } from './EventStream.ts';
import { createRoutes, type Services } from './routes.ts';
import { sendFile } from './sendFile.ts';

type Options = Services & {
	webRoot: string;
	port: number;
	/** Extra origins allowed to call the API, for the Vite dev server. */
	origins?: string[];
};

/** Interface files, API and live updates, for this computer only. */
export function startServer({ webRoot, port, origins = [], ...services }: Options) {
	const isAllowed = createGuard(port, origins);
	const routes = createRoutes(services);
	const stream = new EventStream<LiveUpdate>();

	const answer = async (route: string, params: URLSearchParams, res: ServerResponse) => {
		const reply = (code: number, body: unknown) =>
			res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
		// A closed response is answered or abandoned: queries still waiting for it are skipped, and fail with the reason.
		const abandoned = new AbortController();
		res.once('close', () => abandoned.abort());
		try {
			const handle = Object.hasOwn(routes, route) ? routes[route] : undefined;
			if (!handle) throw new BadRequest('Unknown request');
			reply(200, await handle(params, abandoned.signal));
		} catch (error) {
			if (abandoned.signal.aborted && error === abandoned.signal.reason) return; // nobody waits for it
			if (error instanceof BadRequest) return reply(400, { error: error.message });
			console.error(error);
			reply(500, { error: 'Internal error' });
		}
	};

	const server = createServer((req, res) => {
		if (!isAllowed(req)) return void res.writeHead(403).end();
		const url = URL.parse(req.url ?? '/', `http://${req.headers.host}`);
		if (!url) return void res.writeHead(400).end();
		const { pathname, searchParams } = url;
		if (pathname === '/api/stream') stream.add(res);
		else if (pathname.startsWith('/api/')) void answer(`${req.method} ${pathname}`, searchParams, res);
		else void sendFile(webRoot, pathname, res);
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
