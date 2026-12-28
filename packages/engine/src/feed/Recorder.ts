import type { Interval, Market, SeriesRow, Status, Ticker, Venue } from '@tapelog/contracts';
import { MINUTE, baseStepFor } from '@tapelog/core';
import type { Exchange, ListedTicker, StreamHandlers } from '@tapelog/exchanges';
import { marketName, type Segment, type Storage } from '../storage/index.ts';
import { Cleaner } from './Cleaner.ts';
import { Feed, storedTime } from './Feed.ts';
import { inUnit, roundUnit } from './inUnit.ts';

const TICKERS_FOR_MS = 10 * MINUTE;

interface Recording {
  feed: Feed;
  closeStream: () => void;
}
/** The unit of a coin that prices are stored in, see Market.scale. */
interface Unit {
  base: string;
  scale: number;
}
interface Options {
  storage: Storage;
  exchanges: Exchange[];
}

/** What can be offered: a ticker whose price is not known now cannot be started either. */
const isOffered = (ticker: ListedTicker): ticker is Ticker =>
  ticker.price !== null && ticker.tickSize !== null && ticker.volumeUsd !== null;

const keyOf = ({ exchange, type }: Venue) => `${exchange}:${type}`;

function venueOf({ name, type }: Exchange): Venue {
  return { exchange: name, type };
}

/** Records the tickers it is given, each through a connection of its own. */
export class Recorder {
  #storage: Storage;

  /** By venue key, in the order they were given. */
  #exchanges: Map<string, Exchange>;

  #recordings = new Map<number, Recording>();

  /** Stored markets whose exchange is not connected, with the reason and their segments, which only a cleaning changes. */
  #unconnected = new Map<number, { error: string; segments: Segment[] }>();

  #cleaner: Cleaner;

  #tickers = new Map<string, { list: Promise<ListedTicker[]>; askedAt: number }>();

  constructor({ storage, exchanges }: Options) {
    this.#storage = storage;
    this.#exchanges = new Map(exchanges.map((exchange) => [keyOf(venueOf(exchange)), exchange]));
    this.#cleaner = new Cleaner({ storage, onCut: (market) => this.#noteCut(market) });
    for (const market of this.markets()) this.#record(market);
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
    return (await this.listed(venue)).filter(isOffered);
  }

  /**
   * Every ticker of a venue that trades now, see Exchange.listTickers. Asked again after `maxAgeMs`, a failure or a
   * list without any price.
   */
  async listed(venue: Venue, maxAgeMs = TICKERS_FOR_MS): Promise<ListedTicker[]> {
    const key = keyOf(venue);
    const known = this.#tickers.get(key);
    // The absolute difference: a clock set back must not keep the list until it has caught up.
    if (known && Math.abs(Date.now() - known.askedAt) < maxAgeMs) return known.list;
    const exchange = this.#exchanges.get(key);
    if (!exchange) throw new Error(`${venue.exchange} ${venue.type} is not connected`);
    const list = exchange.listTickers();
    this.#tickers.set(key, { list, askedAt: Date.now() });
    const forget = () => this.#tickers.delete(key);
    list.then((tickers) => {
      if (tickers.every(({ price }) => price === null)) forget();
    }, forget);
    return list;
  }

  /** Records a ticker in its own unit, see `start`. Returns undefined when there is no such ticker. */
  async add({ exchange, type }: Venue, symbol: string): Promise<Market | undefined> {
    const ticker = (await this.tickers({ exchange, type })).find((item) => item.symbol === symbol);
    if (!ticker) return undefined;
    return this.start({ exchange, type }, ticker);
  }

  /**
   * Records a ticker, its prices converted to the given unit of the coin (its own when none is given). A ticker is
   * recorded in one unit at a time: in another one it is a market of its own, and the old one is stopped first, as an
   * exchange can refuse to stream a ticker twice. One recorded in this unit already goes on with its id, base step and
   * stream, and its base, contract size and tick size are updated. Throws when the stream cannot be opened: then the
   * ticker is left stopped, so that the next start of the service does not fail on it.
   */
  start({ exchange, type }: Venue, ticker: Omit<Ticker, 'volumeUsd'>, unit?: Unit): Market {
    const { symbol, contractSize } = ticker;
    const { base, scale } = unit ?? { base: ticker.base, scale: 1 };
    const tickSize = roundUnit(ticker.tickSize * scale);
    const baseStep = baseStepFor(roundUnit(ticker.price * scale), tickSize);
    for (const other of this.markets()) {
      const isSameTicker = keyOf(other) === keyOf({ exchange, type }) && other.symbol === symbol;
      if (isSameTicker && other.scale !== scale) this.stop(other.id);
    }
    const id = this.#storage.markets.add({
      exchange,
      type,
      symbol,
      scale,
      base,
      contractSize,
      tickSize,
      baseStep,
    });
    const market = this.markets().find((item) => item.id === id)!;
    if (this.#recordings.has(id)) return market;
    try {
      this.#record(market);
    } catch (error) {
      this.stop(id);
      throw error;
    }
    return market;
  }

  /** Stored data stays until it is too old to be kept: when the ticker is added again, only the time in between is loaded. */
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
      ...storedTime(segments, [{ fromTs: 0, toTs: Date.now() }]),
    }));
    return [...recorded, ...unconnected];
  }

  /** Saves live data and returns new and changed series. Old data is deleted meanwhile, when that is due. */
  flush(): SeriesRow[] {
    const rows = [...this.#recordings.values()].flatMap(({ feed }) => feed.flush());
    void this.#cleaner.run();
    return rows;
  }

  /** The storage may be closed after this. */
  close() {
    this.#cleaner.close();
    for (const id of [...this.#recordings.keys()]) this.#close(id);
  }

  #noteCut(id: number) {
    this.#recordings.get(id)?.feed.noteCut();
    const unconnected = this.#unconnected.get(id);
    if (unconnected) unconnected.segments = this.#storage.segments.list(id);
  }

  #record(market: Market) {
    const connected = this.#exchanges.get(keyOf(market));
    if (!connected) {
      // Its data stays, and recording resumes once the exchange is connected again.
      const error = `${market.exchange} ${market.type} is not connected`;
      console.error(`${marketName(market)} is not recorded: its exchange is not connected`);
      this.#unconnected.set(market.id, { error, segments: this.#storage.segments.list(market.id) });
      return;
    }
    const exchange = inUnit(connected, market.scale);
    const feed = new Feed({ storage: this.#storage, market, exchange });
    const handlers: StreamHandlers = {
      onTrade: (trade, isNext) => feed.push(trade, isNext),
      onMissed: (after, before) => feed.cut(after, before),
      onState: (isConnected) => {
        feed.isConnected = isConnected;
      },
    };
    // A stream that starts with past trades must not pass the stored ones again: volumes would double.
    try {
      const closeStream = exchange.openStream(market, handlers, feed.after);
      this.#recordings.set(market.id, { feed, closeStream });
    } catch (error) {
      feed.close();
      throw error;
    }
  }

  #close(id: number) {
    this.#unconnected.delete(id);
    const recording = this.#recordings.get(id);
    this.#recordings.delete(id);
    recording?.closeStream();
    recording?.feed.close();
  }
}
