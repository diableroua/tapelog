import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import {
  BinanceExchange,
  BybitExchange,
  HyperliquidExchange,
  OkxExchange,
} from '@tapelog/exchanges';
import { Recorder } from './feed/index.ts';
import { handleStop } from './handleStop.ts';
import { LayoutFile, layoutPathOf } from './layout/index.ts';
import { LevelReader } from './levels/index.ts';
import { startServer } from './server/index.ts';
import { stampLines } from './stampLines.ts';
import { lockDatabase, openStorage } from './storage/index.ts';

const PORT = Number(process.env.TAPELOG_PORT ?? 8377);
const DB = process.env.TAPELOG_DB ?? 'data/tapelog.db';
const DEV_ORIGINS = ['http://127.0.0.1:5173', 'http://localhost:5173'];
const FLUSH_MS = 500;

stampLines(process.stdout);
stampLines(process.stderr);
// Node prints an uncaught error past process.stderr, without the time.
process.on('uncaughtException', (error) => {
  console.error('Stopped by an unexpected error', error);
  process.exit(1);
});

mkdirSync('data', { recursive: true });
const unlock = lockDatabase(DB);
const storage = openStorage(DB);
const levels = new LevelReader(DB);
const recorder = new Recorder({
  storage,
  exchanges: [
    new BinanceExchange('spot', 'data/binance/spot'),
    new BinanceExchange('usdm', 'data/binance'),
    new BinanceExchange('coinm', 'data/binance/coinm'),
    new OkxExchange('data/okx'),
    new BybitExchange('data/bybit'),
    new HyperliquidExchange(),
  ],
});

const server = startServer({
  storage,
  levels,
  recorder,
  layout: new LayoutFile(layoutPathOf(DB)),
  port: PORT,
  webRoot: resolve(import.meta.dirname, '../../web/dist'),
  origins: process.env.TAPELOG_DEV ? DEV_ORIGINS : [],
});
const timer = setInterval(() => {
  const series = recorder.flush();
  server.send({ status: recorder.status(), series });
}, FLUSH_MS);

handleStop({
  timer,
  recorder,
  server,
  levels,
  storage,
  unlock,
  exit: (code) => process.exit(code),
  on: (signal, stop) => process.on(signal, stop),
});
server.server.on('listening', () =>
  console.log(`Tapelog: http://127.0.0.1:${(server.server.address() as AddressInfo).port}`),
);
