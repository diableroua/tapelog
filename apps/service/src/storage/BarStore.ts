import { SECOND, type Bar, type Cell } from '@tapelog/core';
import type { Database } from './Database.ts';

const FIELDS = 'ts, open, high, low, close';

/** Seconds compared in a long period: enough for a median, and a week of every second takes too long to read. */
const MAX_DIFFS = 50_000;

export type LevelVolume = { level: number; buyUsd: number; sellUsd: number; trades: number; recentUsd: number };

export type CloseDiff = { refClose: number; diff: number };

/** The second in which older trades meet stored newer ones. hasOpen: the older ones include its first trade. */
export type Join = { ts: number; hasOpen: boolean };

/** Prices by second and volume by minute and level. Parts of one second or minute are added up. */
export class BarStore {
	#db: Database;

	constructor(db: Database) {
		this.#db = db;
	}

	/** Bars normally come in time order. `join` marks the one whose later trades were stored first. */
	add(market: number, bars: Bar[], cells: Cell[], join?: Join) {
		for (const { ts, open, high, low, close } of bars) {
			this.#db.run(
				`INSERT INTO bars VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET
          high = max(high, excluded.high), low = min(low, excluded.low),
          open = iif(?, excluded.open, open), close = iif(?, close, excluded.close)`,
				...[market, ts, open, high, low, close],
				...[Number(ts === join?.ts && join.hasOpen), Number(ts === join?.ts)],
			);
		}
		for (const { minute, level, buyUsd, sellUsd, trades } of cells) {
			this.#db.run(
				`INSERT INTO cells VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET
          buyUsd = buyUsd + excluded.buyUsd, sellUsd = sellUsd + excluded.sellUsd, trades = trades + excluded.trades`,
				...[market, minute, level, buyUsd, sellUsd, trades],
			);
		}
	}

	/** In time order. A week of a busy market is over half a million bars: rows as arrays are read several times faster. */
	range(market: number, fromTs: number, toTs: number): Bar[] {
		const rows = this.#db.arrays<[number, number, number, number, number]>(
			`SELECT ${FIELDS} FROM bars WHERE market = ? AND ts >= ? AND ts < ? ORDER BY ts`,
			...[market, fromTs, toTs],
		);
		return Array.from(rows, ([ts, open, high, low, close]) => ({ ts, open, high, low, close }));
	}

	/** The first bar starting at or after ts. */
	next(market: number, ts: number): Bar | undefined {
		return this.#db.get(`SELECT ${FIELDS} FROM bars WHERE market = ? AND ts >= ? ORDER BY ts LIMIT 1`, market, ts);
	}

	/** The close of the last bar from fromTs to toTs, both included. */
	lastClose(market: number, fromTs: number, toTs: number): number | undefined {
		const bar = this.#db.get<Pick<Bar, 'close'>>(
			'SELECT close FROM bars WHERE market = ? AND ts >= ? AND ts <= ? ORDER BY ts DESC LIMIT 1',
			...[market, fromTs, toTs],
		);
		return bar?.close;
	}

	/**
	 * The market's close minus the reference close in seconds where both have a bar, in time order.
	 * A long period takes every n-th second only.
	 */
	closeDiffs(ref: number, market: number, fromTs: number, toTs: number): CloseDiff[] {
		const everyMs = Math.max(Math.floor((toTs - fromTs) / SECOND / MAX_DIFFS), 1) * SECOND;
		return this.#db.all(
			`SELECT ref.close AS refClose, other.close - ref.close AS diff
       FROM bars ref JOIN bars other ON other.market = ? AND other.ts = ref.ts
       WHERE ref.market = ? AND ref.ts >= ? AND ref.ts < ? AND ref.ts % ? = 0 ORDER BY ref.ts`,
			...[market, ref, fromTs, toTs, everyMs],
		);
	}

	/** Volume by level from the highest, `factor` base levels in each. */
	volumes(market: number, fromTs: number, toTs: number, factor: number): LevelVolume[] {
		return this.#db.all(
			`SELECT CAST(level / ? AS INTEGER) AS level, sum(buyUsd) AS buyUsd, sum(sellUsd) AS sellUsd,
        sum(trades) AS trades, sum(CASE WHEN minute >= ? THEN buyUsd + sellUsd ELSE 0 END) AS recentUsd
       FROM cells WHERE market = ? AND minute >= ? AND minute < ? GROUP BY 1 ORDER BY 1 DESC`,
			...[factor, (fromTs + toTs) / 2, market, fromTs, toTs],
		);
	}
}
