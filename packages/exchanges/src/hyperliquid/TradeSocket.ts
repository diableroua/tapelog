import { MINUTE, SECOND } from '@tapelog/core';
import { openSocket } from '../openSocket.ts';
import { RecentIds } from '../RecentIds.ts';
import type { StreamHandlers, TradePoint } from '../types.ts';
import { isSubscriptionAnswer, readMessage } from './trades.ts';

const STREAM = 'wss://api.hyperliquid.xyz/ws';
const PING = '{"method":"ping"}';
/** How long a subscription waits for its answer. */
const ANSWER_MS = 10 * SECOND;
/** The list of coins is fetched again at most this often, and a coin missing from it is checked again this often. */
const LIST_MS = MINUTE;
const MAX_DELAY_MS = 30 * MINUTE;
/** After this many connections in a row closed with subscriptions and no answer, the coins sent are checked. */
const MAX_SILENT_CLOSES = 3;

interface Coin {
  recent: RecentIds;
  onState: StreamHandlers['onState'];
  /** Hyperliquid listed the coin at the last check, undefined before the first one. Only a listed coin is subscribed. */
  isListed: boolean | undefined;
  /** Its subscription was sent on this connection and did not time out. */
  isSent: boolean;
  /** Its subscription was answered on this connection: it is connected. */
  isAnswered: boolean;
  /** Its next trades are the snapshot of the latest ones that a subscription starts with. */
  isSubscribing: boolean;
  /** Subscriptions in a row that got no answer. */
  timeouts: number;
  /** Waits for the answer, the next check of the list or the next attempt. */
  timer?: ReturnType<typeof setTimeout>;
}

const request = (method: 'subscribe' | 'unsubscribe', coin: string) =>
  JSON.stringify({ method, subscription: { type: 'trades', coin } });

/**
 * One WebSocket for the trades of every coin, opened with the first coin and closed with the last: Hyperliquid
 * allows 10 per IP. A subscription of an unknown coin closes the socket with every other one on it, so a coin is
 * subscribed only while Hyperliquid lists it.
 */
export class TradeSocket {
  #listCoins: () => Promise<string[]>;

  #listing: Promise<Set<string>> | undefined;

  #listed: Set<string> | undefined;

  /** The list was fetched less than a minute ago: a timer, so that it runs on the same clock as the others. */
  #isListRecent = false;

  /** A subscription was sent on this connection and no answer came since. */
  #isAnswerless = false;

  /** Connections in a row that closed while #isAnswerless. */
  #silentCloses = 0;

  #coins = new Map<string, Coin>();

  #close: (() => void) | undefined;

  #send: ((message: string) => void) | undefined;

  #restart: (() => void) | undefined;

  /** listCoins gives the names of all coins that Hyperliquid lists. */
  constructor(listCoins: () => Promise<string[]>) {
    this.#listCoins = listCoins;
  }

