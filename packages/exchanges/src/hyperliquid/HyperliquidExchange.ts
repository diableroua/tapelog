import type { Instrument } from '@tapelog/contracts';
import { HistoryLimit } from '../HistoryLimit.ts';
import { tradesOfHole } from '../tradesOfHole.ts';
import type { Exchange, Hole, StreamHandlers, TradePoint } from '../types.ts';
import { HyperliquidInfo } from './info.ts';
import { toTickers, type RawMeta } from './tickers.ts';
import { TradeSocket } from './TradeSocket.ts';
import { parseTrade, type RawTrade } from './trades.ts';

const NO_HISTORY = 'Hyperliquid keeps no trade history';

/**
 * Main Hyperliquid perpetuals, settled in USDC. Trade ids are not ordered, and there is no history beyond the last
 * 10 trades, so only a hole that short is filled. Everything before the first recorded trade stays missing. All
 * coins share one WebSocket.
 */
export class HyperliquidExchange implements Exchange {
  readonly name = 'Hyperliquid';

  readonly type = 'usdm';

  #info = new HyperliquidInfo();

  #socket = new TradeSocket(async () => {
    const [{ universe }] = await this.#info.post<RawMeta>({ type: 'metaAndAssetCtxs' });
    return universe.map(({ name }) => name);
  });

  async listTickers() {
    return toTickers(await this.#info.post<RawMeta>({ type: 'metaAndAssetCtxs' }));
  }

  openStream({ symbol }: Instrument, handlers: StreamHandlers, after?: TradePoint) {
    return this.#socket.add(symbol, handlers, after);
  }

  /**
   * Throws one HistoryLimit for every hole the latest trades do not reach back over. The trade after the hole was
   * received already, so a list that ends before it is a wrong answer, however quiet the coin.
   */
  async *loadHole({ symbol }: Instrument, hole: Hole) {
    const answer = await this.#info.post<RawTrade[]>({ type: 'recentTrades', coin: symbol });
    // Newest first in the answer. Reversed, trades of one millisecond are in the order of the stream.
    const latest = answer.map(parseTrade).reverse();
    if (!latest.length || latest.at(-1)!.ts < hole.before.ts) {
      throw new Error(
        'Hyperliquid gave a list of the latest trades that ends before the end of the hole',
      );
    }
    const trades = tradesOfHole(latest, hole, this.name);
    if (!trades) {
      throw new HistoryLimit(NO_HISTORY, { limit: 'no trade history beyond the last 10 trades' });
    }
    if (trades.length) yield trades;
  }
}
