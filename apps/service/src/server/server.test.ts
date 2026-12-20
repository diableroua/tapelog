import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Status, Ticker } from '@tapelog/contracts';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { openStorage } from '../storage/index.ts';
import { market } from '../testing/market.ts';
import { createGuard } from './createGuard.ts';
import { startServer } from './startServer.ts';

const PORT = 18_377;
const live: Status = { market: 0, connected: true, lastTs: 5000, price: 100, loadingTs: null, error: null, loaded: [] };
const levels = { rows: vi.fn(async () => []), detail: vi.fn(async () => ({ visits: [], series: [] })) };
const ticker: Ticker = { symbol: 'SOLUSDC', contractUsd: null, tickSize: 0.01, price: 60, volumeUsd: 1 };
const eth = { ...market, id: 1, symbol: 'ETHUSDT' };
const recorder = {
	markets: vi.fn(() => [market]),
	tickers: async () => [ticker],
	add: vi.fn(async (_: string, symbol: string) => (symbol === 'ETHUSDT' ? eth : undefined)),
	stop: vi.fn(),
	status: () => [live],
};
let app: ReturnType<typeof startServer>;

beforeAll(async () => {
	const storage = openStorage(':memory:');
	app = startServer({ storage, levels, recorder, webRoot: import.meta.dirname, port: PORT });
	await vi.waitFor(() => expect((app.server.address() as AddressInfo | null)?.port).toBe(PORT));
});
afterAll(() => app.close());

/** Plain http: fetch does not allow changing Host and Origin. */
const call = (method: string, path: string, headers: Record<string, string> = {}) =>
	new Promise<{ code: number; body: string }>((resolve, reject) => {
		request({ host: '127.0.0.1', port: PORT, method, path, headers }, async (res) => {
			let body = '';
			for await (const chunk of res) body += chunk;
			resolve({ code: res.statusCode!, body });
		})
			.on('error', reject)
			.end();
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
	const query = 'market=0&from=1&to=2&x=20&horizon=60000';
	expect((await call('GET', `/api/levels?${query}&step=50`)).code).toBe(200);
	expect(levels.rows).toHaveBeenCalledWith(expect.objectContaining({ id: 0 }), {
		fromTs: 1,
		toTs: 2,
		step: 50,
		xBps: 20,
		horizonMs: 60_000,
	});
	const errors = [
		[`/api/levels?${query}&step=33`, 'Unknown step'],
		['/api/series?market=7&from=0&to=1&minUsd=0', 'Unknown market'],
		['/api/series?market=0&from=&to=1&minUsd=0', 'Invalid from'],
		['/api/tickers?type=margin', 'Unknown market type'],
		['/api/toString', 'Unknown request'],
	];
	for (const [path, error] of errors)
		expect(await call('GET', path!)).toEqual({ code: 400, body: JSON.stringify({ error }) });
	expect((await call('GET', '/api/status', { origin: 'http://evil.com' })).code).toBe(403);
});

it('survives an address that cannot be parsed', async () => {
	expect((await call('GET', '//')).code).toBe(400);
	expect((await call('GET', '/api/status')).code).toBe(200);
});

it('adds and stops tickers', async () => {
	expect(JSON.parse((await call('GET', '/api/tickers?type=spot')).body)).toEqual([ticker]);
	expect(JSON.parse((await call('POST', '/api/markets?type=usdm&symbol=ETHUSDT', own)).body)).toEqual(eth);
	expect((await call('POST', '/api/markets?type=usdm&symbol=NO', own)).body).toBe('{"error":"Unknown ticker"}');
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