  /** Streams the trades of a coin until the returned function is called. See `Exchange.openStream`. */
  add(coin: string, { onState, ...handlers }: StreamHandlers, after?: TradePoint): () => void {
    if (this.#coins.has(coin)) throw new Error(`Hyperliquid ${coin} is streamed already`);
    const state: Coin = {
      recent: new RecentIds(handlers, after),
      onState,
      isListed: undefined,
      isSent: false,
      isAnswered: false,
      isSubscribing: false,
      timeouts: 0,
    };
    this.#coins.set(coin, state);
    this.#close ??= this.#open();
    void this.#check(coin, state);
    return () => this.#remove(coin, state);
  }

  #open() {
    return openSocket(STREAM, {
      name: 'Hyperliquid, all coins',
      ping: PING,
      isSubscribed: isSubscriptionAnswer,
      onState: (isConnected) => {
        // Each coin is connected by the answer to its own subscription.
        if (!isConnected) this.#onClose();
      },
      onOpen: (send, restart) => {
        this.#send = send;
        this.#restart = restart;
        for (const [coin, state] of this.#coins) this.#subscribe(coin, state);
      },
      onMessage: (text) => this.#onMessage(text),
    });
  }

  /**
   * Subscribes the coin when Hyperliquid lists it, otherwise checks again every minute: it stays not connected
   * until then. isFresh asks for a list no older than a minute even when the coin was in the last one.
   */
  async #check(coin: string, state: Coin, isFresh = false) {
    let isListed: boolean | undefined;
    try {
      isListed = await this.#isListed(coin, isFresh);
    } catch (error) {
      console.error(`Hyperliquid: no list of coins to check ${coin}`, error);
    }
    if (this.#coins.get(coin) !== state) return;
    if (isListed) {
      state.isListed = true;
      this.#subscribe(coin, state);
      return;
    }
    if (isListed === false && state.isListed !== false) {
      console.error(
        `Hyperliquid does not list ${coin}: not subscribed, checked again every minute`,
      );
      state.isListed = false;
    }
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      void this.#check(coin, state);
    }, LIST_MS);
  }

  /**
   * True when the list has the coin. The list is fetched again when it lacks the coin, at most once a minute. When
   * that fails, the last list answers.
   */
  async #isListed(coin: string, isFresh: boolean): Promise<boolean> {
    if (!isFresh && this.#listed?.has(coin)) return true;
    if (!this.#isListRecent) {
      this.#isListRecent = true;
      setTimeout(() => {
        this.#isListRecent = false;
      }, LIST_MS).unref();
      this.#listing = this.#listCoins().then(
        (coins) => {
          this.#listed = new Set(coins);
          return this.#listed;
        },
        (error: unknown) => {
          if (!this.#listed) throw error;
          console.error('Hyperliquid: no new list of coins, the last one is used', error);
          return this.#listed;
        },
      );
    }
    return (await this.#listing!).has(coin);
  }

  /** Does nothing when the coin's subscription on this connection was sent and is still waiting, or answered. */
  #subscribe(coin: string, state: Coin) {
    if (!this.#send || !state.isListed || state.isSent || state.isAnswered) return;
    clearTimeout(state.timer);
    state.isSent = true;
    this.#isAnswerless = true;
    // Armed here, so that a repeated answer cannot take live trades for the snapshot.
    state.isSubscribing = true;
    this.#send(request('subscribe', coin));
    state.timer = setTimeout(() => this.#onTimeout(coin, state), ANSWER_MS);
  }

  /**
   * The first missing answer restarts the socket. When it is missing again, the coin waits longer each time and is
   * checked against a fresh list before it is subscribed again, so that one coin cannot keep restarting the socket.
   */
  #onTimeout(coin: string, state: Coin) {
    state.timeouts++;
    state.isSent = false;
    console.error(
      `Hyperliquid ${coin}: no answer to the subscription in 10 s, ${state.timeouts} times in a row`,
    );
    if (state.timeouts === 1) {
      this.#restart?.();
      return;
    }
    const delay = Math.min(MAX_DELAY_MS, ANSWER_MS * 2 ** (state.timeouts - 1));
    state.timer = setTimeout(() => {
      void this.#check(coin, state, true);
    }, delay);
  }

  #onMessage(text: string) {
    const { subscribed, coin, trades } = readMessage(text);
    if (subscribed !== undefined) {
      const state = this.#coins.get(subscribed);
      // A late answer for a closed stream: the subscription lives on the server.
      if (!state) {
        this.#send?.(request('unsubscribe', subscribed));
        return;
      }
      this.#isAnswerless = false;
      // A late answer still counts: the subscription is there.
      if (state.isAnswered) return;
      clearTimeout(state.timer);
      state.isAnswered = true;
      state.timeouts = 0;
      state.onState(true);
      return;
    }
    const state = coin === undefined ? undefined : this.#coins.get(coin);
    // An empty snapshot (a coin that never traded) has no coin to tell whose it is, so the first live trades
    // count as the snapshot. That is safe: without the last trade among them, the first one is not next.
    if (!state || trades.length === 0) return;
    if (state.isSubscribing) state.recent.snapshot(trades);
    else for (const trade of trades) state.recent.push(trade);
    state.isSubscribing = false;
  }

  /**
   * The socket closed or will reconnect: every listed coin is subscribed again on the next connection. When
   * connections keep closing before any answer, a subscription may be what closes them, so the coins sent are
   * checked against a fresh list.
   */
  #onClose() {
    const unanswered = [...this.#coins].filter(([, state]) => state.isSent && !state.isAnswered);
    this.#silentCloses = this.#isAnswerless && unanswered.length ? this.#silentCloses + 1 : 0;
    this.#isAnswerless = false;
    this.#send = undefined;
    this.#restart = undefined;
    for (const state of this.#coins.values()) {
      if (state.isAnswered) state.onState(false);
      // A coin not listed keeps waiting for its next check.
      if (state.isListed) clearTimeout(state.timer);
      state.isSent = false;
      state.isAnswered = false;
      // Trades may be missed before the next subscription, whose snapshot may not reach back far enough.
      state.recent.reconnect();
    }
    if (this.#silentCloses < MAX_SILENT_CLOSES) return;
    this.#silentCloses = 0;
    const coins = unanswered.map(([coin]) => coin);
    console.error(
      `Hyperliquid: ${MAX_SILENT_CLOSES} connections closed before answering ${coins.join(', ')}`,
    );
    for (const [coin, state] of unanswered) void this.#check(coin, state, true);
  }

  #remove(coin: string, state: Coin) {
    if (this.#coins.get(coin) !== state) return;
    this.#coins.delete(coin);
    clearTimeout(state.timer);
    if (this.#coins.size === 0) {
      this.#close!();
      this.#close = undefined;
      this.#send = undefined;
      this.#restart = undefined;
      return;
    }
    // Unsubscribing a coin without a subscription gets an error, which would restart the socket. An answer that
    // comes later is unsubscribed then.
    if (state.isAnswered) this.#send?.(request('unsubscribe', coin));
  }
}
