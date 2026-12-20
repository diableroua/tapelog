import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { MARKETS } from '@tapelog/contracts';
import { BinanceExchange } from '@tapelog/exchanges';
import { Feed } from './feed/index.ts';
import { LevelReader } from './levels/index.ts';
import { startServer } from './server/index.ts';
import { openStorage } from './storage/index.ts';

const PORT = Number(process.env.TAPELOG_PORT ?? 8377);
const DB = process.env.TAPELOG_DB ?? 'data/tapelog.db';
const DEV_ORIGINS = ['http://127.0.0.1:5173', 'http://localhost:5173'];
const FLUSH_MS = 500;

mkdirSync('data', { recursive: true });
const storage = openStorage(DB);
const levels = new LevelReader(DB);
const exchange = new BinanceExchange('data/binance');
const feeds = new Map(MARKETS.map((market) => [market.symbol, new Feed({ storage, market, exchange })]));
const status = () => [...feeds.values()].map((feed) => feed.status());

const server = startServer({
	storage,
	levels,
	status,
	port: PORT,
	webRoot: resolve(import.meta.dirname, '../../web/dist'),
	origins: process.env.TAPELOG_DEV ? DEV_ORIGINS : [],
});
const closeStream = exchange.openStream([...feeds.keys()], {
	onTrade: (symbol, trade, isNext) => feeds.get(symbol)?.push(trade, isNext),
	onState: (isConnected) => {
		for (const feed of feeds.values()) feed.isConnected = isConnected;
	},
});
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
server.server.on('listening', () => console.log(`Tapelog: http://127.0.0.1:${PORT}`));
