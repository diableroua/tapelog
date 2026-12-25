import { DEFAULTS, type Params } from '../params.ts';
import { EFFECT_BINS, SIZE_BINS } from './bins.ts';
import { RollingRank } from './RollingRank.ts';

/** Size class: index into the ranges split by classBounds. */
export interface Ranks {
  sizeRank: number;
  efficiency: number | undefined;
  sizeClass: number;
}

/** Percentiles of series size and effect among series of the past window. */
export class SeriesRanker {
  #bounds: number[];

  #sizes: RollingRank;

  #effects: RollingRank[];

  constructor({ windowMs, classBounds }: Pick<Params, 'windowMs' | 'classBounds'> = DEFAULTS) {
    this.#bounds = classBounds;
    this.#sizes = new RollingRank(SIZE_BINS, windowMs);
    this.#effects = Array.from(
      { length: classBounds.length + 1 },
      () => new RollingRank(EFFECT_BINS, windowMs),
    );
  }

  /** Ranks a series against the past and adds it. undefined while the window is empty. */
  rank(knownTs: number, size: number, effect: number): Ranks | undefined {
    const sizeRank = this.#sizes.rank(knownTs, size);
    if (sizeRank === undefined) {
      this.#sizes.add(knownTs, size);
      return undefined;
    }
    const sizeClass = this.#bounds.filter((bound) => sizeRank >= bound).length;
    const efficiency = this.#effects[sizeClass]!.rank(knownTs, effect);
    this.add(knownTs, size, effect, sizeClass);
    return { sizeRank, efficiency, sizeClass };
  }

  /** Adds a series whose class is already known. */
  add(knownTs: number, size: number, effect: number, sizeClass: number) {
    this.#sizes.add(knownTs, size);
    this.#effects[sizeClass]!.add(knownTs, effect);
  }
}
