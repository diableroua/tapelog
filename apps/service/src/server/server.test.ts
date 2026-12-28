import { once } from 'node:events';
import { request, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  createGuard,
  type CoinsView,
  type Layout,
  type LevelRow,
  type LevelsView,
  type Status,
  type Ticker,
  type Venue,
} from '@tapelog/contracts';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { openDatabase } from '../storage/index.ts';
import { market } from '../../../../packages/engine/src/testing/market.ts';
import { startServer } from './startServer.ts';

const live: Status = {
  market: 0,
  connected: true,
  lastTs: 5000,
  price: 100,
  loadingTs: null,
  error: null,
  dataFromTs: 1000,
  gaps: [],
};
const row = { level: 5000, price: 50_000 } as LevelRow;
const view: LevelsView = {
  columns: [
    {
      ...{ market: 0, shift: 0, offset: 0, rows: [row] },
      ...{ dataFromTs: 1000, gaps: [], isRecorded: true, isIncomplete: false },
    },
  ],
  summary: [],
};
const levels = {
  view: vi.fn(async () => view),
  detail: vi.fn(async () => ({ visits: [], series: [] })),
};
const ticker: Ticker = {
  symbol: 'SOLUSDC',
  base: 'SOL',
  contractSize: null,
  tickSize: 0.01,
  price: 60,
  volumeUsd: 1,
};
const spot = { ...market, id: 3, type: 'spot' as Venue['type'] };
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
  add: vi.fn(async (_: Venue, symbol: string) => (symbol === 'BTCUSDT' ? spot : undefined)),
  stop: vi.fn(),
  status: () => [live],
  offline: (id: number) => (id === 0 ? [] : [{ fromTs: 0, toTs: 9 }]),
};
const coins: CoinsView = {
  coins: [{ base: 'BTC', volumeUsd: 9e9 }],
  checkedTs: 5000,
  errors: ['OKX: no connection'],
};
const chooser = { view: () => coins };
const layout = { read: vi.fn((): Layout | null => null), write: vi.fn() };
const services = { levels, recorder, chooser, layout };
let app: ReturnType<typeof startServer>;
/** Picked by the system, so that test runs in other folders never meet. */
let port: number;
let own: { origin: string };

/** A server on a free port, once it listens. */
async function start() {
  const started = startServer({ ...services, storage: openDatabase(':memory:'), port: 0 });
  await once(started.server, 'listening');
  return { started, port: (started.server.address() as AddressInfo).port };
}

beforeAll(async () => {
  ({ started: app, port } = await start());
  own = { origin: `http://127.0.0.1:${port}` };
});
afterAll(() => app.close());

/** Lets every pending promise callback run: they all run before the next turn of the event loop. */
const settle = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** Plain http: fetch does not allow changing Host and Origin. */
const call = (method: string, path: string, headers: Record<string, string> = {}, sent?: string) =>
  new Promise<{ code: number; body: string }>((resolve, reject) => {
    request({ host: '127.0.0.1', port, method, path, headers }, async (res) => {
      let body = '';
      for await (const chunk of res) body += chunk;
      resolve({ code: res.statusCode!, body });
    })
      .on('error', reject)
      .end(sent);
  });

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
  expect(JSON.parse((await call('GET', `/api/levels?markets=2,0&${query}&step=50`)).body)).toEqual(
    view,
  );
  expect(levels.view).toHaveBeenLastCalledWith(
    [coin, market],
    expect.objectContaining({ step: 50 }),
    {
      offline: new Map([
        [2, [{ fromTs: 0, toTs: 9 }]],
        [0, []],
      ]),
      signal: expect.any(AbortSignal),
    },
  );
  const errors = [
    [`markets=0,2&${query}&step=100`, 'Unknown step'], // not offered for market 2
    [`markets=0,7&${query}&step=50`, 'Unknown market'],
    [`markets=0,&${query}&step=50`, 'Unknown market'],
    [`markets=&${query}&step=50`, 'Unknown market'],
    [`markets=0,1,0&${query}&step=50`, 'Repeated market'],
  ];
  for (const [path, error] of errors)
    expect(await call('GET', `/api/levels?${path}`)).toEqual({
      code: 400,
      body: JSON.stringify({ error }),
    });
  recorder.markets.mockReset().mockReturnValue([market]);
});

