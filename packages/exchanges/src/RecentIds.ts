import { MINUTE, isoTime, type Trade } from '@tapelog/core';
import type { StreamHandlers, TradePoint } from './types.ts';

/**
 * How long ids are kept behind the last trade. Bybit's latest trades from REST reach back 20-60 s, a Hyperliquid
 * snapshot about 20 s, and a resend comes within seconds: two minutes cover them all with a margin, and memory stays
 * within the trades of two minutes.
 */
const KEEP_MS = 2 * MINUTE;

/**
 * Live trades of an exchange whose ids are not ordered, so they cannot show a gap: only a new connection can.
 * Drops trades sent again, by a resend or by a snapshot of the latest trades. A snapshot that reaches back past the
 * last trade proves that nothing was missed after it, so the trades after it are next. Trades it has before the
 * last one that never came are reported by the passed trades around them.
 */
export class RecentIds {
  #onTrade: StreamHandlers['onTrade'];

  #onMissed: StreamHandlers['onMissed'];

  #last: TradePoint | undefined;

  /**
   * Times of the passed trades by id, in the order passed, which is also time order: those no older than KEEP_MS
   * before the last one, and the newest older one, so that every trade in that time has the one before it.
   */
  #times = new Map<Trade['id'], number>();

  /** Times of the trades reported missing no older than KEEP_MS, by id: they are loaded, never passed. */
  #reported = new Map<Trade['id'], number>();

  /**
   * Times of the trades after reported runs no older than KEEP_MS, by id. The hole before such a trade brings every
   * trade between it and the one before, so a run before it is reported once, even when a later list shows more.
   */
  #reportedBefore = new Map<Trade['id'], number>();

  /** Time of the first trade after a possible loss: unknown older trades belong to the hole it starts. */
  #sinceTs = -Infinity;

  /** Nothing was missed since the last trade on this connection. */
  #isConnected = false;

  /** A trade was missed on this connection. */
  #isLost = false;

  /**
   * `after` is the last stored trade. Trades up to it are dropped, and a snapshot that reaches back past it proves
   * that nothing was missed since.
   */
  constructor(
    { onTrade, onMissed }: Pick<StreamHandlers, 'onTrade' | 'onMissed'>,
    after?: TradePoint,
  ) {
    this.#onTrade = onTrade;
    this.#onMissed = onMissed;
    if (!after) return;
    this.#remember(after);
    this.#sinceTs = after.ts;
  }

  /** Call on every connection that does not start with a snapshot: trades may have been missed before the next one. */
  reconnect() {
    this.#isConnected = false;
  }

