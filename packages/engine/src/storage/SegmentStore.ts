import type { Trade } from '@tapelog/core';
import type { Database } from './Database.ts';

type TradePoint = Pick<Trade, 'id' | 'ts'>;

/** A stretch of time with every trade processed. */
export interface Segment {
  id: number;
  firstId: Trade['id'];
  lastId: Trade['id'];
  fromTs: number;
  toTs: number;
}

export class SegmentStore {
  #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** In time order. */
  list(market: number): Segment[] {
    return this.#db.all(
      'SELECT id, firstId, lastId, fromTs, toTs FROM segments WHERE market = ? ORDER BY fromTs, id',
      market,
    );
  }

  add(market: number, { firstId, lastId, fromTs, toTs }: Omit<Segment, 'id'>): number {
    const { lastInsertRowid } = this.#db.run(
      'INSERT INTO segments (market, firstId, lastId, fromTs, toTs) VALUES (?, ?, ?, ?, ?)',
      ...[market, firstId, lastId, fromTs, toTs],
    );
    return Number(lastInsertRowid);
  }

  extend(id: number, lastId: Trade['id'], toTs: number) {
    this.#db.run('UPDATE segments SET lastId = ?, toTs = ? WHERE id = ?', lastId, toTs, id);
  }

  /**
   * Cuts a segment between two of its trades, when trades between them turn out to be missing. The earlier part
   * keeps the id, so that a hole before it that is being filled joins it. Returns the id of the later part.
   */
  split(
    market: number,
    { id, lastId, toTs }: Segment,
    after: TradePoint,
    before: TradePoint,
  ): number {
    let laterId = id;
    this.#db.transaction(() => {
      laterId = this.add(market, { firstId: before.id, lastId, fromTs: before.ts, toTs });
      this.extend(id, after.id, after.ts);
    });
    return laterId;
  }

  /** Moves the start: nothing is missing since fromTs, which may be earlier or later than the first trade. */
  startFrom(id: number, fromTs: number) {
    this.#db.run('UPDATE segments SET fromTs = ? WHERE id = ?', fromTs, id);
  }

  /**
   * Ends the claim that the time before ts is stored. The last segment is only shortened, down to its last trade at
   * most: live trades may be extending it. Returns whether something changed.
   */
  cutBefore(market: number, ts: number): boolean {
    let isChanged = false;
    this.#db.transaction(() => {
      const segments = this.list(market);
      for (const [i, { id, fromTs, toTs }] of segments.entries()) {
        const startTs = Math.min(ts, toTs);
        if (toTs < ts && i < segments.length - 1)
          this.#db.run('DELETE FROM segments WHERE id = ?', id);
        else if (fromTs < startTs) this.startFrom(id, startTs);
        else continue;
        isChanged = true;
      }
    });
    return isChanged;
  }

  /**
   * Joins two segments with nothing missing between them. The right one stays: live trades may be extending it.
   * It is left as it is when a cleaning deleted the left one meanwhile.
   */
  join(leftId: number, rightId: number) {
    this.#db.transaction(() => {
      this.#db.run(
        `UPDATE segments SET firstId = earlier.firstId, fromTs = earlier.fromTs FROM segments AS earlier
          WHERE earlier.id = ? AND segments.id = ?`,
        ...[leftId, rightId],
      );
      this.#db.run('DELETE FROM segments WHERE id = ?', leftId);
    });
  }
}
