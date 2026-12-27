import type { Instrument } from '@tapelog/contracts';
import { isoTime, type Trade } from '@tapelog/core';
import { HistoryLimit } from '../HistoryLimit.ts';
import { openSocket } from '../openSocket.ts';
import { RecentIds } from '../RecentIds.ts';
import { tradesOfHole } from '../tradesOfHole.ts';
import type { Exchange, Hole, StreamHandlers, TradePoint } from '../types.ts';
import { BybitRest } from './rest.ts';
import { toTickers } from './tickers.ts';
import { streamTrades, type RawStreamTrade } from './trades.ts';

const STREAM = 'wss://stream.bybit.com/v5/public/linear';
const PING = '{"op":"ping"}';

/** A stream message: the answer to subscribe or ping, or trades of a topic. */
interface Message {
  op?: string;
  success?: boolean;
  ret_msg?: string;
  topic?: string;
  data?: RawStreamTrade[];
}

const parse = (text: string) => JSON.parse(text) as Message;
const isSubscribed = (text: string) => {
  const { op, success } = parse(text);
  return op === 'subscribe' && success === true;
};

/**
 * True when the latest trades reach the first live trade, so that no trade between them can be missing. A list
 * that ends in the trade's millisecond without the trade may be cut inside it, so only a later trade counts.
 */
const reachesLive = (latest: Trade[], { id, ts }: Trade) =>
  latest.some((trade) => trade.id === id || trade.ts > ts);

/**
 * Linear perpetuals settled in USDT. Trade ids are not ordered, and a subscription sends no past trades, so every
 * connection starts with the latest trades from REST: a reconnection or restart shorter than their reach (about
 * 20 s for BTC) loses nothing. Holes come from the same list.
 */
export class BybitExchange implements Exchange {
  readonly name = 'Bybit';

  readonly type = 'usdm';

  #rest = new BybitRest();

  async listTickers() {
    const [instruments, tickers] = await Promise.all([
      this.#rest.instruments(),
      this.#rest.tickers(),
    ]);
    return toTickers(instruments, tickers);
  }

  openStream({ symbol }: Instrument, { onState, ...handlers }: StreamHandlers, after?: TradePoint) {
    const recent = new RecentIds(handlers, after);
    const topic = `publicTrade.${symbol}`;
    /** Counts connections, so that the latest trades fetched for an earlier one are ignored. */
    let connection = 0;
    /** Live trades that arrived while the latest trades were fetched, undefined when nothing is fetched. */
    let held: Trade[] | undefined;

    /** Starts the connection with the latest trades, then passes the trades held meanwhile. */
    const bridge = async (current: number) => {
      // The list reaches back only 20-60 s, so a later answer would rarely reach the last trade: one attempt.
      const latest = await this.#rest.recentTrades(symbol, 1).catch((error: unknown) => {
        console.error(`Bybit ${symbol}: no latest trades for a new connection`, error);
      });
      // A repeated subscribe answer starts a second bridge: only the first one to finish passes the held trades.
      if (current !== connection || !held) return;
      const pending = held;
      held = undefined;
      try {
        const first = pending[0];
        if (latest) recent.snapshot(latest);
        // REST can lag behind the stream: then trades between its list and the held ones may be missing.
        if (!latest || (first && !reachesLive(latest, first))) recent.reconnect();
        for (const trade of pending) recent.push(trade);
      } catch (error) {
        // Outside the socket's handlers a throw would end the process. The held trades after it are lost, so
        // the next trade starts a hole.
        console.error(`Bybit ${symbol}: passing the trades of a new connection failed`, error);
        recent.reconnect();
      }
    };

    const close = openSocket(STREAM, {
      name: `Bybit ${symbol}`,
      onState,
      ping: PING,
      isSubscribed,
      onOpen: (send) => {
        connection++;
        held = [];
        send(JSON.stringify({ op: 'subscribe', args: [topic] }));
      },
      onMessage: (text) => {
        const message = parse(text);
        if (message.op === 'subscribe') {
          // Thrown, it restarts the socket, which subscribes again.
          if (!message.success)
            throw new Error(`Bybit ${symbol}: subscribe failed: ${message.ret_msg}`);
          void bridge(connection);
          return;
        }
        if (message.topic !== topic) return;
        const trades = streamTrades(message.data!);
        if (held) held.push(...trades);
        else for (const trade of trades) recent.push(trade);
      },
    });
    return () => {
      connection++;
      close();
    };
  }

  /** Takes the hole from the latest trades. A HistoryLimit when they do not reach back to its start. */
  async *loadHole({ symbol }: Instrument, hole: Hole) {
    const latest = await this.#rest.recentTrades(symbol);
    // REST can lag behind the stream: such a list is no limit of the exchange, the next one may have the trades.
    if (!latest.length || latest.at(-1)!.ts < hole.before.ts) {
      throw new Error(
        'Bybit gave a list of the latest trades that ends before the end of the hole',
      );
    }
    const trades = tradesOfHole(latest, hole, this.name);
    if (!trades) {
      throw new HistoryLimit(`Bybit has trades only since ${isoTime(latest[0]!.ts)}`, {
        limit: 'only its latest 1000 trades are offered',
      });
    }
    if (trades.length) yield trades;
  }
}
