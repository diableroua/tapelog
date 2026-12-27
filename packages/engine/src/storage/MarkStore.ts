import type { Mark } from '@tapelog/contracts';
import type { Database } from './Database.ts';

/** `moves` is null until the results are kept. */
export type StoredMark = Omit<Mark, 'moves'> & { moves: Mark['moves'] | null };

type Row = Omit<Mark, 'moves'> & { moves: string | null };

const FIELDS = 'id, market, ts, price, direction, moves';

const toMark = ({ moves, ...row }: Row): StoredMark => ({
  ...row,
  moves: moves === null ? null : (JSON.parse(moves) as Mark['moves']),
});

export class MarkStore {
  #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Tickers that have marks, also those no longer recorded. */
  markets(): number[] {
    return this.#db
      .all<{ market: number }>('SELECT DISTINCT market FROM marks')
      .map(({ market }) => market);
  }

  /** Newest first. */
  list(market: number): StoredMark[] {
    const sql = `SELECT ${FIELDS} FROM marks WHERE market = ? ORDER BY id DESC`;
    return this.#db.all<Row>(sql, market).map(toMark);
  }

  /** Marks made up to toTs, included, whose results are not kept yet. */
  unkept(market: number, toTs: number): StoredMark[] {
    const sql = `SELECT ${FIELDS} FROM marks WHERE market = ? AND ts <= ? AND moves IS NULL`;
    return this.#db.all<Row>(sql, market, toTs).map(toMark);
  }

  add({ market, ts, price, direction }: Omit<StoredMark, 'id' | 'moves'>) {
    this.#db.run(
      'INSERT INTO marks (market, ts, price, direction) VALUES (?, ?, ?, ?)',
      market,
      ts,
      price,
      direction,
    );
  }

  /** Stores the results of a mark, unknown ones as null. */
  keep(id: number, moves: Mark['moves']) {
    this.#db.run('UPDATE marks SET moves = ? WHERE id = ?', JSON.stringify(moves), id);
  }

  delete(id: number) {
    this.#db.run('DELETE FROM marks WHERE id = ?', id);
  }
}
