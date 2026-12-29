import type { CoinsView } from '@tapelog/contracts';
import { HOUR, MINUTE } from '@tapelog/core';
import type { ListedTicker } from '@tapelog/exchanges';
import { nextTurn, type Recorder } from '../feed/index.ts';
import { marketName, type Storage } from '../storage/index.ts';
import { isSamePrice, scaleTo } from './matchCoin.ts';
import { nextCoins, turnoverOf, type CoinLimits, type Turnover } from './nextCoins.ts';

const EVERY_MS = HOUR;
/** After a check in which something failed. */
const RETRY_MS = 5 * MINUTE;
/** A list older than this is asked for again, so that a check after a failure sees a new one. */
const LIST_FOR_MS = MINUTE;
/** Its turnover chooses the coins, and its unit of price leads. */
const LEADER = 'Binance';

interface Options {
  storage: Pick<Storage, 'coins'>;
  recorder: Pick<Recorder, 'exchanges' | 'markets' | 'listed' | 'start' | 'stop'>;
  limits: CoinLimits;
}
/** A ticker of a chosen coin, and what its prices are multiplied by to be in the unit of `base`. */
interface Wanted {
  ticker: ListedTicker;
  base: string;
  scale: number;
}

/** What a check needs of a ticker and its exchange did not tell. The turnover counts only on Binance. */
function missingOf({ price, tickSize, volumeUsd }: ListedTicker, isLeader: boolean) {
  if (price === null) return 'price';
  if (tickSize === null) return 'tick size';
  return isLeader && volumeUsd === null ? 'turnover' : undefined;
}

/** What a network error does not say itself: "fetch failed" has the reason in its cause, sometimes only as a code. */
function causeOf(error: unknown) {
  const cause = error instanceof Error ? error.cause : undefined;
  if (!(cause instanceof Error)) return undefined;
  return cause.message || ('code' in cause ? cause.code : undefined);
}

/** In one line, as it is shown on the screen. */
function messageOf(error: unknown) {
  const cause = causeOf(error);
  const text = error instanceof Error ? error.message : String(error);
  return (cause ? `${text}: ${String(cause)}` : text).replace(/\s+/g, ' ').trim();
}

/** Chooses the coins by their turnover on Binance, and has the recorder record all their tickers and no others. */
export class CoinChooser {
  #storage: Options['storage'];

  #recorder: Options['recorder'];

  #limits: CoinLimits;

  /** When the last check began, by the clock. */
  #startedAt = -Infinity;

  #isChecking = false;

  #isClosed = false;

