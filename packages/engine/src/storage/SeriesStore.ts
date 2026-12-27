import type { SeriesRow } from '@tapelog/contracts';
import type { Database } from './Database.ts';

const FIELDS = `market, knownTs, side, startTs, priceBefore, lastPrice, usd, trades, effectBps,
  sizeRank, efficiency, label, ret10, ret60, ret300, revertedTs`;
const BY_KEY = 'WHERE market = ? AND knownTs = ? AND side = ?';
/** Same rule as levelOf in core. */
const LEVEL = 'CAST(lastPrice / ? + 1e-9 AS INTEGER)';
const MAX_AT_LEVEL = 100;

type Key = Pick<SeriesRow, 'market' | 'knownTs' | 'side'>;
export type RankFields = Pick<SeriesRow, 'sizeRank' | 'efficiency' | 'label'>;
/** settled: nothing about the series can change any more. */
export type SettledRow = SeriesRow & { settled: boolean };
export type LargestSeries = Pick<SeriesRow, 'usd' | 'side' | 'label'> & { level: number };

export class SeriesStore {
  #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  add(rows: SeriesRow[]) {
    for (const row of rows) {
      this.#db.run(
        `INSERT OR IGNORE INTO series (${FIELDS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ...[
          row.market,
          row.knownTs,
          row.side,
          row.startTs,
          row.priceBefore,
          row.lastPrice,
          row.usd,
          row.trades,
        ],
        ...[row.effectBps, row.sizeRank, row.efficiency, row.label],
        ...[row.ret10, row.ret60, row.ret300, row.revertedTs],
      );
    }
  }

  /** Newest first. */
  newest(market: number, fromTs: number, toTs: number, minUsd: number, limit: number): SeriesRow[] {
    return this.#db.all(
      `SELECT ${FIELDS} FROM series WHERE market = ? AND knownTs >= ? AND knownTs < ? AND usd >= ?
       ORDER BY knownTs DESC LIMIT ?`,
      ...[market, fromTs, toTs, minUsd, limit],
    );
  }

  /** Oldest first. */
  between(market: number, fromTs: number, toTs: number): SeriesRow[] {
    return this.#db.all(
      `SELECT ${FIELDS} FROM series WHERE market = ? AND knownTs >= ? AND knownTs < ? ORDER BY knownTs`,
      ...[market, fromTs, toTs],
    );
  }

  since(market: number, fromTs: number): SeriesRow[] {
    return this.between(market, fromTs, Number.MAX_SAFE_INTEGER);
  }

  /** The largest series of every level. SQLite takes the other columns from the row with max(usd). */
  largestByLevel(market: number, fromTs: number, toTs: number, step: number): LargestSeries[] {
    return this.#db.all(
      `SELECT ${LEVEL} AS level, max(usd) AS usd, side, label
       FROM series WHERE market = ? AND knownTs >= ? AND knownTs < ? GROUP BY 1`,
      ...[step, market, fromTs, toTs],
    );
  }

  /** The largest series that ended at a level. */
  largestAt(
    market: number,
    fromTs: number,
    toTs: number,
    step: number,
    level: number,
  ): SeriesRow[] {
    return this.#db.all(
      `SELECT ${FIELDS} FROM series WHERE market = ? AND knownTs >= ? AND knownTs < ?
       AND ${LEVEL} = ? ORDER BY usd DESC LIMIT ${MAX_AT_LEVEL}`,
      ...[market, fromTs, toTs, step, level],
    );
  }

  /** When the first series became known. */
  firstTs(market: number): number | undefined {
    const sql = 'SELECT min(knownTs) AS ts FROM series WHERE market = ?';
    return this.#db.get<{ ts: number | null }>(sql, market)?.ts ?? undefined;
  }

  firstUnsettledTs(market: number): number | null {
    const sql = 'SELECT min(knownTs) AS ts FROM series WHERE market = ? AND settled = 0';
    return this.#db.get<{ ts: number | null }>(sql, market)?.ts ?? null;
  }

  unsettled(market: number, fromTs: number, toTs: number): SeriesRow[] {
    return this.#db.all(
      `SELECT ${FIELDS} FROM series WHERE market = ? AND settled = 0 AND knownTs >= ? AND knownTs < ? ORDER BY knownTs`,
      ...[market, fromTs, toTs],
    );
  }

  saveAftermath(rows: SettledRow[]) {
    this.#db.transaction(() => {
      for (const row of rows) {
        this.#db.run(
          `UPDATE series SET ret10 = ?, ret60 = ?, ret300 = ?, revertedTs = ?, settled = ? ${BY_KEY}`,
          ...[row.ret10, row.ret60, row.ret300, row.revertedTs, Number(row.settled)],
          ...[row.market, row.knownTs, row.side],
        );
      }
    });
  }

  /** Makes series count as not final, so that they are settled again. */
  unsettle(market: number, fromTs: number, toTs: number) {
    this.#db.run(
      'UPDATE series SET settled = 0 WHERE market = ? AND knownTs >= ? AND knownTs <= ?',
      ...[market, fromTs, toTs],
    );
  }

  /** A label decides whether a reversal is recorded, so the series is settled again. */
  saveRanks({ market, knownTs, side }: Key, { sizeRank, efficiency, label }: RankFields) {
    this.#db.run(
      `UPDATE series SET sizeRank = ?, efficiency = ?, label = ?, settled = 0 ${BY_KEY}`,
      ...[sizeRank, efficiency, label, market, knownTs, side],
    );
  }

  /** Deletes series known from fromTs, included, to toTs, not included. */
  deleteRange(market: number, fromTs: number, toTs: number) {
    this.#db.run(
      'DELETE FROM series WHERE market = ? AND knownTs >= ? AND knownTs < ?',
      ...[market, fromTs, toTs],
    );
  }

  delete({ market, knownTs, side }: Key) {
    this.#db.run(`DELETE FROM series ${BY_KEY}`, market, knownTs, side);
  }
}
