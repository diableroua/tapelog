import { openSocket } from '../openSocket.ts';
import { RecentIds } from '../RecentIds.ts';
import type { StreamHandlers, TradePoint } from '../types.ts';
import { isSubscriptionAnswer, readMessage } from './trades.ts';

const STREAM = 'wss://api.hyperliquid.xyz/ws';
const PING = '{"method":"ping"}';
/** A coin whose subscription was cut off by the socket this many times in a row is not subscribed again. */
const MAX_REFUSALS = 3;

type Coin = {
	recent: RecentIds;
	onState: StreamHandlers['onState'];
	/** Its subscription was sent on this connection. */
	isSent: boolean;
	/** Its subscription was answered on this connection. */
	isConnected: boolean;
	/** Its next trades are the snapshot of the latest ones that a subscription starts with. */
	isSubscribing: boolean;
	/** The socket closed before its subscription was answered, so many times in a row. */
	refusals: number;
};

const request = (method: 'subscribe' | 'unsubscribe', coin: string) =>
	JSON.stringify({ method, subscription: { type: 'trades', coin } });

/**
 * One WebSocket for the trades of every coin: Hyperliquid allows 10 per IP. Opened with the first coin and closed
 * with the last. Subscriptions are sent one at a time: an unknown coin closes the socket at once, and then the
 * coin waiting for its answer is the one to blame.
 */
export class TradeSocket {
	#coins = new Map<string, Coin>();
	#close: (() => void) | undefined;
	#send: ((message: string) => void) | undefined;
	/** The coin whose subscription waits for its answer. */
	#pending: string | undefined;

	/** Streams the trades of a coin until the returned function is called. See `Exchange.openStream`. */
	add(coin: string, { onState, ...handlers }: StreamHandlers, after?: TradePoint): () => void {
		if (this.#coins.has(coin)) throw new Error(`Hyperliquid ${coin} is streamed already`);
		const state: Coin = {
			recent: new RecentIds(handlers, after),
			onState,
			isSent: false,
			isConnected: false,
			isSubscribing: false,
			refusals: 0,
		};
		this.#coins.set(coin, state);
		if (this.#close) this.#subscribeNext();
		else this.#open();
		return () => this.#remove(coin, state);
	}

	#open() {
		this.#close = openSocket(STREAM, {
			ping: PING,
			isSubscribed: isSubscriptionAnswer,
			onState: (isConnected) => {
				// Each coin is connected by the answer to its own subscription.
				if (!isConnected) this.#onClose();
			},
			onOpen: (send) => {
				this.#send = send;
				this.#subscribeNext();
			},
			onMessage: (text) => this.#onMessage(text),
		});
	}

	#onMessage(text: string) {
		const { subscribed, coin, trades } = readMessage(text);
		if (subscribed !== undefined) {
			const state = this.#coins.get(subscribed);
			if (state) {
				state.refusals = 0;
				state.isConnected = true;
				state.isSubscribing = true;
				state.onState(true);
			}
			if (subscribed === this.#pending) {
				this.#pending = undefined;
				this.#subscribeNext();
			}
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

	/** Sends the subscription of the next coin that has none on this connection, once the previous one is answered. */
	#subscribeNext() {
		if (!this.#send || this.#pending !== undefined) return;
		for (const [coin, state] of this.#coins) {
			if (state.isSent || state.refusals >= MAX_REFUSALS) continue;
			state.isSent = true;
			this.#pending = coin;
			this.#send(request('subscribe', coin));
			return;
		}
	}

	/** The socket closed or will reconnect: every coin starts again on the next connection. */
	#onClose() {
		const pending = this.#pending === undefined ? undefined : this.#coins.get(this.#pending);
		if (pending && ++pending.refusals === MAX_REFUSALS) {
			console.error(`Hyperliquid ${this.#pending}: the socket closed before every answer: not subscribed again`);
		}
		this.#send = undefined;
		this.#pending = undefined;
		for (const state of this.#coins.values()) {
			if (state.isConnected) state.onState(false);
			state.isSent = false;
			state.isConnected = false;
			state.isSubscribing = false;
			// Trades may be missed before the next subscription, whose snapshot may not reach back far enough.
			state.recent.reconnect();
		}
	}

	#remove(coin: string, state: Coin) {
		if (this.#coins.get(coin) !== state) return;
		this.#coins.delete(coin);
		if (this.#coins.size === 0) {
			this.#close!();
			this.#close = undefined;
			this.#send = undefined;
			this.#pending = undefined;
			return;
		}
		// Unsubscribing a coin that has no subscription is answered with an error, which would restart the socket.
		if (state.isSent) this.#send?.(request('unsubscribe', coin));
		if (this.#pending === coin) {
			this.#pending = undefined;
			this.#subscribeNext();
		}
	}
}
