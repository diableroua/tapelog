import {
  DEFAULTS,
  SeriesBuilder,
  SeriesRanker,
  effectBin,
  labelOf,
  sizeBin,
  type Params,
  type Series,
  type Trade,
} from '@tapelog/core';

export type Label = 'pushed' | 'absorbed' | 'reverted';

export interface LabelEvent {
  label: Label;
  knownTs: number;
  series: Series;
  sizeRank: number;
  efficiency: number;
}

/** All labels of a stream of trades, including reversal, at the moment each became known. */
export class Labeler {
  #params: Params;

  #builder: SeriesBuilder;

  #ranker: SeriesRanker;

  #startTs: number | undefined;

  #watched: LabelEvent[] = [];

  constructor(params: Params = DEFAULTS) {
    this.#params = params;
    this.#builder = new SeriesBuilder(params.gapMs);
    this.#ranker = new SeriesRanker(params);
  }

  /** Returns labels that became known by this trade, in time order. */
  push(trade: Trade): LabelEvent[] {
    this.#startTs ??= trade.ts;
    const events: LabelEvent[] = [];
    for (const series of this.#builder.push(trade)) {
      const event = this.#classify(series);
      if (!event) continue;
      events.push(event);
      if (event.label === 'pushed') this.#watched.push(event);
    }
    if (this.#watched.length) events.push(...this.#findReverted(trade));
    return events;
  }

  #classify(series: Series): LabelEvent | undefined {
    const { knownTs, effectBps } = series;
    const ranks = this.#ranker.rank(knownTs, sizeBin(series.usd), effectBin(effectBps));
    if (ranks?.efficiency === undefined || knownTs - this.#startTs! < this.#params.windowMs)
      return undefined;
    const label = labelOf(ranks, effectBps, this.#params);
    return (
      label && { label, knownTs, series, sizeRank: ranks.sizeRank, efficiency: ranks.efficiency }
    );
  }

  #findReverted(trade: Trade): LabelEvent[] {
    const { revertMs, revertShare } = this.#params;
    const reverted: LabelEvent[] = [];
    this.#watched = this.#watched.filter((event) => {
      if (trade.ts > event.knownTs + revertMs) return false;
      const { side, priceBefore, lastPrice } = event.series;
      const left = (trade.price - priceBefore) * side;
      if (left > (lastPrice - priceBefore) * side * (1 - revertShare)) return true;
      reverted.push({ ...event, label: 'reverted', knownTs: trade.ts });
      return false;
    });
    return reverted;
  }
}
