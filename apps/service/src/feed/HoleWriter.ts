import type { Market } from '@tapelog/contracts';
import { SECOND, type Trade } from '@tapelog/core';
import type { Join, Segment, Storage } from '../storage/index.ts';
import type { StoredHole } from './findHole.ts';
import { Ingest } from './Ingest.ts';
import { MarketRanker, rankerAt } from './MarketRanker.ts';
import { SETTLE_LOOKBACK_MS, settle } from './settle.ts';

const COMMIT_MS = 1000;
const secondOf = (ts: number) => ts - (ts % SECOND);

interface Options {
  storage: Storage;
  market: Market;
  hole: StoredHole;
  fromTs: number;
  isRanking: boolean;
}

function rankerAfter(storage: Storage, market: number, left: Segment | undefined): MarketRanker {
  if (!left) return new MarketRanker();
  const segments = storage.segments.list(market);
  return rankerAt(
    storage,
    market,
    segments,
    segments.findIndex(({ id }) => id === left.id),
    left.toTs + 1,
  );
}

/** Saves trades of one hole as a continuation of the segment before it. */
export class HoleWriter {
  #storage: Storage;

  #market: number;

  #ingest: Ingest;

  #join: Join;

  #reachedTs: number;

  #settledTs: number;

  #committedAt = Date.now();

  /** Whether some trades of the hole are stored: the next attempt starts after them. */
  hasSaved = false;

  constructor({ storage, market, hole: { left, right }, fromTs, isRanking }: Options) {
    this.#storage = storage;
    this.#market = market.id;
    const ranker = isRanking ? rankerAfter(storage, market.id, left) : undefined;
    this.#ingest = new Ingest({ storage, market, ranker, segmentId: left?.id });
    const joinTs = secondOf(right.fromTs);
    this.#join = { ts: joinTs, hasOpen: !left || secondOf(left.toTs) < joinTs };
    this.#settledTs = fromTs;
    this.#reachedTs = fromTs;
    // What happened after the last series before the hole was judged without the trades of the hole.
    // The last of them became known a little after its last trade.
    if (left)
      storage.series.unsettle(market.id, left.toTs - SETTLE_LOOKBACK_MS, left.toTs + SECOND);
  }

  /** Returns the time reached. */
  add(trades: Trade[]): number {
    for (const trade of trades) this.#ingest.push(trade);
    this.#reachedTs = trades.at(-1)?.ts ?? this.#reachedTs;
    // The second shared with the stored trades is saved once, or its bar would be joined wrongly.
    if (Date.now() - this.#committedAt >= COMMIT_MS && this.#reachedTs < this.#join.ts)
      this.#commit(false);
    return this.#reachedTs;
  }

  /**
   * After a failure: saves the trades so far, so that the next attempt continues after them. Not when they reach
   * the second shared with the stored trades, which has to be saved once.
   */
  keep() {
    if (this.#reachedTs < this.#join.ts) this.#commit(false);
  }

  /** Saves the rest. Returns the id of the segment, undefined when there was nothing to save. */
  finish(): number | undefined {
    this.#commit(true);
    return this.#ingest.segmentId;
  }

  #commit(isFinal: boolean) {
    this.#ingest.commit(isFinal, this.#join);
    this.hasSaved ||= this.#reachedTs > this.#settledTs;
    settle(this.#storage, this.#market, this.#settledTs - SETTLE_LOOKBACK_MS, this.#reachedTs);
    this.#settledTs = this.#reachedTs;
    this.#committedAt = Date.now();
  }
}
