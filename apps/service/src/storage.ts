import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import type { Bar, Cell } from '@tapelog/core';
import type { Mark, SeriesRow } from './api.ts';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS segments (
  market INTEGER, fromId INTEGER, toId INTEGER, fromTs INTEGER, toTs INTEGER, PRIMARY KEY (market, fromId)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS bars (
  market INTEGER, ts INTEGER, open REAL, high REAL, low REAL, close REAL, PRIMARY KEY (market, ts)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cells (
  market INTEGER, minute INTEGER, level INTEGER, buyUsd REAL, sellUsd REAL, trades INTEGER,
  PRIMARY KEY (market, minute, level)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS series (
  market INTEGER, knownTs INTEGER, side INTEGER, startTs INTEGER, priceBefore REAL, lastPrice REAL, usd REAL,
  trades INTEGER, effectBps REAL, sizeRank REAL, efficiency REAL, label TEXT,
  ret10 REAL, ret60 REAL, ret300 REAL, revertedTs INTEGER, settled INTEGER DEFAULT 0,
  PRIMARY KEY (market, knownTs, side)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS unsettled ON series (market, knownTs) WHERE settled = 0;
CREATE TABLE IF NOT EXISTS rankLog (
  market INTEGER, knownTs INTEGER, side INTEGER, size INTEGER, effect INTEGER, sizeClass INTEGER,
  PRIMARY KEY (market, knownTs, side)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS marks (
  id INTEGER PRIMARY KEY, market INTEGER, ts INTEGER, price REAL, direction INTEGER
);`;

const SERIES_FIELDS =
	'market, knownTs, side, startTs, priceBefore, lastPrice, usd, trades, effectBps, sizeRank, efficiency, label, ret10, ret60, ret300, revertedTs';

/** A run of trades with consecutive ids that is fully processed. */
export type Segment = { fromId: number; toId: number; fromTs: number; toTs: number };
/** A processed series in rank form. sizeClass is null while it is not ranked. */
export type RankEntry = { knownTs: number; side: 1 | -1; size: number; effect: number; sizeClass: number | null };
export type Batch = { segment: Segment; bars: Bar[]; cells: Cell[]; series: SeriesRow[]; ranks: RankEntry[] };

/** The only place that knows about SQLite. */
export class Storage {
	#db: DatabaseSync;
	#statements = new Map<string, StatementSync>();

	constructor(path: string) {
		this.#db = new DatabaseSync(path);
		this.#db.exec(SCHEMA);
	}

	close() {
		this.#db.close();
	}

	#prepare(sql: string): StatementSync {
		let statement = this.#statements.get(sql);
		if (!statement) this.#statements.set(sql, (statement = this.#db.prepare(sql)));
		return statement;
	}

	#all<T>(sql: string, ...params: SQLInputValue[]): T[] {
		return this.#prepare(sql).all(...params) as T[];
	}

	#get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
		return this.#prepare(sql).get(...params) as T | undefined;
	}

	transaction(run: () => void) {
		this.#db.exec('BEGIN');
		try {
			run();
			this.#db.exec('COMMIT');
		} catch (error) {
			this.#db.exec('ROLLBACK');
			throw error;
		}
	}

	/** Saves processed trades together with the fact that they are processed. */
	write(market: number, { segment, bars, cells, series, ranks }: Batch) {
		this.transaction(() => {
			const bar = this.#prepare(`INSERT INTO bars VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET
        high = max(high, excluded.high), low = min(low, excluded.low), close = excluded.close`);
			for (const b of bars) bar.run(market, b.ts, b.open, b.high, b.low, b.close);
			const cell = this.#prepare(`INSERT INTO cells VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET
        buyUsd = buyUsd + excluded.buyUsd, sellUsd = sellUsd + excluded.sellUsd, trades = trades + excluded.trades`);
			for (const c of cells) cell.run(market, c.minute, c.level, c.buyUsd, c.sellUsd, c.trades);
			const row = this.#prepare(
				`INSERT OR IGNORE INTO series (${SERIES_FIELDS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL)`,
			);
			for (const s of series) {
				row.run(
					market,
					s.knownTs,
					s.side,
					s.startTs,
					s.priceBefore,
					s.lastPrice,
					s.usd,
					s.trades,
					s.effectBps,
					s.sizeRank,
					s.efficiency,
					s.label,
				);
			}
			const rank = this.#prepare('INSERT OR IGNORE INTO rankLog VALUES (?, ?, ?, ?, ?, ?)');
			for (const r of ranks) rank.run(market, r.knownTs, r.side, r.size, r.effect, r.sizeClass);
			this.#extend(market, segment);
		});
	}

	#extend(market: number, { fromId, toId, fromTs, toTs }: Segment) {
		const left = this.#get<Segment>('SELECT * FROM segments WHERE market = ? AND toId = ?', market, fromId - 1);
		const right = this.#get<Segment>('SELECT * FROM segments WHERE market = ? AND fromId = ?', market, toId + 1);
		const drop = this.#prepare('DELETE FROM segments WHERE market = ? AND fromId = ?');
		for (const old of [left, right]) if (old) drop.run(market, old.fromId);
		this.#prepare('INSERT INTO segments VALUES (?, ?, ?, ?, ?)').run(
			market,
			left?.fromId ?? fromId,
			right?.toId ?? toId,
			left?.fromTs ?? fromTs,
			right?.toTs ?? toTs,
		);
	}

	segments(market: number): Segment[] {
		return this.#all('SELECT fromId, toId, fromTs, toTs FROM segments WHERE market = ? ORDER BY fromId', market);
	}

	bars(market: number, fromTs: number, toTs: number): Bar[] {
		return this.#all(
			'SELECT ts, open, high, low, close FROM bars WHERE market = ? AND ts >= ? AND ts < ? ORDER BY ts',
			market,
			fromTs,
			toTs,
		);
	}

	/** The first bar starting at or after ts. */
	nextBar(market: number, ts: number): Bar | undefined {
		return this.#get(
			'SELECT ts, open, high, low, close FROM bars WHERE market = ? AND ts >= ? ORDER BY ts LIMIT 1',
			market,
			ts,
		);
	}

	/** Volume by level, `factor` base levels in each. */
	volumes(market: number, fromTs: number, toTs: number, factor: number) {
		return this.#all<{ level: number; buyUsd: number; sellUsd: number; trades: number; recentUsd: number }>(
			`SELECT CAST(level / ? AS INTEGER) AS level, sum(buyUsd) AS buyUsd, sum(sellUsd) AS sellUsd, sum(trades) AS trades,
        sum(CASE WHEN minute >= ? THEN buyUsd + sellUsd ELSE 0 END) AS recentUsd
       FROM cells WHERE market = ? AND minute >= ? AND minute < ? GROUP BY 1 ORDER BY 1 DESC`,
			factor,
			(fromTs + toTs) / 2,
			market,
			fromTs,
			toTs,
		);
	}

	/** Newest first. */
	series(market: number, fromTs: number, toTs: number, minUsd: number, limit: number): SeriesRow[] {
		return this.#all(
			`SELECT ${SERIES_FIELDS} FROM series WHERE market = ? AND knownTs >= ? AND knownTs < ? AND usd >= ?
       ORDER BY knownTs DESC LIMIT ?`,
			market,
			fromTs,
			toTs,
			minUsd,
			limit,
		);
	}

	/** The largest series of every level. SQLite takes the other columns from the row with max(usd). */
	largest(market: number, fromTs: number, toTs: number, step: number) {
		return this.#all<Pick<SeriesRow, 'usd' | 'side' | 'label'> & { level: number }>(
			`SELECT CAST(lastPrice / ? + 1e-9 AS INTEGER) AS level, max(usd) AS usd, side, label
       FROM series WHERE market = ? AND knownTs >= ? AND knownTs < ? GROUP BY 1`,
			step,
			market,
			fromTs,
			toTs,
		);
	}

	/** The largest series that ended inside a price range. */
	largestAt(market: number, fromTs: number, toTs: number, low: number, high: number): SeriesRow[] {
		return this.#all(
			`SELECT ${SERIES_FIELDS} FROM series WHERE market = ? AND knownTs >= ? AND knownTs < ?
       AND lastPrice >= ? AND lastPrice <= ? ORDER BY usd DESC LIMIT 100`,
			market,
			fromTs,
			toTs,
			low,
			high,
		);
	}

	unsettled(market: number, fromTs: number, toTs: number): SeriesRow[] {
		return this.#all(
			`SELECT ${SERIES_FIELDS} FROM series WHERE market = ? AND settled = 0 AND knownTs >= ? AND knownTs < ? ORDER BY knownTs`,
			market,
			fromTs,
			toTs,
		);
	}

	/** Series from fromTs on, oldest first. */
	seriesSince(market: number, fromTs: number): SeriesRow[] {
		return this.#all(
			`SELECT ${SERIES_FIELDS} FROM series WHERE market = ? AND knownTs >= ? ORDER BY knownTs`,
			market,
			fromTs,
		);
	}

	settle(rows: (SeriesRow & { settled: boolean })[]) {
		const update = this.#prepare(
			'UPDATE series SET ret10 = ?, ret60 = ?, ret300 = ?, revertedTs = ?, settled = ? WHERE market = ? AND knownTs = ? AND side = ?',
		);
		this.transaction(() => {
			for (const r of rows)
				update.run(r.ret10, r.ret60, r.ret300, r.revertedTs, Number(r.settled), r.market, r.knownTs, r.side);
		});
	}

	ranks(market: number, fromTs: number, toTs = Number.MAX_SAFE_INTEGER): RankEntry[] {
		return this.#all(
			'SELECT knownTs, side, size, effect, sizeClass FROM rankLog WHERE market = ? AND knownTs >= ? AND knownTs < ? ORDER BY knownTs, side DESC',
			market,
			fromTs,
			toTs,
		);
	}

	firstUnranked(market: number): number | null {
		return this.#get<{ ts: number | null }>(
			'SELECT min(knownTs) AS ts FROM rankLog WHERE market = ? AND sizeClass IS NULL',
			market,
		)!.ts;
	}

	/** Saves ranks of a series stored without them. `row` is null when the series is too small to keep. */
	setRanks(market: number, entry: RankEntry, row: Pick<SeriesRow, 'sizeRank' | 'efficiency' | 'label'> | null) {
		const key = [market, entry.knownTs, entry.side];
		this.#prepare('UPDATE rankLog SET sizeClass = ? WHERE market = ? AND knownTs = ? AND side = ?').run(
			entry.sizeClass,
			...key,
		);
		if (row) {
			this.#prepare(
				'UPDATE series SET sizeRank = ?, efficiency = ?, label = ?, settled = 0 WHERE market = ? AND knownTs = ? AND side = ?',
			).run(row.sizeRank, row.efficiency, row.label, ...key);
		} else this.#prepare('DELETE FROM series WHERE market = ? AND knownTs = ? AND side = ?').run(...key);
	}

	pruneRanks(market: number, beforeTs: number) {
		this.#prepare('DELETE FROM rankLog WHERE market = ? AND knownTs < ?').run(market, beforeTs);
	}

	marks(market: number): Omit<Mark, 'moves'>[] {
		return this.#all(
			'SELECT id, market, ts, price, direction FROM marks WHERE market = ? ORDER BY ts DESC',
			market,
		);
	}

	addMark({ market, ts, price, direction }: Omit<Mark, 'id' | 'moves'>) {
		this.#prepare('INSERT INTO marks (market, ts, price, direction) VALUES (?, ?, ?, ?)').run(
			market,
			ts,
			price,
			direction,
		);
	}

	deleteMark(id: number) {
		this.#prepare('DELETE FROM marks WHERE id = ?').run(id);
	}
}
