import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Layout, LevelRow, LevelsView, Status, Ticker, Venue } from '@tapelog/contracts';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { openStorage } from '../storage/index.ts';
import { market } from '../testing/market.ts';
import { createGuard } from './createGuard.ts';
import { startServer } from './startServer.ts';

const PORT = 18_377;
const live: Status = { market: 0, connected: true, lastTs: 5000, price: 100, loadingTs: null, error: null, gaps: [] };
const row = { level: 5000, price: 50_000 } as LevelRow;
const view: LevelsView = {
	columns: [{ market: 0, shift: 0, offset: 0, rows: [row], gaps: [], isIncomplete: false }],
	summary: [],
};
const levels = { view: vi.fn(async () => view), detail: vi.fn(async () => ({ visits: [], series: [] })) };
const ticker: Ticker = { symbol: 'SOLUSDC', base: 'SOL', contractSize: null, tickSize: 0.01, price: 60, volumeUsd: 1 };
const eth = { ...market, id: 1, symbol: 'ETHUSDT', base: 'ETH' };
const venues: Venue[] = [
	{ exchange: 'Binance', type: 'usdm' },
	{ exchange: 'Bybit', type: 'usdm' },
	{ exchange: 'Binance', type: 'spot' },
];
const recorder = {
	venues: () => venues,
	markets: vi.fn(() => [market]),
	tickers: vi.fn(async () => [ticker]),
	add: vi.fn(async (_: Venue, symbol: string) => (symbol === 'ETHUSDT' ? eth : undefined)),
	stop: vi.fn(),
	status: () => [live],
	offline: (id: number) => (id === 0 ? [] : [{ fromTs: 0, toTs: 9 }]),
};
const layout = { read: vi.fn((): Layout | null => null), write: vi.fn() };
let app: ReturnType<typeof startServer>;

beforeAll(async () => {
	const storage = openStorage(':memory:');
	app = startServer({ storage, levels, recorder, layout, webRoot: import.meta.dirname, port: PORT });
	await vi.waitFor(() => expect((app.server.address() as AddressInfo | null)?.port).toBe(PORT));
});
afterAll(() => app.close());

/** Plain http: fetch does not allow changing Host and Origin. */
const call = (method: string, path: string, headers: Record<string, string> = {}, sent?: string) =>
	new Promise<{ code: number; body: string }>((resolve, reject) => {
		request({ host: '127.0.0.1', port: PORT, method, path, headers }, async (res) => {
			let body = '';
			for await (const chunk of res) body += chunk;
			resolve({ code: res.statusCode!, body });
		})
			.on('error', reject)
			.end(sent);
	});
const own = { origin: `http://127.0.0.1:${PORT}` };

