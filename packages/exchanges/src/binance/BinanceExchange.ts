import type { Exchange, Hole, StreamHandlers } from '../types.ts';
import { openSocket } from '../openSocket.ts';
import { readArchiveDay } from './archive.ts';
import { loadHole } from './loadHole.ts';
import { BinanceRest, parseTrade, type RawTrade } from './rest.ts';

const STREAM = 'wss://fstream.binance.com/market/stream?streams=';

/** Binance USDⓈ-M futures. Daily archives are kept in archiveDir. */
export class BinanceExchange implements Exchange {
	#archiveDir: string;
	#rest = new BinanceRest();

	constructor(archiveDir: string) {
		this.#archiveDir = archiveDir;
	}

	openStream(symbols: string[], { onTrade, onState }: StreamHandlers) {
		const lastIds = new Map<string, number>();
		const url = STREAM + symbols.map((symbol) => `${symbol.toLowerCase()}@aggTrade`).join('/');
		return openSocket(url, {
			onState,
			onMessage: (text) => {
				const { data } = JSON.parse(text) as { data: RawTrade & { s: string } };
				const trade = parseTrade(data);
				const lastId = lastIds.get(data.s);
				if (lastId !== undefined && trade.id <= lastId) return;
				lastIds.set(data.s, trade.id);
				onTrade(data.s, trade, trade.id - 1 === lastId);
			},
		});
	}

	loadHole(symbol: string, hole: Hole) {
		return loadHole(hole, {
			readDay: (day) => this.readDay(symbol, day),
			tradesFrom: (id) => this.#rest.tradesFrom(symbol, id),
			now: Date.now,
		});
	}

	readDay(symbol: string, day: string) {
		return readArchiveDay(this.#archiveDir, symbol, day);
	}
}