/** Asks for a level and leaves before the answer; the query fails as `failure` says once it is abandoned. */
async function leave(failure: (signal: AbortSignal) => unknown) {
  const asked = Promise.withResolvers<AbortSignal>();
  const failed = Promise.withResolvers<void>();
  levels.detail.mockImplementationOnce((...args: unknown[]) => {
    const signal = args[3] as AbortSignal;
    asked.resolve(signal);
    return new Promise((_, reject) => {
      signal.addEventListener('abort', () => {
        reject(failure(signal));
        failed.resolve();
      });
    });
  });
  const req = request({
    host: '127.0.0.1',
    port,
    path: '/api/level?market=0&from=1&to=2&x=20&horizon=1&step=50&level=1',
  });
  req.on('error', () => {}).end();
  expect((await asked.promise).aborted).toBe(false);
  req.destroy();
  await failed.promise;
  await settle(); // the server has handled the rejection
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
  expect(JSON.parse((await call('GET', '/api/tickers?exchange=Bybit&type=usdm')).body)).toEqual([
    ticker,
  ]);
  expect(recorder.tickers).toHaveBeenCalledWith({ exchange: 'Bybit', type: 'usdm' });
  const add = '/api/markets?exchange=Binance&type=spot&symbol=';
  expect(JSON.parse((await call('POST', `${add}BTCUSDT`, own)).body)).toEqual(spot);
  expect(recorder.add).toHaveBeenCalledWith({ exchange: 'Binance', type: 'spot' }, 'BTCUSDT');
  expect((await call('POST', `${add}NO`, own)).body).toBe('{"error":"Unknown ticker"}');
  const unknown = await call('POST', '/api/markets?exchange=OKX&type=usdm&symbol=ETHUSDT', own);
  expect(unknown).toEqual({ code: 400, body: '{"error":"Unknown venue"}' });
  expect(recorder.add).toHaveBeenCalledTimes(2);
  recorder.markets.mockReturnValue([spot]);
  expect(await call('DELETE', '/api/markets?market=3', own)).toEqual({
    code: 400,
    body: '{"error":"The last ticker cannot be stopped"}',
  });
  expect(recorder.stop).not.toHaveBeenCalled();
  recorder.markets.mockReturnValue([market, spot]);
  recorder.stop.mockImplementationOnce(() => recorder.markets.mockReturnValue([market]));
  expect(JSON.parse((await call('DELETE', '/api/markets?market=3', own)).body)).toEqual([market]);
  expect(recorder.stop).toHaveBeenCalledWith(3);
  recorder.markets.mockReset().mockReturnValue([market]);
});

it('gives the chosen coins', async () => {
  expect(JSON.parse((await call('GET', '/api/coins')).body)).toEqual(coins);
});

it('neither adds nor stops USD-M tickers', async () => {
  recorder.add.mockClear();
  recorder.stop.mockClear();
  recorder.markets.mockReturnValue([market, spot]);
  const refused = { code: 400, body: '{"error":"USD-M tickers are chosen by turnover"}' };
  const add = '/api/markets?exchange=Bybit&type=usdm&symbol=BTCUSDT';
  expect(await call('POST', add, own)).toEqual(refused);
  expect(await call('DELETE', '/api/markets?market=0', own)).toEqual(refused);
  expect(recorder.add).not.toHaveBeenCalled();
  expect(recorder.stop).not.toHaveBeenCalled();
  recorder.markets.mockReset().mockReturnValue([market]);
});

it('adds and stops COIN-M tickers by hand', async () => {
  const coinm = { ...market, id: 5, type: 'coinm' as const, symbol: 'BTCUSD_PERP' };
  venues.push({ exchange: 'Binance', type: 'coinm' });
  recorder.add.mockClear().mockResolvedValueOnce(coinm);
  recorder.stop.mockClear();
  recorder.markets.mockReturnValue([market, coinm]);
  const add = '/api/markets?exchange=Binance&type=coinm&symbol=BTCUSD_PERP';
  expect(JSON.parse((await call('POST', add, own)).body)).toEqual(coinm);
  expect(recorder.add.mock.calls).toEqual([
    [{ exchange: 'Binance', type: 'coinm' }, 'BTCUSD_PERP'],
  ]);
  expect((await call('DELETE', '/api/markets?market=5', own)).code).toBe(200);
  expect(recorder.stop.mock.calls).toEqual([[5]]);
  recorder.markets.mockReset().mockReturnValue([market]);
  venues.pop();
});

it('adds a mark at the current time, not at the last trade, and deletes it', async () => {
  const now = Date.UTC(2026, 11, 23, 12);
  vi.useFakeTimers({ toFake: ['Date'], now });
  try {
    const nothing = Array(3).fill({ mean: null, correct: null, count: 0 });
    const added = JSON.parse((await call('POST', '/api/marks?market=0&direction=1', own)).body);
    // The live price is 100 and the last trade at 5000.
    const mark = { market: 0, ts: now, price: 100, direction: 1, moves: [null, null, null] };
    const { id } = added.marks[0];
    expect(added).toEqual({ marks: [{ id, ...mark }], own: nothing, all: nothing });
    expect(JSON.parse((await call('GET', '/api/marks?market=0')).body)).toEqual(added);
    expect(JSON.parse((await call('DELETE', `/api/marks?market=0&id=${id}`, own)).body)).toEqual({
      marks: [],
      own: nothing,
      all: nothing,
    });
  } finally {
    vi.useRealTimers();
  }
});