it('lets in only its own pages', () => {
	const isAllowed = createGuard(1, ['http://dev']);
	const check = (method: string, host: string, origin?: string) =>
		isAllowed({ method, headers: { host, ...(origin && { origin }) } });
	expect(check('GET', '127.0.0.1:1')).toBe(true);
	expect(check('POST', 'localhost:1', 'http://dev')).toBe(true);
	expect(check('POST', '127.0.0.1:1')).toBe(false);
	expect(check('GET', 'evil.com')).toBe(false);
	expect(check('GET', '127.0.0.1:1', 'http://evil.com')).toBe(false);
	const crossSite = (mode: string) =>
		isAllowed({
			method: 'GET',
			headers: { host: '127.0.0.1:1', 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': mode },
		});
	expect(crossSite('no-cors')).toBe(false);
	expect(crossSite('navigate')).toBe(true);
});

it('answers requests and explains bad ones', async () => {
	expect(JSON.parse((await call('GET', '/api/status')).body)).toEqual([live]);
	const query = 'markets=0&from=1&to=2&x=20&horizon=60000';
	expect(JSON.parse((await call('GET', `/api/levels?${query}&step=50`)).body)).toEqual(view);
	expect(levels.view).toHaveBeenCalledWith(
		[expect.objectContaining({ id: 0 })],
		{ fromTs: 1, toTs: 2, step: 50, xBps: 20, horizonMs: 60_000 },
		{ offline: new Map([[0, []]]), signal: expect.any(AbortSignal) },
	);
	const errors = [
		[`/api/levels?${query}&step=33`, 'Unknown step'],
		['/api/levels?market=0&from=1&to=2&x=20&horizon=60000&step=50', 'Unknown market'],
		['/api/series?market=7&from=0&to=1&minUsd=0', 'Unknown market'],
		['/api/series?market=0&from=&to=1&minUsd=0', 'Invalid from'],
		['/api/tickers?exchange=Binance&type=margin', 'Unknown market type'],
		['/api/tickers?exchange=Bybit&type=spot', 'Unknown venue'],
		['/api/tickers?exchange=OKX&type=usdm', 'Unknown venue'],
		['/api/tickers?type=usdm', 'Unknown venue'],
		['/api/toString', 'Unknown request'],
	];
	for (const [path, error] of errors)
		expect(await call('GET', path!)).toEqual({ code: 400, body: JSON.stringify({ error }) });
	expect((await call('GET', '/api/status', { origin: 'http://evil.com' })).code).toBe(403);
});

it('gives the levels of several markets with a step they all offer', async () => {
	const coin = { ...market, id: 2, symbol: 'BTCUSD_PERP', steps: [10, 20, 50] };
	recorder.markets.mockReturnValue([market, eth, coin]);
	const query = 'from=1&to=2&x=20&horizon=60000';
	expect(JSON.parse((await call('GET', `/api/levels?markets=2,0&${query}&step=50`)).body)).toEqual(view);
	expect(levels.view).toHaveBeenLastCalledWith([coin, market], expect.objectContaining({ step: 50 }), {
		offline: new Map([
			[2, [{ fromTs: 0, toTs: 9 }]],
			[0, []],
		]),
		signal: expect.any(AbortSignal),
	});
	const errors = [
		[`markets=0,2&${query}&step=100`, 'Unknown step'], // not offered for market 2
		[`markets=0,7&${query}&step=50`, 'Unknown market'],
		[`markets=0,&${query}&step=50`, 'Unknown market'],
		[`markets=&${query}&step=50`, 'Unknown market'],
		[`markets=0,1,0&${query}&step=50`, 'Repeated market'],
	];
	for (const [path, error] of errors)
		expect(await call('GET', `/api/levels?${path}`)).toEqual({ code: 400, body: JSON.stringify({ error }) });
	recorder.markets.mockReset().mockReturnValue([market]);
});

/** Asks for a level and leaves before the answer; the query fails as `failure` says once it is abandoned. */
async function leave(failure: (signal: AbortSignal) => unknown) {
	let signal: AbortSignal | undefined;
	levels.detail.mockImplementationOnce((...args: unknown[]) => {
		signal = args[3] as AbortSignal;
		return new Promise((_, reject) => signal!.addEventListener('abort', () => reject(failure(signal!))));
	});
	const req = request({
		host: '127.0.0.1',
		port: PORT,
		path: '/api/level?market=0&from=1&to=2&x=20&horizon=1&step=50&level=1',
	});
	req.on('error', () => {}).end();
	await vi.waitFor(() => expect(signal?.aborted).toBe(false));
	req.destroy();
	await vi.waitFor(() => expect(signal!.aborted).toBe(true));
	await new Promise((resolve) => setTimeout(resolve, 10)); // the rejection is handled
}

it('tells the level reader when the client stops waiting, and still logs real errors', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	await leave((signal) => signal.reason);
	expect(log).not.toHaveBeenCalled();
	await leave(() => new Error('disk failed'));
	expect(log).toHaveBeenCalledWith(new Error('disk failed'));
	log.mockRestore();
});

it('survives an address that cannot be parsed', async () => {
	expect((await call('GET', '//')).code).toBe(400);
	expect((await call('GET', '/api/status')).code).toBe(200);
});

