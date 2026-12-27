import type { Side } from '@tapelog/core';
import type { Database } from './Database.ts';

/** What ranking needs to know about a series of any size. sizeClass is null until it is ranked. */
export interface RankEntry {
  knownTs: number;
  side: Side;
  size: number;
  effect: number;
  sizeClass: number | null;
}

/** All series of the last days in rank form: they are what new series are compared with. */
export class RankStore {
  #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  add(market: number, entries: RankEntry[]) {
    for (const { knownTs, side, size, effect, sizeClass } of entries) {
      this.#db.run(
        'INSERT OR IGNORE INTO rankLog VALUES (?, ?, ?, ?, ?, ?)',
        ...[market, knownTs, side, size, effect, sizeClass],
      );
    }
  }

  /** In the order the series became known. Buys come first, as in SeriesBuilder. */
  range(market: number, fromTs: number, toTs = Number.MAX_SAFE_INTEGER): RankEntry[] {
    return this.#db.all(
      `SELECT knownTs, side, size, effect, sizeClass FROM rankLog
       WHERE market = ? AND knownTs >= ? AND knownTs < ? ORDER BY knownTs, side DESC`,
      ...[market, fromTs, toTs],
    );
  }

  /** The first entries from a moment, in the order they became known. */
  next(market: number, fromTs: number, limit: number): RankEntry[] {
    return this.#db.all(
      `SELECT knownTs, side, size, effect, sizeClass FROM rankLog
       WHERE market = ? AND knownTs >= ? ORDER BY knownTs, side DESC LIMIT ?`,
      ...[market, fromTs, limit],
    );
  }

  firstUnrankedTs(market: number): number | null {
    const sql = 'SELECT min(knownTs) AS ts FROM rankLog WHERE market = ? AND sizeClass IS NULL';
    return this.#db.get<{ ts: number | null }>(sql, market)?.ts ?? null;
  }

  /** When the first series became known. */
  firstTs(market: number): number | undefined {
    const sql = 'SELECT min(knownTs) AS ts FROM rankLog WHERE market = ?';
    return this.#db.get<{ ts: number | null }>(sql, market)?.ts ?? undefined;
  }

  /** The last series that is ranked already. */
  lastRankedTs(market: number): number | null {
    const sql = 'SELECT max(knownTs) AS ts FROM rankLog WHERE market = ? AND sizeClass IS NOT NULL';
    return this.#db.get<{ ts: number | null }>(sql, market)?.ts ?? null;
  }

  saveClass(market: number, { knownTs, side, sizeClass }: RankEntry) {
    this.#db.run(
      'UPDATE rankLog SET sizeClass = ? WHERE market = ? AND knownTs = ? AND side = ?',
      ...[sizeClass, market, knownTs, side],
    );
  }

  deleteBefore(market: number, ts: number) {
    this.#db.run('DELETE FROM rankLog WHERE market = ? AND knownTs < ?', market, ts);
  }
}
