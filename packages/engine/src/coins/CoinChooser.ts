import type { CoinsView, Ticker, Venue } from '@tapelog/contracts';
import { HOUR, MINUTE } from '@tapelog/core';
import { nextTurn, type Recorder } from '../feed/index.ts';
import { marketName, type Storage } from '../storage/index.ts';
import { isSamePrice, scaleTo } from './matchCoin.ts';
import { nextCoins, turnoverOf, type CoinLimits } from './nextCoins.ts';

const EVERY_MS = HOUR;
/** After a check in which something failed. */
const RETRY_MS = 5 * MINUTE;
/** Its turnover chooses the coins, and its unit of price leads. */
const LEADER: Venue = { exchange: 'Binance', type: 'usdm' };

interface Options {
  storage: Pick<Storage, 'coins'>;
  recorder: Pick<Recorder, 'venues' | 'markets' | 'tickers' | 'start' | 'stop'>;
  limits: CoinLimits;
}
/** A ticker of a chosen coin, and what its prices are multiplied by to be in the unit of `base`. */
interface Wanted {
  ticker: Ticker;
  base: string;
  scale: number;
}

const isSameVenue = (a: Venue, b: Venue) => a.exchange === b.exchange && a.type === b.type;

const nameOf = (venue: Venue, { ticker, scale }: Wanted) =>
  marketName({ ...venue, symbol: ticker.symbol, scale });

/** In one line, as it is shown on the screen. */
const messageOf = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim();

/** Chooses the USD-M coins by their turnover on Binance, and has the recorder record all their tickers and no others. */
export class CoinChooser {
  #storage: Options['storage'];

  #recorder: Options['recorder'];

  #limits: CoinLimits;

  /** When the last check began, by the clock. */
  #startedAt = -Infinity;

  #isChecking = false;

  #isClosed = false;

  /** Of the last successful check, by coin. Unknown before the first one after a start. */
  #turnover: Map<string, number> | undefined;

  #checkedTs: number | null;

  /** Of the last check. */
  #errors: string[] = [];

  /** Names of tickers refused by their price, so that each is logged once. */
  #refused = new Set<string>();

  /**
   * By exchange: coins that came in and whose tickers recorded there before, chosen by hand, are not compared with the
   * price of Binance yet, as the list of the exchange could not be read. Not stored: a restart in between forgets it.
   */
  #uncompared = new Map<string, Set<string>>();

  constructor({ storage, recorder, limits }: Options) {
    this.#storage = storage;
    this.#recorder = recorder;
    this.#limits = limits;
    this.#checkedTs = storage.coins.list()[0]?.checkedTs ?? null;
  }

  /** Starts a check when one is due. Never rejects: what fails is logged and shown, and tried again after 5 min. */
  async run(): Promise<void> {
    const now = Date.now();
    // The absolute difference: a clock set back must not stop the checks until it has caught up.
    const isDue =
      Math.abs(now - this.#startedAt) >= (this.#errors.length > 0 ? RETRY_MS : EVERY_MS);
    if (this.#isClosed || this.#isChecking || !isDue) return;
    this.#isChecking = true;
    this.#startedAt = now;
    const errors: string[] = [];
    try {
      await this.#check(now, errors);
    } catch (error) {
      this.#fail(errors, `Cannot check the coins of ${LEADER.exchange}`, error);
    } finally {
      this.#errors = errors;
      this.#isChecking = false;
    }
  }

  view(): CoinsView {
    const coins = this.#storage.coins.list().map(({ base }) => ({
      base,
      // A coin that Binance no longer lists has no turnover.
      volumeUsd: this.#turnover ? (this.#turnover.get(base) ?? 0) : null,
    }));
    coins.sort((a, b) => (b.volumeUsd ?? 0) - (a.volumeUsd ?? 0));
    return { coins, checkedTs: this.#checkedTs, errors: this.#errors };
  }

  /** Nothing is started, stopped or stored after this, also by a check that goes on. The storage may be closed. */
  close() {
    this.#isClosed = true;
  }

