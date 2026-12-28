import type { ChosenCoin } from '../coins/index.ts';
import type { Database } from './Database.ts';

/** The coins recorded by their turnover, with the time each has counted below the lower limit. */
export class CoinStore {
  #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** By name. */
  list(): ChosenCoin[] {
    return this.#db.all<ChosenCoin>('SELECT base, belowMs, checkedTs FROM coins ORDER BY base');
  }

  /** Stores these coins and drops all others. */
  replace(coins: ChosenCoin[]) {
    this.#db.transaction(() => {
      this.#db.run('DELETE FROM coins');
      for (const { base, belowMs, checkedTs } of coins) {
        this.#db.run(
          'INSERT INTO coins (base, belowMs, checkedTs) VALUES (?, ?, ?)',
          ...[base, belowMs, checkedTs],
        );
      }
    });
  }
}
