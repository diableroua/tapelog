import { RollingRank } from './rolling-rank.ts';
import { SeriesBuilder, type Series, type Trade } from './series.ts';

export type Label = 'pushed' | 'absorbed' | 'reverted';

/** Size class: index into the ranges split by classBounds. */
export type Ranks = { sizeRank: number; efficiency: number | undefined; sizeClass: number };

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
export const sizeBin = (usd: number) => Math.floor(Math.log(Math.max(usd, 1)) / SIZE_STEP);
export const effectBin = (bps: number) => Math.round(bps / EFFECT_STEP_BPS) + (EFFECT_BINS - 1) / 2;

/** Percentiles of series size and effect among series of the past window. */
export class SeriesRanker {
	#bounds: number[];
	#sizes: RollingRank;
	#effects: RollingRank[];

	constructor({ windowMs, classBounds }: Pick<LabelerParams, 'windowMs' | 'classBounds'> = DEFAULTS) {
		this.#bounds = classBounds;
		this.#sizes = new RollingRank(SIZE_BINS, windowMs);
		this.#effects = Array.from({ length: classBounds.length + 1 }, () => new RollingRank(EFFECT_BINS, windowMs));
	}

	/** Ranks a series against the past and adds it. undefined while the window is empty. */
	rank(knownTs: number, size: number, effect: number): Ranks | undefined {
		const sizeRank = this.#sizes.rank(knownTs, size);
		if (sizeRank === undefined) {
			this.#sizes.add(knownTs, size);
			return;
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

export function labelOf(
	{ sizeRank, efficiency }: Ranks,
	effectBps: number,
	{ labelMinSizeRank, pushedMin, absorbedMax }: LabelerParams = DEFAULTS,
): 'pushed' | 'absorbed' | undefined {
	if (efficiency === undefined || sizeRank < labelMinSizeRank) return;
	if (efficiency >= pushedMin && effectBps > 0) return 'pushed';
	if (efficiency <= absorbedMax) return 'absorbed';
}

export class Labeler {
	#params: LabelerParams;
	#builder: SeriesBuilder;
	#ranker: SeriesRanker;
	#startTs: number | undefined;
	#watched: LabelEvent[] = [];

	constructor(params: LabelerParams = DEFAULTS) {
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
		if (ranks?.efficiency === undefined || knownTs - this.#startTs! < this.#params.windowMs) return;
		const label = labelOf(ranks, effectBps, this.#params);
		return label && { label, knownTs, series, sizeRank: ranks.sizeRank, efficiency: ranks.efficiency };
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
