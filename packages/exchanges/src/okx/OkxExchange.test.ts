import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Trade } from '@tapelog/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { zipSingle } from '../archive/fixtures/zipSingle.ts';
import { archiveFolder } from '../node/index.ts';
import { OkxExchange } from './OkxExchange.ts';

const BTC = { symbol: 'BTC-USDT-SWAP', contractSize: 0.01 };
const STREAM = readFileSync(join(import.meta.dirname, 'fixtures', 'stream.txt'), 'utf8')
  .trim()
  .split('\n');

/** Lets the test play the server. */
class FakeSocket {
  static all: FakeSocket[] = [];

  sent: string[] = [];

  onopen: (() => void) | undefined;

  onmessage: ((event: { data: string }) => void) | undefined;

  onclose: ((event: { code: number; reason: string }) => void) | undefined;

  url: string;

  constructor(url: string) {
    this.url = url;
    FakeSocket.all.push(this);
  }

  send(message: string) {
    this.sent.push(message);
  }

  close() {}
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tapelog-okx-'));
  FakeSocket.all = [];
  vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const trade = (id: number) =>
  JSON.stringify({
    arg: { channel: 'trades-all', instId: BTC.symbol },
    data: [
      {
        instId: BTC.symbol,
        tradeId: String(id),
        px: '45381.4',
        sz: '1',
        side: 'sell',
        ts: '1',
        source: '0',
      },
    ],
  });

function openStream(after?: { id: number; ts: number }) {
  const got: [number | string, boolean][] = [];
  const close = new OkxExchange(archiveFolder(dir)).openStream(
    BTC,
    {
      onTrade: ({ id }, isNext) => got.push([id, isNext]),
      onMissed: () => {},
      onState: () => {},
    },
    after,
  );
  const socket = FakeSocket.all[0]!;
  socket.onopen!();
  const receive = (...messages: string[]) =>
    messages.forEach((data) => socket.onmessage!({ data }));
  return { got, close, socket, receive };
}

it('subscribes to every fill, ignores pongs and acks, and restarts the socket on an error', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { got, close, socket, receive } = openStream();
  expect(socket.url).toBe('wss://ws.okx.com:443/ws/v5/business');
  expect(socket.sent).toEqual([
    JSON.stringify({ op: 'subscribe', args: [{ channel: 'trades-all', instId: BTC.symbol }] }),
  ]);
  receive(...STREAM);
  expect(got).toEqual([
    [3329703335, false],
    [3329703336, true],
    [3329703337, true],
  ]);
  // The error of a failed subscription (60018) is the last message: it restarts the socket.
  expect(console.error).toHaveBeenCalledOnce();
  expect(String(vi.mocked(console.error).mock.calls[0]![1])).toContain('60018');
  await vi.advanceTimersByTimeAsync(1000);
  expect(FakeSocket.all).toHaveLength(2);
  close();
});

it('is connected only from the subscription ack, not from trades or pongs before it', () => {
  const states: boolean[] = [];
  new OkxExchange(archiveFolder(dir)).openStream(BTC, {
    onTrade: () => {},
    onMissed: () => {},
    onState: (state) => states.push(state),
  });
  const socket = FakeSocket.all[0]!;
  socket.onopen!();
  for (const data of [STREAM[0]!, 'pong']) socket.onmessage!({ data });
  expect(states).toEqual([]);
  socket.onmessage!({ data: STREAM[2]! });
  expect(states).toEqual([true]);
});

it('marks a trade after a jump in ids as not next, and drops repeated ones', () => {
  const { got, close, receive } = openStream();
  receive(trade(10), trade(11), trade(11), trade(9), trade(15), trade(16));
  expect(got).toEqual([
    [10, false],
    [11, true],
    [15, false],
    [16, true],
  ]);
  close();
});

it('after a restart drops the stored trades and continues the last one', () => {
  const { got, close, receive } = openStream({ id: 10, ts: 1 });
  receive(trade(9), trade(10), trade(11), trade(12));
  expect(got).toEqual([
    [11, true],
    [12, true],
  ]);
  close();
});

it('continues the ids on a new connection', async () => {
  vi.useFakeTimers();
  const { got, close, socket } = openStream();
  socket.onmessage!({ data: trade(10) });
  socket.onclose!({ code: 1006, reason: '' });
  // The first reconnection waits up to 1 s.
  await vi.advanceTimersByTimeAsync(1000);
  const next = FakeSocket.all[1]!;
  next.onopen!();
  next.onmessage!({ data: trade(10) });
  next.onmessage!({ data: trade(11) });
  expect(next.sent).toEqual(socket.sent);
  expect(got).toEqual([
    [10, false],
    [11, true],
  ]);
  close();
});

const HEADER = 'instrument_name,trade_id,side,price,size,created_time,source\r\n';
const row = (id: number, time: string) =>
  `${BTC.symbol},${id},buy,45000,2,${Date.parse(time)},0\r\n`;
const ARCHIVE = 'https://www.okx.com/cdn/okex/traderecords/trades/daily';

it('assembles a UTC day from two archive days that start at 16:00 UTC', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // REST keeps less than half a year, so the whole hole comes from archives.
  vi.setSystemTime(Date.parse('2027-06-01T00:00:00Z'));
  const listTime = String(Date.parse('2019-11-12T00:00:00Z'));
  const files: Record<string, string> = {
    [`${ARCHIVE}/20261220/BTC-USDT-SWAP-trades-2026-12-20.zip`]:
      HEADER +
      row(100, '2026-12-19T16:00:00.000Z') +
      row(101, '2026-12-19T23:59:59.999Z') +
      row(102, '2026-12-20T00:00:00.000Z') +
      row(103, '2026-12-20T15:59:59.999Z'),
    [`${ARCHIVE}/20261221/BTC-USDT-SWAP-trades-2026-12-21.zip`]:
      HEADER +
      row(104, '2026-12-20T16:00:00.000Z') +
      row(105, '2026-12-20T23:59:59.999Z') +
      row(106, '2026-12-21T00:00:00.000Z'),
  };
  const fetch = vi.fn(async (url: string) => {
    if (
      url.startsWith(
        'https://www.okx.com/api/v5/public/instruments?instType=SWAP&instId=BTC-USDT-SWAP',
      )
    ) {
      return Response.json({ code: '0', msg: '', data: [{ instId: BTC.symbol, listTime }] });
    }
    const file = files[url];
    return file === undefined ? new Response(null, { status: 404 }) : new Response(zipSingle(file));
  });
  vi.stubGlobal('fetch', fetch);

  const trades: Trade[] = [];
  const hole = {
    after: { id: 101, ts: Date.parse('2026-12-19T23:59:59.999Z') },
    fromTs: 0,
    before: { id: 106, ts: Date.parse('2026-12-21T00:00:00.000Z') },
  };
  for await (const batch of new OkxExchange(archiveFolder(dir)).loadHole(BTC, hole))
    trades.push(...batch);

  expect(trades.map((t) => t.id)).toEqual([102, 103, 104, 105]);
  expect(trades[0]).toEqual({
    id: 102,
    ts: Date.parse('2026-12-20T00:00:00Z'),
    price: 45000,
    qty: 0.02,
    side: 1,
  });
  expect(fetch.mock.calls.map(([url]) => url).filter((url) => url.startsWith(ARCHIVE))).toEqual(
    Object.keys(files),
  );
});
