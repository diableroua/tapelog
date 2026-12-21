import type { Instrument, MarketType } from '@tapelog/contracts';
import type { Exchange, Hole, StreamHandlers } from '../types.ts';
import { openSocket } from '../openSocket.ts';
import { loadHole, type SequentialTrade } from '../sequential/loadHole.ts';
import { readArchiveDay } from './archive/readArchiveDay.ts';
import { ENDPOINTS } from './endpoints.ts';
import { BinanceRest, parseTrade, type RawTrade } from './rest.ts';
import { toTickers, type RawStats, type RawSymbol } from './tickers.ts';

/** Binance numbers the trades of a ticker from 1. */
const isFirstTrade = (trade: SequentialTrade) => trade.id === 1;

/** One type of Binance market. Daily archives are kept in archiveDir: types share symbols, so each needs its own. */
export class BinanceExchange implements Exchange {
	readonly name = 'Binance';
	readonly type: MarketType;
	#archiveDir: string;
	#rest: BinanceRest;

	constructor(type: MarketType, archiveDir: string) {
		this.type = type;
		this.#archiveDir = archiveDir;
		this.#rest = new BinanceRest(ENDPOINTS[type].rest, ENDPOINTS[type].intervalMs);
	}

	async listTickers() {
		const [{ symbols }, stats] = await Promise.all([
			this.#rest.get<{ symbols: RawSymbol[] }>('exchangeInfo'),
			this.#rest.get<RawStats[]>('ticker/24hr'),
		]);
		return toTickers(symbols, stats);
	}

	openStream({ symbol, contractSize }: Instrument, { onTrade, onState }: StreamHandlers) {
		const { stream, heartbeat } = ENDPOINTS[this.type];
		const trades = `${symbol.toLowerCase()}@aggTrade`;
		let lastId: number | undefined;
		return openSocket(`${stream}?streams=${encodeURIComponent(trades)}/${heartbeat}`, {
			onState,
			onMessage: (text) => {
				const message = JSON.parse(text) as { stream: string; data: RawTrade };
				if (message.stream !== trades) return;
				const trade = parseTrade(message.data, contractSize);
				if (lastId !== undefined && trade.id <= lastId) return;
				const isNext = trade.id - 1 === lastId;
				lastId = trade.id;
				onTrade(trade, isNext);
			},
		});
	}

	loadHole(instrument: Instrument, hole: Hole) {
		return loadHole(
			hole,
			{
				readDay: (day) => this.readDay(instrument, day),
				tradesFrom: (fromId) => this.#rest.trades(instrument, { fromId }),
				tradesSince: (startTime) => this.#rest.trades(instrument, { startTime }),
				restDepthMs: ENDPOINTS[this.type].restDepthMs,
				now: Date.now,
			},
			{ name: this.name, isFirst: isFirstTrade },
		);
	}

	/** Trades of a closed UTC day, undefined when Binance has not published it. Research reads archives with it. */
	readDay(instrument: Instrument, day: string) {
		return readArchiveDay(this.#archiveDir, ENDPOINTS[this.type].archive, instrument, day);
	}
}
