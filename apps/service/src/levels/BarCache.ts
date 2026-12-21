import { DAY, SECOND, type Bar } from '@tapelog/core';
import type { Segment, Storage } from '../storage/index.ts';

type Reader = Pick<Storage, 'bars' | 'segments'>;

/** Bars of a market from fromTs to the latest stored second, read when the market had these segments. */
type Entry = { fromTs: number; segments: Segment[]; bars: Bar[] };

/** Later than any stored second. */
const END = Number.MAX_SAFE_INTEGER;

/** The longest period kept: a week, the longest one offered, is about 100 MB of bars for a busy market. */
const MAX_KEPT_MS = 8 * DAY;

/**
 * Keeps the bars of each market between queries, so a polled period reads only its newest seconds.
 * Only periods up to a week or so that reach the latest data are kept, as those are polled; others are read directly.
 *
 * Stored bars change in two ways. Live trades extend the last segment and update its last second.
 * Anything else, such as a filled hole, adds or joins segments in the same transaction as its bars:
 * then the segment list differs and the market is read again.
 */
export class BarCache {
	#storage: Reader;
	#entries = new Map<number, Entry>();

	constructor(storage: Reader) {
		this.#storage = storage;
	}

	/** Bars of the period, split where data is missing. */
	parts(market: number, fromTs: number, toTs: number): Bar[][] {
		const segments = this.#storage.segments.list(market);
		const dataEndTs = segments.at(-1)?.toTs ?? END;
		const isKept = toTs > dataEndTs && dataEndTs - fromTs <= MAX_KEPT_MS;
		const bars = isKept ? this.#latest(market, segments, fromTs) : this.#storage.bars.range(market, fromTs, toTs);
		return spans(segments, fromTs, toTs).map(([start, end]) =>
			bars.slice(indexOf(bars, start), indexOf(bars, end)),
		);
	}

	/** Forgets the other markets. */
	keepOnly(markets: number[]) {
		for (const market of this.#entries.keys()) if (!markets.includes(market)) this.#entries.delete(market);
	}

	#latest(market: number, segments: Segment[], fromTs: number): Bar[] {
		const entry = this.#entries.get(market);
		if (!entry || fromTs < entry.fromTs || !isExtension(entry.segments, segments)) {
			const read = { fromTs, segments, bars: this.#storage.bars.range(market, fromTs, END) };
			this.#entries.set(market, read);
			return read.bars;
		}
		const { bars } = entry;
		bars.splice(0, indexOf(bars, fromTs));
		// The last stored second may have got more trades since: read it again with the new ones.
		const lastTs = bars.at(-1)?.ts ?? fromTs;
		bars.splice(indexOf(bars, lastTs));
		for (const bar of this.#storage.bars.range(market, lastTs, END)) bars.push(bar);
		Object.assign(entry, { fromTs, segments });
		return bars;
	}
}

/**
 * Only the end of the last segment moved. An earlier segment must keep its lastId too: a hole commit can add
 * trades to its last millisecond, changing its last bar but not its toTs.
 */
function isExtension(old: Segment[], segments: Segment[]): boolean {
	if (old.length !== segments.length) return false;
	return segments.every((segment, i) => {
		const before = old[i]!;
		const isSame = segment.id === before.id && segment.fromTs === before.fromTs;
		const isUnchanged = segment.toTs === before.toTs && segment.lastId === before.lastId;
		return isSame && (isUnchanged || i === segments.length - 1);
	});
}

/** [start, end) of each segment inside the period: a segment covers from the second of its start to its end. */
function spans(segments: Segment[], fromTs: number, toTs: number): [number, number][] {
	let nextTs = fromTs;
	return segments.map((segment) => {
		const start = Math.max(nextTs, segment.fromTs - (segment.fromTs % SECOND));
		const end = Math.min(toTs, segment.toTs + 1);
		nextTs = Math.max(nextTs, end);
		return [start, end];
	});
}

/** Index of the first bar at or after ts. */
function indexOf(bars: Bar[], ts: number): number {
	let low = 0;
	let high = bars.length;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (bars[middle]!.ts < ts) low = middle + 1;
		else high = middle;
	}
	return low;
}
