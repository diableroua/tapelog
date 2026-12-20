import type { Market, MarketType, SeriesRow, Status, Ticker } from '@tapelog/contracts';
import { MINUTE, baseStepFor } from '@tapelog/core';
import type { Exchange } from '@tapelog/exchanges';
import type { Storage } from '../storage/index.ts';
import { Feed } from './Feed.ts';

const TICKERS_FOR_MS = 10 * MINUTE;

type Recording = { feed: Feed; closeStream: () => void };
type Options = { storage: Storage; exchanges: Record<MarketType, Exchange> };

/** Records the tickers chosen by the user, each through a connection of its own. */
export class Recorder {
	#storage: Storage;
	#exchanges: Record<MarketType, Exchange>;
	#recordings = new Map<number, Recording>();
	#tickers = new Map<MarketType, { list: Promise<Ticker[]>; until: number }>();

	constructor({ storage, exchanges }: Options) {
		this.#storage = storage;
		this.#exchanges = exchanges;
		for (const market of this.markets()) this.#start(market);
	}

	markets(): Market[] {
		return this.#storage.markets.list();
	}

	/** What can be recorded, the most traded first. */
	tickers(type: MarketType): Promise<Ticker[]> {
		const known = this.#tickers.get(type);
		if (known && Date.now() < known.until) return known.list;
		const list = this.#exchanges[type].listTickers();
		this.#tickers.set(type, { list, until: Date.now() + TICKERS_FOR_MS });
		list.catch(() => this.#tickers.delete(type));
		return list;
	}

	/** Returns undefined when there is no such ticker. Adding a recorded one changes nothing. */
	async add(type: MarketType, symbol: string): Promise<Market | undefined> {
		const ticker = (await this.tickers(type)).find((item) => item.symbol === symbol);
		if (!ticker) return undefined;
		const { contractUsd, tickSize, price } = ticker;
		const baseStep = baseStepFor(price, tickSize);
		const { name: exchange } = this.#exchanges[type];
		const id = this.#storage.markets.add({ exchange, type, symbol, contractUsd, tickSize, baseStep });
		const market = this.markets().find((item) => item.id === id)!;
		if (!this.#recordings.has(id)) this.#start(market);
		return market;
	}

	/** Stored data stays: when the ticker is added again, only the time in between is loaded. */
	stop(id: number) {
		this.#storage.markets.stop(id);
		this.#close(id);
	}

	status(): Status[] {
		return [...this.#recordings.values()].map(({ feed }) => feed.status());
	}

	/** Saves live data and returns new and changed series. */
	flush(): SeriesRow[] {
		return [...this.#recordings.values()].flatMap(({ feed }) => feed.flush());
	}

	close() {
		for (const id of [...this.#recordings.keys()]) this.#close(id);
	}

	#start(market: Market) {
		const exchange = this.#exchanges[market.type];
		const feed = new Feed({ storage: this.#storage, market, exchange });
		const closeStream = exchange.openStream(market, {
			onTrade: (trade, isNext) => feed.push(trade, isNext),
			onState: (isConnected) => void (feed.isConnected = isConnected),
		});
		this.#recordings.set(market.id, { feed, closeStream });
	}

	#close(id: number) {
		const recording = this.#recordings.get(id);
		this.#recordings.delete(id);
		recording?.closeStream();
		recording?.feed.close();
	}
}