it('adds and stops tickers of any connected exchange', async () => {
	expect(JSON.parse((await call('GET', '/api/venues')).body)).toEqual(venues);
	expect(JSON.parse((await call('GET', '/api/tickers?exchange=Bybit&type=usdm')).body)).toEqual([ticker]);
	expect(recorder.tickers).toHaveBeenCalledWith({ exchange: 'Bybit', type: 'usdm' });
	const add = '/api/markets?exchange=Binance&type=usdm&symbol=';
	expect(JSON.parse((await call('POST', `${add}ETHUSDT`, own)).body)).toEqual(eth);
	expect(recorder.add).toHaveBeenCalledWith({ exchange: 'Binance', type: 'usdm' }, 'ETHUSDT');
	expect((await call('POST', `${add}NO`, own)).body).toBe('{"error":"Unknown ticker"}');
	const unknown = await call('POST', '/api/markets?exchange=OKX&type=usdm&symbol=ETHUSDT', own);
	expect(unknown).toEqual({ code: 400, body: '{"error":"Unknown venue"}' });
	expect(recorder.add).toHaveBeenCalledTimes(2);
	expect((await call('DELETE', '/api/markets?market=0', own)).code).toBe(400);
	expect(recorder.stop).not.toHaveBeenCalled();
	recorder.markets.mockReturnValueOnce([market, eth]).mockReturnValueOnce([market, eth]);
	expect(JSON.parse((await call('DELETE', '/api/markets?market=1', own)).body)).toEqual([market]);
	expect(recorder.stop).toHaveBeenCalledWith(1);
});

it('adds and deletes marks', async () => {
	const added = JSON.parse((await call('POST', '/api/marks?market=0&direction=1', own)).body);
	expect(added[0].ts).toBeGreaterThan(Date.now() - 5000); // not the last trade at 5000
	expect(added).toMatchObject([
		{ market: 0, ts: expect.any(Number), price: 100, direction: 1, moves: [null, null, null] },
	]);
	expect((await call('DELETE', `/api/marks?market=0&id=${added[0].id}`, own)).body).toBe('[]');
});

it('hides internal errors and files outside the interface', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	levels.detail.mockRejectedValueOnce(new Error('secret'));
	const path = '/api/level?market=0&from=1&to=2&x=20&horizon=1&step=50&level=1';
	expect(await call('GET', path)).toEqual({ code: 500, body: '{"error":"Internal error"}' });
	log.mockRestore();
	for (const file of ['/startServer.ts', '/..%2f..%2fpackage.json', '/missing.js']) {
		expect((await call('GET', file)).code).toBe(404);
	}
});

it('keeps the layout of the windows', async () => {
	expect(await call('GET', '/api/layout')).toEqual({ code: 200, body: 'null' });
	const saved: Layout = { version: 1, root: { dir: 'row', children: ['a', 'b'], sizes: [0.3, 0.7] }, closed: ['c'] };
	const put = (body: string, headers = own) => call('PUT', '/api/layout', headers, body);
	expect(await put(JSON.stringify({ ...saved, extra: 1 }))).toEqual({ code: 200, body: JSON.stringify(saved) });
	expect(layout.write).toHaveBeenCalledWith(saved);
	layout.read.mockReturnValueOnce(saved);
	expect(JSON.parse((await call('GET', '/api/layout')).body)).toEqual(saved);
	const errors = [
		['{', 'Invalid JSON'],
		[JSON.stringify({ ...saved, version: 2 }), 'Invalid layout'],
		[JSON.stringify({ ...saved, root: { dir: 'row', children: ['a'], sizes: [] } }), 'Invalid layout'],
		[JSON.stringify({ ...saved, closed: ['x'.repeat(40_000)] }), 'Request too large'],
	];
	for (const [body, error] of errors)
		expect(await put(body!)).toEqual({ code: 400, body: JSON.stringify({ error }) });
	expect((await put(JSON.stringify(saved), {} as typeof own)).code).toBe(403);
	expect((await put(JSON.stringify(saved), { origin: 'http://evil.com' })).code).toBe(403);
	expect(layout.write).toHaveBeenCalledTimes(1);
});

it('says nothing about a layout whose sender went away', async () => {
	layout.write.mockClear();
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const req = request({
		host: '127.0.0.1',
		port: PORT,
		method: 'PUT',
		path: '/api/layout',
		headers: { ...own, 'content-length': '1000' },
	});
	req.on('error', () => {});
	req.write('{"version":1,');
	await new Promise((resolve) => setTimeout(resolve, 50));
	req.destroy();
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(log).not.toHaveBeenCalled();
	expect(layout.write).not.toHaveBeenCalled();
	log.mockRestore();
});
