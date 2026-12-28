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

  /** Of the last check that read Binance, by coin. Unknown before the first one after a start. */
  #turnover: Map<string, number> | undefined;

  /** When the last check in which nothing failed began, since the start of the service. */
  #checkedTs: number | null = null;

  /** Of the last check. */
  #errors: string[] = [];

  /** Names of tickers refused by their price, so that each is logged once. */
  #refused = new Set<string>();

  constructor({ storage, recorder, limits }: Options) {
    this.#storage = storage;
    this.#recorder = recorder;
    this.#limits = limits;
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
      if (errors.length === 0) this.#checkedTs = now;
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
    this.#storage.coins.replace(nextCoins(this.#storage.coins.list(), turnover, this.#limits, now));
    this.#turnover = turnover;

    const others = this.#recorder
      .venues()
      .filter((venue) => venue.type === LEADER.type && !isSameVenue(venue, LEADER));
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
      const isSame = (item: Wanted) => this.#isSameAsset(venue, item, priceOf.get(item.base));
      await this.#update(venue, wanted, isSame, errors);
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

  /** Stops the recorded tickers of a venue that are not wanted, then starts the missing ones that `canStart` lets in. */
  async #update(
    venue: Venue,
    wanted: Wanted[],
    canStart: (item: Wanted) => boolean,
    errors: string[],
  ) {
    if (this.#isClosed) return;
    const recorded = this.#recorder.markets().filter((market) => isSameVenue(market, venue));
    const keyOf = (symbol: string, scale: number) => `${symbol} ${scale}`;
    const wantedKeys = new Set(wanted.map(({ ticker, scale }) => keyOf(ticker.symbol, scale)));
    for (const market of recorded) {
      if (wantedKeys.has(keyOf(market.symbol, market.scale))) continue;
      await this.#change(marketName(market), () => this.#recorder.stop(market.id), errors);
    }
    const baseOf = new Map(recorded.map((item) => [keyOf(item.symbol, item.scale), item.base]));
    for (const item of wanted) {
      const { ticker, base, scale } = item;
      const known = baseOf.get(keyOf(ticker.symbol, scale));
      // One that is recorded goes on whatever its price. A start only updates its base.
      if (known === base || (known === undefined && !canStart(item))) continue;
      const name = marketName({ ...venue, symbol: ticker.symbol, scale });
      await this.#change(name, () => this.#recorder.start(venue, ticker, { base, scale }), errors);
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
  #isSameAsset(venue: Venue, { ticker, base, scale }: Wanted, reference: number | undefined) {
    const price = ticker.price * scale;
    const name = marketName({ ...venue, symbol: ticker.symbol, scale });
    if (reference !== undefined && isSamePrice(price, reference)) {
      this.#refused.delete(name);
      return true;
    }
    if (!this.#isClosed && !this.#refused.has(name)) {
      this.#refused.add(name);
      const other = reference === undefined ? 'unknown' : reference;
      console.error(
        `${name} is not recorded: its price is ${Number(price.toPrecision(6))}, that of ${base} on ${LEADER.exchange} ${other}`,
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
