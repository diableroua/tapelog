import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { Recorder } from '@tapelog/engine';
import {
  BinanceExchange,
  BybitExchange,
  HyperliquidExchange,
  OkxExchange,
} from '@tapelog/exchanges';
import { archiveFolder } from '@tapelog/exchanges/node';
import { handleStop } from './handleStop.ts';
import { LayoutFile, layoutPathOf } from './layout/index.ts';
import { LevelReader } from './levels/index.ts';
import { startServer } from './server/index.ts';
import { stampLines } from './stampLines.ts';
import { lockDatabase, openDatabase } from './storage/index.ts';

const DB = process.env.TAPELOG_DB ?? 'data/tapelog.db';
const FLUSH_MS = 500;

interface Options {
  /** 0 lets the system pick a free port. */
  port: number;
  /** Pages of other addresses that may call the API. */
  origins: string[];
}

/** Records and answers until a signal or `stop`. Resolves with its address once it listens. */
export async function startService({ port, origins }: Options) {
  stampLines(process.stdout);
  stampLines(process.stderr);
  // Node prints an uncaught error past process.stderr, without the time.
  process.on('uncaughtException', (error) => {
    console.error('Stopped by an unexpected error', error);
    process.exit(1);
  });

  mkdirSync('data', { recursive: true });
  const unlock = lockDatabase(DB);
  const storage = openDatabase(DB);
  const levels = new LevelReader(DB);
  const recorder = new Recorder({
    storage,
    exchanges: [
      new BinanceExchange('spot', archiveFolder('data/binance/spot')),
      new BinanceExchange('usdm', archiveFolder('data/binance')),
      new BinanceExchange('coinm', archiveFolder('data/binance/coinm')),
      new OkxExchange(archiveFolder('data/okx')),
      new BybitExchange(archiveFolder('data/bybit')),
      new HyperliquidExchange(),
    ],
  });

  const server = startServer({
    storage,
    levels,
    recorder,
    layout: new LayoutFile(layoutPathOf(DB)),
    port,
    origins,
  });
  const timer = setInterval(() => {
    const series = recorder.flush();
    server.send({ status: recorder.status(), series });
  }, FLUSH_MS);

  const stop = handleStop({
    timer,
    recorder,
    server,
    levels,
    storage,
    unlock,
    exit: (code) => process.exit(code),
    on: (signal, listener) => process.on(signal, listener),
  });
  await once(server.server, 'listening');
  const { port: listening } = server.server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${listening}`, stop };
}
