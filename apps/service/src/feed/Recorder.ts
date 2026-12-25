import type { Interval, Market, SeriesRow, Status, Ticker, Venue } from '@tapelog/contracts';
import { MINUTE, baseStepFor } from '@tapelog/core';
import type { Exchange, StreamHandlers } from '@tapelog/exchanges';
import type { Segment, Storage } from '../storage/index.ts';
import { Feed, statusGaps } from './Feed.ts';

const TICKERS_FOR_MS = 10 * MINUTE;

interface Recording {
  feed: Feed;
  closeStream: () => void;
}
interface Options {
  storage: Storage;
  exchanges: Exchange[];
}

const keyOf = ({ exchange, type }: Venue) => `${exchange}:${type}`;

function venueOf({ name, type }: Exchange): Venue {
  return { exchange: name, type };
}

/** Records the tickers chosen by the user, each through a connection of its own. */
export class Recorder {
  #storage: Storage;

  /** By venue key, in the order they were given. */
  #exchanges: Map<string, Exchange>;

  #recordings = new Map<number, Recording>();

  /** Stored markets whose exchange is not connected, with the reason and their segments, which do not change. */
  #unconnected = new Map<number, { error: string; segments: Segment[] }>();

  #tickers = new Map<string, { list: Promise<Ticker[]>; until: number }>();

  constructor({ storage, exchanges }: Options) {
    this.#storage = storage;
    this.#exchanges = new Map(exchanges.map((exchange) => [keyOf(venueOf(exchange)), exchange]));
    for (const market of this.markets()) this.#start(market);
  }

  /** Exchanges and market types that can be recorded. */
  venues(): Venue[] {
    return [...this.#exchanges.values()].map(venueOf);
  }

  markets(): Market[] {
    return this.#storage.markets.list();
  }

  /** What can be recorded, the most traded first. */
  async tickers(venue: Venue): Promise<Ticker[]> {
    const key = keyOf(venue);
    const known = this.#tickers.get(key);
    if (known && Date.now() < known.until) return known.list;
    const exchange = this.#exchanges.get(key);
    if (!exchange) throw new Error(`${venue.exchange} ${venue.type} is not connected`);
    const list = exchange.listTickers();
    this.#tickers.set(key, { list, until: Date.now() + TICKERS_FOR_MS });
    list.catch(() => this.#tickers.delete(key));
    return list;
  }

  /** Returns undefined when there is no such ticker. Adding a recorded one changes nothing. */
  async add({ exchange, type }: Venue, symbol: string): Promise<Market | undefined> {
    const ticker = (await this.tickers({ exchange, type })).find((item) => item.symbol === symbol);
    if (!ticker) return undefined;
    const { base, contractSize, tickSize, price } = ticker;
    const baseStep = baseStepFor(price, tickSize);
    const id = this.#storage.markets.add({
      exchange,
      type,
      symbol,
      base,
      contractSize,
      tickSize,
      baseStep,
    });
    const market = this.markets().find((item) => item.id === id)!;
    if (!this.#recordings.has(id)) this.#start(market);
    return market;
  }

  /** Stored data stays: when the ticker is added again, only the time in between is loaded. */
  stop(id: number) {
    this.#storage.markets.stop(id);
    this.#close(id);
  }

  /**
   * Spans without a connection since the market's last stored trade, up to now: see gapsOf. A market that is not
   * recorded has been offline since then.
   */
  offline(id: number): Interval[] {
    return this.#recordings.get(id)?.feed.offline() ?? [{ fromTs: 0, toTs: Date.now() }];
  }

  status(): Status[] {
    const recorded = [...this.#recordings.values()].map(({ feed }) => feed.status());
    const unconnected = [...this.#unconnected].map(([market, { error, segments }]) => ({
      market,
      connected: false,
      lastTs: null,
      price: null,
      loadingTs: null,
      error,
      gaps: statusGaps(segments, [{ fromTs: 0, toTs: Date.now() }]),
    }));
    return [...recorded, ...unconnected];
  }

  /** Saves live data and returns new and changed series. */
  flush(): SeriesRow[] {
    return [...this.#recordings.values()].flatMap(({ feed }) => feed.flush());
  }

  close() {
    for (const id of [...this.#recordings.keys()]) this.#close(id);
  }

  #start(market: Market) {
    const exchange = this.#exchanges.get(keyOf(market));
    if (!exchange) {
      // Its data stays, and recording resumes once the exchange is connected again.
      const error = `${market.exchange} ${market.type} is not connected`;
      console.error(`${error}: ${market.symbol} is not recorded`);
      this.#unconnected.set(market.id, { error, segments: this.#storage.segments.list(market.id) });
      return;
    }
    const feed = new Feed({ storage: this.#storage, market, exchange });
    const handlers: StreamHandlers = {
      onTrade: (trade, isNext) => feed.push(trade, isNext),
      onMissed: (after, before) => feed.cut(after, before),
      onState: (isConnected) => {
        feed.isConnected = isConnected;
      },
    };
    // A stream that starts with past trades must not pass the stored ones again: volumes would double.
    const closeStream = exchange.openStream(market, handlers, feed.after);
    this.#recordings.set(market.id, { feed, closeStream });
  }

  #close(id: number) {
    this.#unconnected.delete(id);
    const recording = this.#recordings.get(id);
    this.#recordings.delete(id);
    recording?.closeStream();
    recording?.feed.close();
  }
}
