import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { MARKETS, type Market, type SeriesRow, type Status } from './api.ts';
import type { LevelReader } from './level-worker.ts';
import { withMoves, type LevelQuery } from './queries.ts';
import type { Storage } from './storage.ts';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const MAX_SERIES = 500;

class BadRequest extends Error {}

type Options = {
	storage: Storage;
	levels: LevelReader;
	webRoot: string;
	port: number;
	/** Extra origins allowed to call the API, for the Vite dev server. */
	origins?: string[];
	status: () => Status[];
};

export function startServer({ storage, levels, webRoot, port, origins = [], status }: Options) {
	const clients = new Set<ServerResponse>();
	const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
	const allowedOrigins = new Set([...hosts.map((h) => `http://${h}`), ...origins]);

	const number = (url: URL, name: string) => {
		const value = Number(url.searchParams.get(name) ?? NaN);
		if (!Number.isFinite(value)) throw new BadRequest(`Invalid ${name}`);
		return value;
	};
	const marketOf = (id: number): Market => {
		const market = MARKETS[id];
		if (!market) throw new BadRequest('Unknown market');
		return market;
	};
	const readLevels = (url: URL, level?: number) => {
		const market = marketOf(number(url, 'market'));
		const step = number(url, 'step');
		if (!market.steps.includes(step)) throw new BadRequest('Unknown step');
		const query: LevelQuery = {
			fromTs: number(url, 'from'),
			toTs: number(url, 'to'),
			step,
			xBps: number(url, 'x'),
			horizonMs: number(url, 'horizon'),
		};
		return levels.read(market, query, level);
	};
	const marksOf = (market: number) => storage.marks(market).map((mark) => withMoves(storage, mark));

	async function api(req: IncomingMessage, url: URL): Promise<unknown> {
		const route = `${req.method} ${url.pathname}`;
		if (route === 'GET /api/status') return status();
		if (route === 'GET /api/levels') return readLevels(url);
		if (route === 'GET /api/level') return readLevels(url, number(url, 'level'));
		if (route === 'GET /api/series') {
			const { id } = marketOf(number(url, 'market'));
			return storage.series(id, number(url, 'from'), number(url, 'to'), number(url, 'minUsd'), MAX_SERIES);
		}
		if (route === 'GET /api/marks') return marksOf(marketOf(number(url, 'market')).id);
		if (route === 'POST /api/marks') {
			const { id } = marketOf(number(url, 'market'));
			const direction = number(url, 'direction');
			if (direction !== 1 && direction !== -1) throw new BadRequest('Invalid direction');
			const { lastTs, price, connected } = status().find((s) => s.market === id)!;
			if (!connected || lastTs === null || price === null) throw new BadRequest('No live price');
			storage.addMark({ market: id, ts: lastTs, price, direction });
			return marksOf(id);
		}
		if (route === 'DELETE /api/marks') {
			storage.deleteMark(number(url, 'id'));
			return marksOf(marketOf(number(url, 'market')).id);
		}
		throw new BadRequest('Unknown request');
	}

	async function file(pathname: string, res: ServerResponse) {
		const path = normalize(pathname === '/' ? '/index.html' : pathname);
		const type = TYPES[extname(path)];
		try {
			if (!type || path.includes('..')) throw new Error();
			const body = await readFile(join(webRoot, path));
			res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-cache' }).end(body);
		} catch {
			res.writeHead(404).end('Not found');
		}
	}

	const server = createServer(async (req, res) => {
		// Host protects from DNS rebinding, Origin from requests by other sites.
		const { host = '', origin } = req.headers;
		const isForeign = origin !== undefined ? !allowedOrigins.has(origin) : req.method !== 'GET';
		if (!hosts.includes(host) || isForeign) return void res.writeHead(403).end();
		const url = new URL(req.url ?? '/', `http://${host}`);
		if (!url.pathname.startsWith('/api/')) return file(url.pathname, res);
		if (url.pathname === '/api/stream') {
			res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
			res.write(': open\n\n');
			clients.add(res);
			req.on('close', () => clients.delete(res));
			return;
		}
		const reply = (code: number, body: unknown) =>
			res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
		try {
			reply(200, await api(req, url));
		} catch (error) {
			const isBad = error instanceof BadRequest;
			if (!isBad) console.error(error);
			reply(isBad ? 400 : 500, { error: isBad ? error.message : 'Internal error' });
		}
	});
	server.listen(port, '127.0.0.1');

	return {
		server,
		send(update: { status: Status[]; series: SeriesRow[] }) {
			const message = `data: ${JSON.stringify(update)}\n\n`;
			for (const client of clients) client.write(message);
		},
		close() {
			for (const client of clients) client.end();
			server.close();
		},
	};
}