it('hides internal errors, and serves nothing but the API', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  levels.detail.mockRejectedValueOnce(new Error('secret'));
  const path = '/api/level?market=0&from=1&to=2&x=20&horizon=1&step=50&level=1';
  expect(await call('GET', path)).toEqual({ code: 500, body: '{"error":"Internal error"}' });
  log.mockRestore();
  for (const file of ['/', '/startServer.ts', '/..%2f..%2fpackage.json'])
    expect((await call('GET', file)).code).toBe(400);
});

it('keeps the layout of the windows', async () => {
  expect(await call('GET', '/api/layout')).toEqual({ code: 200, body: 'null' });
  const saved: Layout = {
    version: 1,
    root: { dir: 'row', children: ['a', 'b'], sizes: [0.3, 0.7] },
    closed: ['c'],
  };
  const put = (body: string, headers = own) => call('PUT', '/api/layout', headers, body);
  expect(await put(JSON.stringify({ ...saved, extra: 1 }))).toEqual({
    code: 200,
    body: JSON.stringify(saved),
  });
  expect(layout.write).toHaveBeenCalledWith(saved);
  layout.read.mockReturnValueOnce(saved);
  expect(JSON.parse((await call('GET', '/api/layout')).body)).toEqual(saved);
  const errors = [
    ['{', 'Invalid JSON'],
    [JSON.stringify({ ...saved, version: 2 }), 'Invalid layout'],
    [
      JSON.stringify({ ...saved, root: { dir: 'row', children: ['a'], sizes: [] } }),
      'Invalid layout',
    ],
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
  const arrived = once(app.server, 'request') as Promise<[IncomingMessage]>;
  const req = request({
    host: '127.0.0.1',
    port,
    method: 'PUT',
    path: '/api/layout',
    headers: { ...own, 'content-length': '1000' },
  });
  req.on('error', () => {});
  req.write('{"version":1,');
  const [received] = await arrived;
  req.destroy();
  await new Promise((resolve) => {
    received.once('close', resolve);
  }); // not once(): it fails on the abort error
  await settle(); // the server has given up reading the body
  expect(log).not.toHaveBeenCalled();
  expect(layout.write).not.toHaveBeenCalled();
  log.mockRestore();
});

it('listens only on 127.0.0.1', () => {
  // Rule: apps/service/CLAUDE.md and docs/spec.md, "listens only on 127.0.0.1".
  expect(app.server.address()).toMatchObject({ address: '127.0.0.1', family: 'IPv4' });
});

it('checks Host and Origin against the port it really listens on', async () => {
  const other = port ^ 1; // a neighbouring port: a page served there is not ours
  const status = async (headers: Record<string, string>) =>
    (await call('GET', '/api/status', headers)).code;
  expect(await status({ host: `127.0.0.1:${port}` })).toBe(200);
  expect(await status({ host: `localhost:${port}`, origin: `http://localhost:${port}` })).toBe(200);
  expect(await status({ host: `127.0.0.1:${other}` })).toBe(403);
  expect(await status({ host: '127.0.0.1' })).toBe(403);
  expect(await status({ host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${other}` })).toBe(
    403,
  );
});

it('sends every live update to every open page, and ends the pages when closed', async () => {
  const { started } = await start();
  const { port: streamPort } = started.server.address() as AddressInfo;
  const open = () =>
    new Promise<IncomingMessage>((resolve, reject) => {
      request({ host: '127.0.0.1', port: streamPort, path: '/api/stream' }, resolve)
        .on('error', reject)
        .end();
    });
  // The answer has begun, so the server has added the page.
  const pages = [await open(), await open()];
  const bodies = pages.map(async (page) => {
    let body = '';
    for await (const chunk of page) body += chunk;
    const { 'content-type': type, 'cache-control': cache } = page.headers;
    return { type, cache, body };
  });
  started.send({ status: [live], series: [] });
  started.close();
  const sent = `: open\n\ndata: {"status":[${JSON.stringify(live)}],"series":[]}\n\n`;
  expect(await Promise.all(bodies)).toEqual([
    { type: 'text/event-stream', cache: 'no-cache, no-transform', body: sent },
    { type: 'text/event-stream', cache: 'no-cache, no-transform', body: sent },
  ]);
});
