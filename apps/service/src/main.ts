import { mkdirSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { BinanceExchange, BybitExchange, HyperliquidExchange, OkxExchange } from '@tapelog/exchanges';
import { Recorder } from './feed/index.ts';
import { LayoutFile } from './layout/index.ts';
import { LevelReader } from './levels/index.ts';
import { startServer } from './server/index.ts';
import { lockDatabase, openStorage } from './storage/index.ts';

const PORT = Number(process.env.TAPELOG_PORT ?? 8377);
const DB = process.env.TAPELOG_DB ?? 'data/tapelog.db';
const DEV_ORIGINS = ['http://127.0.0.1:5173', 'http://localhost:5173'];
const FLUSH_MS = 500;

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
	// Named after the database: a test database beside it keeps a layout of its own.
	layout: new LayoutFile(join(dirname(DB), `${basename(DB, extname(DB))}.layout.json`)),
	port: PORT,
	webRoot: resolve(import.meta.dirname, '../../web/dist'),
	origins: process.env.TAPELOG_DEV ? DEV_ORIGINS : [],
});
const timer = setInterval(() => {
	const series = recorder.flush();
	server.send({ status: recorder.status(), series });
}, FLUSH_MS);

let isStopping = false;
/**
 * Once only: a second signal while stopping does nothing. The database is unlocked whatever fails.
 * Synchronous and fast: Windows ends a closing console a few seconds after SIGHUP. Exiting ends the level workers.
 */
const stop = () => {
	if (isStopping) return;
	isStopping = true;
	try {
		clearInterval(timer);
		recorder.close();
		server.close();
	} finally {
		unlock();
		process.exit(0);
	}
};
// SIGBREAK is Ctrl+Break and SIGHUP a closed console window on Windows.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'] as const) process.on(signal, stop);
server.server.on('listening', () => console.log(`Tapelog: http://127.0.0.1:${PORT}`));
