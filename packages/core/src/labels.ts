import { RollingRank } from './rolling-rank.ts';
import { SeriesBuilder, type Series, type Trade } from './series.ts';

export type Label = 'pushed' | 'absorbed' | 'reverted';

export type LabelEvent = {
  label: Label;
  knownTs: number;
  series: Series;
  sizeRank: number;
  efficiency: number;
};

/** Described in docs/spec.md. */
export const DEFAULTS = {
  gapMs: 50,
  windowMs: 24 * 3600_000,
  classBounds: [90, 99],
  labelMinSizeRank: 99,
  pushedMin: 80,
  absorbedMax: 20,
  revertShare: 0.5,
  revertMs: 60_000,
};

export type LabelerParams = typeof DEFAULTS;

const SIZE_STEP = 0.01;
const SIZE_BINS = 2400;
const EFFECT_STEP_BPS = 0.01;
const EFFECT_BINS = 20_001;
const sizeBin = (usd: number) => Math.floor(Math.log(Math.max(usd, 1)) / SIZE_STEP);
const effectBin = (bps: number) => Math.round(bps / EFFECT_STEP_BPS) + (EFFECT_BINS - 1) / 2;

export class Labeler {
  #params: LabelerParams;
  #builder: SeriesBuilder;
  #sizes: RollingRank;
  #effects: RollingRank[];
  #startTs: number | undefined;
  #watched: LabelEvent[] = [];

  constructor(params: LabelerParams = DEFAULTS) {
    this.#params = params;
    this.#builder = new SeriesBuilder(params.gapMs);
    this.#sizes = new RollingRank(SIZE_BINS, params.windowMs);
    this.#effects = Array.from(
      { length: params.classBounds.length + 1 },
      () => new RollingRank(EFFECT_BINS, params.windowMs),
    );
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
    const { windowMs, classBounds, labelMinSizeRank, pushedMin, absorbedMax } = this.#params;
    const { knownTs, effectBps } = series;
    const size = sizeBin(series.usd);
    const effect = effectBin(effectBps);
    const sizeRank = this.#sizes.rank(knownTs, size);
    this.#sizes.add(knownTs, size);
    if (sizeRank === undefined) return;

    const effects = this.#effects[classBounds.filter((bound) => sizeRank >= bound).length]!;
    const efficiency = effects.rank(knownTs, effect);
    effects.add(knownTs, effect);
    if (efficiency === undefined) return;
    if (knownTs - this.#startTs! < windowMs || sizeRank < labelMinSizeRank) return;

    const event = { knownTs, series, sizeRank, efficiency };
    if (efficiency >= pushedMin && effectBps > 0) return { label: 'pushed', ...event };
    if (efficiency <= absorbedMax) return { label: 'absorbed', ...event };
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