  async #check(now: number, errors: string[]) {
    const leading = await this.#listOf(LEADER, errors);
    if (this.#isClosed || !leading) return;
    const turnover = turnoverOf(leading);
    if (turnover.size === 0) {
      this.#fail(errors, LEADER.exchange, 'the list of tickers has no crypto');
      return;
    }
    const before = this.#storage.coins.list();
    const chosen = nextCoins(before, turnover, this.#limits, now);
    this.#storage.coins.replace(chosen);
    this.#turnover = turnover;
    this.#checkedTs = now;

    const others = this.#recorder
      .venues()
      .filter((venue) => venue.type === LEADER.type && !isSameVenue(venue, LEADER));
    const known = new Set(before.map(({ base }) => base));
    const added = chosen.map(({ base }) => base).filter((base) => !known.has(base));
    for (const { exchange } of others)
      this.#uncompared.set(
        exchange,
        new Set([...(this.#uncompared.get(exchange) ?? []), ...added]),
      );
    const lists = await Promise.all(others.map((venue) => this.#listOf(venue, errors)));
    if (this.#isClosed) return;
    // The most traded first: a ticker belongs to that one of two units of a coin.
    const bases = this.view().coins.map(({ base }) => base);
    const crypto = leading.filter(({ isCrypto }) => isCrypto === true);
    await this.#update(
      LEADER,
      crypto
        .filter(({ base }) => bases.includes(base))
        .map((ticker) => ({ ticker, base: ticker.base, scale: 1 })),
      () => true,
      errors,
    );

    const priceOf = new Map<string, number>();
    for (const { base, price } of crypto.toSorted((a, b) => a.volumeUsd - b.volumeUsd))
      priceOf.set(base, price); // the most traded one last
    for (const [i, venue] of others.entries()) {
      const tickers = lists[i];
      if (!tickers) continue;
      const wanted = tickers.flatMap<Wanted>((ticker) => {
        for (const base of bases) {
          const scale = scaleTo(base, ticker);
          if (scale !== undefined) return [{ ticker, base, scale }];
        }
        return [];
      });
      const uncompared = this.#uncompared.get(venue.exchange)!;
      const canRecord = (item: Wanted, isRecorded: boolean) => {
        const reference = priceOf.get(item.base);
        const isCompared = !uncompared.has(item.base) && !this.#refused.has(nameOf(venue, item));
        // One that is recorded and was compared goes on whatever its price, or while there is none to compare with.
        if (isRecorded && (isCompared || reference === undefined)) return true;
        return this.#isSameAsset(venue, item, reference);
      };
      await this.#update(venue, wanted, canRecord, errors);
      for (const base of priceOf.keys()) uncompared.delete(base);
    }
  }

  /** What a venue lists, or undefined when that is unknown. An empty list is taken for a failure of the exchange. */
  async #listOf(venue: Venue, errors: string[]): Promise<Ticker[] | undefined> {
    try {
      const tickers = await this.#recorder.tickers(venue);
      if (tickers.length > 0) return tickers;
      this.#fail(errors, venue.exchange, 'the list of tickers is empty');
    } catch (error) {
      this.#fail(errors, venue.exchange, error);
    }
    return undefined;
  }

  /** Stops the recorded tickers of a venue that are not wanted or that `canRecord` refuses, then starts the missing ones. */
  async #update(
    venue: Venue,
    wanted: Wanted[],
    canRecord: (item: Wanted, isRecorded: boolean) => boolean,
    errors: string[],
  ) {
    if (this.#isClosed) return;
    const recorded = this.#recorder.markets().filter((market) => isSameVenue(market, venue));
    const keyOf = (symbol: string, scale: number) => `${symbol} ${scale}`;
    const baseOf = new Map(recorded.map((item) => [keyOf(item.symbol, item.scale), item.base]));
    const accepted = wanted.filter((item) =>
      canRecord(item, baseOf.has(keyOf(item.ticker.symbol, item.scale))),
    );
    const keys = new Set(accepted.map(({ ticker, scale }) => keyOf(ticker.symbol, scale)));
    for (const market of recorded) {
      if (keys.has(keyOf(market.symbol, market.scale))) continue;
      await this.#change(marketName(market), () => this.#recorder.stop(market.id), errors);
    }
    for (const item of accepted) {
      const { ticker, base, scale } = item;
      // A start of one that is recorded only updates its base.
      if (baseOf.get(keyOf(ticker.symbol, scale)) === base) continue;
      await this.#change(
        nameOf(venue, item),
        () => this.#recorder.start(venue, ticker, { base, scale }),
        errors,
      );
    }
  }

  /** One start or stop, and then a turn for live trades, in which the service can stop too. */
  async #change(name: string, change: () => unknown, errors: string[]) {
    if (this.#isClosed) return;
    try {
      change();
    } catch (error) {
      this.#fail(errors, name, error);
    }
    await nextTurn();
  }

  /** Whether the price of a ticker is near that of Binance. The same name can be another asset. */
  #isSameAsset(venue: Venue, item: Wanted, reference: number | undefined) {
    const price = item.ticker.price * item.scale;
    const name = nameOf(venue, item);
    if (reference !== undefined && isSamePrice(price, reference)) {
      this.#refused.delete(name);
      return true;
    }
    if (!this.#isClosed && !this.#refused.has(name)) {
      this.#refused.add(name);
      const other = reference === undefined ? 'unknown' : reference;
      console.error(
        `${name} is not recorded: its price is ${Number(price.toPrecision(6))}, that of ${item.base} on ${LEADER.exchange} ${other}`,
      );
    }
    return false;
  }

  #fail(errors: string[], what: string, error: unknown) {
    if (this.#isClosed) return;
    const text = `${what}: ${messageOf(error)}`;
    console.error(text);
    errors.push(text);
  }
}