  /**
   * Passes the trade on unless it was already seen or is older than the last one. An older one that came on this
   * connection is reported missing when no passed trade shares its millisecond: then the passed trades around it in
   * time are those around it in the stream.
   */
  push(trade: Trade) {
    if (this.#times.has(trade.id) || this.#reported.has(trade.id)) return;
    if (this.#last && trade.ts < this.#last.ts) {
      // A new connection may resend trades from before the hole that its first trade starts.
      if (!this.#isConnected) return;
      const isRecent = trade.ts > this.#sinceTs && trade.ts >= this.#last.ts - KEEP_MS;
      const around = isRecent ? this.#around(trade.ts) : undefined;
      if (!around) {
        this.#lose(trade, 'came after a later trade');
        return;
      }
      this.#reportRun(around[0], around[1], [trade]);
      return;
    }
    this.#pass(trade);
  }

  /**
   * The latest trades, oldest first, that a new connection starts with. Call instead of reconnect. A list loses
   * trades only at its old end and keeps the order of the stream within a millisecond, so when it has the last
   * trade, the trades after it are all that followed.
   */
  snapshot(trades: Trade[]) {
    const last = this.#last;
    const lastAt = last ? trades.findIndex((trade) => trade.id === last.id) : -1;
    if (lastAt >= 0) {
      this.#isConnected = true;
      this.#reportMissed(trades.slice(0, lastAt + 1));
      for (const trade of trades.slice(lastAt + 1)) this.push(trade);
      return;
    }
    // The oldest millisecond may be cut, so only an older first trade shows that the list should have the last one.
    if (last && trades.length > 0 && trades[0]!.ts < last.ts) {
      console.error(
        `Trades since ${isoTime(trades[0]!.ts)} lack trade ${last.id} of ${isoTime(last.ts)}`,
      );
    }
    this.reconnect();
    // Without the last trade, trades of its millisecond may have come before it and be stored already. The hole
    // that the next trade starts is loaded from the last trade's id, so it has those that came after.
    for (const trade of trades) if (!last || trade.ts > last.ts) this.push(trade);
  }

  /**
   * True for a trade before the last one that should have been passed on and was not. A trade in the millisecond of
   * the first trade after a loss is not counted even when it came after that trade: the list cannot show which.
   */
  #isMissed({ id, ts }: TradePoint): boolean {
    return (
      !this.#times.has(id) &&
      !this.#reported.has(id) &&
      ts > this.#sinceTs &&
      ts >= this.#last!.ts - KEEP_MS
    );
  }

  /**
   * Reports every run of trades in the list that should have been passed and were not, by the passed trades
   * around it: the list keeps the order of the stream, so nothing else came between them.
   */
  #reportMissed(trades: Trade[]) {
    let run: Trade[] = [];
    for (const trade of trades) {
      if (!this.#times.has(trade.id)) {
        if (this.#isMissed(trade)) run.push(trade);
        continue;
      }
      if (!run.length) continue;
      const after = this.#previous(trade.id);
      if (after) this.#reportRun(after, trade, run);
      else
        console.error(
          `Trades before ${trade.id} of ${isoTime(trade.ts)} were never received: not stored`,
        );
      run = [];
    }
  }

  #reportRun(after: TradePoint, before: TradePoint, run: Trade[]) {
    for (const { id, ts } of run) this.#reported.set(id, ts);
    if (this.#reportedBefore.has(before.id)) return;
    this.#reportedBefore.set(before.id, before.ts);
    const what = `${run.length} trades from ${isoTime(run[0]!.ts)} were never received in time`;
    console.error(`${what}: reported as missing between ${after.id} and ${before.id}`);
    this.#onMissed({ id: after.id, ts: after.ts }, { id: before.id, ts: before.ts });
  }

  /** The trade passed just before the one with this id. */
  #previous(id: Trade['id']): TradePoint | undefined {
    let previous: TradePoint | undefined;
    for (const [oldId, ts] of this.#times) {
      if (oldId === id) return previous;
      previous = { id: oldId, ts };
    }
    return undefined;
  }

  /** The passed trades just before and after ts, when none was at ts. */
  #around(ts: number): [TradePoint, TradePoint] | undefined {
    let previous: TradePoint | undefined;
    for (const [id, oldTs] of this.#times) {
      if (oldTs === ts) return undefined;
      if (oldTs > ts) return previous && [previous, { id, ts: oldTs }];
      previous = { id, ts: oldTs };
    }
    return undefined;
  }

  /** It is not stored: trades after it are. The next trade starts a hole, so that the loader checks the time after it. */
  #lose(trade: Trade, why: string) {
    console.error(
      `Trade ${trade.id} of ${isoTime(trade.ts)} ${why}, last ${isoTime(this.#last!.ts)}: not stored`,
    );
    this.#isLost = true;
  }

  #pass(trade: Trade) {
    const isNext = this.#isConnected && !this.#isLost;
    if (!isNext) this.#sinceTs = trade.ts;
    this.#isConnected = true;
    this.#isLost = false;
    this.#remember(trade);
    this.#onTrade(trade, isNext);
  }

  #remember({ id, ts }: TradePoint) {
    this.#last = { id, ts };
    this.#times.set(id, ts);
    const fromTs = ts - KEEP_MS;
    let older: Trade['id'] | undefined;
    for (const [oldId, oldTs] of this.#times) {
      if (oldTs >= fromTs) break;
      if (older !== undefined) this.#times.delete(older);
      older = oldId;
    }
    for (const reported of [this.#reported, this.#reportedBefore]) {
      for (const [oldId, oldTs] of reported) if (oldTs < fromTs) reported.delete(oldId);
    }
  }
}