  /** Of the last check that read Binance, by coin. Unknown before the first one after a start. */
  #turnover: Turnover | undefined;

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
      this.#fail(errors, `Cannot check the coins of ${LEADER}`, error);
    } finally {
      this.#errors = errors;
      this.#isChecking = false;
    }
  }

  view(): CoinsView {
    const turnover = this.#turnover;
    const coins = this.#storage.coins.list().map(({ base }) => ({
      base,
      // A coin that Binance no longer lists has no turnover.
      volumeUsd: turnover && !turnover.incomplete.has(base) ? (turnover.usd.get(base) ?? 0) : null,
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
    if (turnover.usd.size === 0) {
      this.#fail(errors, LEADER, 'the list of tickers has no crypto');
      return;
    }
    this.#storage.coins.replace(nextCoins(this.#storage.coins.list(), turnover, this.#limits, now));
    this.#turnover = turnover;

    const others = this.#recorder.exchanges().filter((exchange) => exchange !== LEADER);
    const lists = await Promise.all(others.map((exchange) => this.#listOf(exchange, errors)));
    if (this.#isClosed) return;
    // The most traded first: a ticker belongs to that one of two units of a coin.
    const bases = this.view().coins.map(({ base }) => base);
    const crypto = leading.filter(({ isCrypto }) => isCrypto === true);
    const ofChosen = crypto.filter(({ base }) => bases.includes(base));
    this.#nameMissing(LEADER, ofChosen, errors);
    // Whether a coin that is not chosen should be is unknown while its turnover is: what is recorded of it goes on.
    const recorded = new Set(this.#recordedOn(LEADER).map(({ symbol }) => symbol));
    const undecided = crypto.filter(
      ({ base, symbol }) =>
        !bases.includes(base) && turnover.incomplete.has(base) && recorded.has(symbol),
    );
    await this.#update(
      LEADER,
      [...ofChosen, ...undecided].map((ticker) => ({ ticker, base: ticker.base, scale: 1 })),
      () => true,
      errors,
    );

    const priceOf = new Map<string, number>();
    for (const { base, price } of crypto.toSorted(
      (a, b) => (a.volumeUsd ?? -1) - (b.volumeUsd ?? -1),
    )) {
      if (price !== null) priceOf.set(base, price); // the most traded one last
    }
    for (const [i, exchange] of others.entries()) {
      const tickers = lists[i];
      if (!tickers) continue;
      if (this.#isClosed) return;
      const marketOf = new Map(this.#recordedOn(exchange).map((market) => [market.symbol, market]));
      const wanted = tickers.flatMap<Wanted>((ticker) => {
        const units = bases.filter((base) => scaleTo(base, ticker) !== undefined);
        let [base] = units;
        if (base === undefined) return [];
        const isUnknown =
          ticker.price === null ||
          ticker.tickSize === null ||
          !priceOf.has(base) ||
          units.some((unit) => turnover.incomplete.has(unit));
        const market = marketOf.get(ticker.symbol);
        // Nothing moves to another unit on what is unknown: it would stop, and could not start again.
        if (isUnknown && market && scaleTo(market.base, ticker) === market.scale)
          base = market.base;
        return [{ ticker, base, scale: scaleTo(base, ticker)! }];
      });
      this.#nameMissing(
        exchange,
        wanted.map(({ ticker }) => ticker),
        errors,
      );
      const isSame = (item: Wanted, price: number) =>
        this.#isSameAsset(exchange, item, price, priceOf.get(item.base));
      await this.#update(exchange, wanted, isSame, errors);
    }
  }

  #recordedOn(exchange: string) {
    return this.#recorder.markets().filter((market) => market.exchange === exchange);
  }

  /** What an exchange lists, or undefined when that is unknown. A list without any price is a failure of the exchange. */
  async #listOf(exchange: string, errors: string[]): Promise<ListedTicker[] | undefined> {
    try {
      const tickers = await this.#recorder.listed(exchange, LIST_FOR_MS);
      if (tickers.some(({ price }) => price !== null)) return tickers;
      const problem = tickers.length > 0 ? 'has no prices' : 'is empty';
      this.#fail(errors, exchange, `the list of tickers ${problem}`);
    } catch (error) {
      this.#fail(errors, exchange, error);
    }
    return undefined;
  }

  /** Names the tickers of chosen coins about which their exchange did not tell enough. */
  #nameMissing(exchange: string, tickers: ListedTicker[], errors: string[]) {
    for (const ticker of tickers) {
      const missing = missingOf(ticker, exchange === LEADER);
      const name = marketName({ exchange, symbol: ticker.symbol, scale: 1 });
      if (missing) this.#fail(errors, name, `listed without a ${missing}`);
    }
  }

  /**
   * Stops the recorded tickers of an exchange that are not wanted, then starts the missing ones that have a price and that
   * `canStart` lets in.
   */
  async #update(
    exchange: string,
    wanted: Wanted[],
    canStart: (item: Wanted, price: number) => boolean,
    errors: string[],
  ) {
    if (this.#isClosed) return;
    const recorded = this.#recordedOn(exchange);
    const keyOf = (symbol: string, scale: number) => `${symbol} ${scale}`;
    const wantedKeys = new Set(wanted.map(({ ticker, scale }) => keyOf(ticker.symbol, scale)));
    for (const market of recorded) {
      if (wantedKeys.has(keyOf(market.symbol, market.scale))) continue;
      await this.#change(marketName(market), () => this.#recorder.stop(market.id), errors);
    }
    const baseOf = new Map(recorded.map((item) => [keyOf(item.symbol, item.scale), item.base]));
    for (const item of wanted) {
      const { ticker, base, scale } = item;
      const { price, tickSize } = ticker;
      const known = baseOf.get(keyOf(ticker.symbol, scale));
      // One that is recorded goes on whatever its price. A start only updates its base.
      if (known === base || price === null || tickSize === null) continue;
      if (known === undefined && !canStart(item, price)) continue;
      const name = marketName({ exchange, symbol: ticker.symbol, scale });
      await this.#change(
        name,
        () => this.#recorder.start(exchange, { ...ticker, price, tickSize }, { base, scale }),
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
  #isSameAsset(
    exchange: string,
    { ticker, base, scale }: Wanted,
    ownPrice: number,
    reference: number | undefined,
  ) {
    const price = ownPrice * scale;
    const name = marketName({ exchange, symbol: ticker.symbol, scale });
    if (reference !== undefined && isSamePrice(price, reference)) {
      this.#refused.delete(name);
      return true;
    }
    if (!this.#isClosed && !this.#refused.has(name)) {
      this.#refused.add(name);
      const other = reference === undefined ? 'unknown' : reference;
      console.error(
        `${name} is not recorded: its price is ${Number(price.toPrecision(6))}, that of ${base} on ${LEADER} ${other}`,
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
