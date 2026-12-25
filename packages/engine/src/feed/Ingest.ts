import type { Market, SeriesRow } from '@tapelog/contracts';
import {
  Aggregator,
  DEFAULTS,
  SeriesBuilder,
  effectBin,
  sizeBin,
  type Series,
  type Trade,
} from '@tapelog/core';
import type { Batch, Join, RankEntry, Storage } from '../storage/index.ts';
import { UNRANKED, type MarketRanker } from './MarketRanker.ts';

const NO_AFTERMATH = { ret10: null, ret60: null, ret300: null, revertedTs: null };

interface Options {
  storage: Pick<Storage, 'save'>;
  market: Market;
  /** Without a ranker all series are stored and wait for rankPending. */
  ranker?: MarketRanker | undefined;
  /** The stored segment these trades continue. */
  segmentId?: number | undefined;
  /** The last price in that segment, so that the first trade can start a series. */
  priceBefore?: number | undefined;
}

/** Turns consecutive trades of one market into stored rows. */
export class Ingest {
  ranker: MarketRanker | undefined;

  #storage: Pick<Storage, 'save'>;

  #market: Market;

  #segmentId: number | undefined;

  #builder: SeriesBuilder;

  #aggregator: Aggregator;

  #trades: Batch['trades'];

  #series: SeriesRow[] = [];

  #ranks: RankEntry[] = [];

  #hasLost = false;

  constructor({ storage, market, ranker, segmentId, priceBefore }: Options) {
    this.#storage = storage;
    this.#market = market;
    this.#builder = new SeriesBuilder(DEFAULTS.gapMs, priceBefore);
    this.#aggregator = new Aggregator(market.baseStep);
    this.#segmentId = segmentId;
    this.ranker = ranker;
  }

  /** undefined until something is saved. */
  get segmentId() {
    return this.#segmentId;
  }

  /** The segment that the trades to come continue: the later part when it was cut. Call only after commit(). */
  set segmentId(segmentId: number | undefined) {
    this.#segmentId = segmentId;
  }

  push(trade: Trade) {
    this.#trades ??= { firstId: trade.id, lastId: trade.id, fromTs: trade.ts, toTs: trade.ts };
    this.#trades.lastId = trade.id;
    this.#trades.toTs = trade.ts;
    for (const series of this.#builder.push(trade)) this.#add(series);
    this.#aggregator.push(trade);
  }

  /**
   * Saves everything processed so far and returns the new series. `final` also closes the open ones.
   * After an error the unsaved trades are lost for this object, and it refuses to save anything more.
   */
  commit(final = false, join?: Join): SeriesRow[] {
    if (this.#hasLost) throw new Error('Trades before these were not saved');
    if (final) for (const series of this.#builder.advance(Infinity)) this.#add(series);
    if (!this.#trades && !this.#ranks.length) return [];
    const series = this.#series;
    const batch = {
      trades: this.#trades,
      ...this.#aggregator.drain(),
      series,
      ranks: this.#ranks,
      join,
    };
    this.#hasLost = true;
    this.#segmentId = this.#storage.save(this.#market.id, batch, this.#segmentId);
    this.#hasLost = false;
    this.#trades = undefined;
    this.#series = [];
    this.#ranks = [];
    return series;
  }

  #add({ side, startTs, knownTs, priceBefore, lastPrice, usd, trades, effectBps }: Series) {
    const entry: RankEntry = {
      knownTs,
      side,
      size: sizeBin(usd),
      effect: effectBin(effectBps),
      sizeClass: null,
    };
    const ranks = this.ranker ? this.ranker.rank(entry, effectBps) : UNRANKED;
    this.#ranks.push(entry);
    if (!ranks) return;
    const measured = { knownTs, side, startTs, priceBefore, lastPrice, usd, trades, effectBps };
    this.#series.push({ market: this.#market.id, ...measured, ...ranks, ...NO_AFTERMATH });
  }
}
