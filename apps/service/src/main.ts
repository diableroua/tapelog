import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { MARKETS } from './api.ts';
import { LevelReader } from './level-worker.ts';
import { openStream } from './binance.ts';
import { Feed } from './feed.ts';
import { startServer } from './server.ts';
import { Storage } from './storage.ts';

const PORT = Number(process.env.TAPELOG_PORT ?? 8377);
const DB = process.env.TAPELOG_DB ?? 'data/tapelog.db';
const FLUSH_MS = 500;

mkdirSync('data', { recursive: true });
const storage = new Storage(DB);
const feeds = new Map(MARKETS.map((market) => [market.symbol, new Feed(storage, market)]));
const status = () => [...feeds.values()].map((feed) => feed.status());
const server = startServer({
	storage,
	levels: new LevelReader(DB),
	port: PORT,
	webRoot: resolve(import.meta.dirname, '../../web/dist'),
	origins: process.env.TAPELOG_DEV ? ['http://127.0.0.1:5173', 'http://localhost:5173'] : [],
	status,
});
const closeStream = openStream(
	[...feeds.keys()],
	(symbol, trade) => feeds.get(symbol)?.push(trade),
	(connected) => {
		for (const feed of feeds.values()) feed.connected = connected;
	},
);
const timer = setInterval(() => {
	const series = [...feeds.values()].flatMap((feed) => feed.flush());
	server.send({ status: status(), series });
}, FLUSH_MS);

const stop = () => {
	clearInterval(timer);
	closeStream();
	for (const feed of feeds.values()) feed.flush();
	server.close();
	process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
console.log(`Tapelog: http://127.0.0.1:${PORT}`);
