import type { Mark } from '@tapelog/contracts';
import type { Database } from './Database.ts';

export type StoredMark = Omit<Mark, 'moves'>;

export class MarkStore {
  #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Newest first. */
  list(market: number): StoredMark[] {
    const sql =
      'SELECT id, market, ts, price, direction FROM marks WHERE market = ? ORDER BY id DESC';
    return this.#db.all(sql, market);
  }

  add({ market, ts, price, direction }: Omit<StoredMark, 'id'>) {
    this.#db.run(
      'INSERT INTO marks (market, ts, price, direction) VALUES (?, ?, ?, ?)',
      market,
      ts,
      price,
      direction,
    );
  }

  delete(id: number) {
    this.#db.run('DELETE FROM marks WHERE id = ?', id);
  }
}
