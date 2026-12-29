import type { Market } from '@tapelog/contracts';
import { stepsFrom } from '@tapelog/core';
import type { Database } from './Database.ts';

export type NewMarket = Omit<Market, 'id' | 'steps'>;

const FIELDS = 'id, exchange, symbol, scale, base, contractSize, tickSize, baseStep';

/** For the log: several markets can have the same symbol, or be one ticker in two units. */
export const marketName = ({
  exchange,
  symbol,
  scale,
}: Pick<Market, 'exchange' | 'symbol' | 'scale'>) =>
  `${exchange} ${symbol}${scale === 1 ? '' : ` ×${scale}`}`;

/**
 * The column `type` stays for the tickers stored before only USD-M was left, which share their symbols with it. A new
 * ticker is stored with this.
 */
const TYPE = 'usdm';

/** Tickers recorded now or before. Data of a ticker keeps its id forever. */
export class MarketStore {
  #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Recorded now, in the order they were first added. */
  list(): Market[] {
    const rows = this.#db.all<Omit<Market, 'steps'>>(
      `SELECT ${FIELDS} FROM markets WHERE recorded = 1 ORDER BY id`,
    );
    return rows.map((row) => ({ ...row, steps: stepsFrom(row.baseStep) }));
  }

  /** Every ticker with data, recorded or not. */
  ids(): number[] {
    return this.#db.all<{ id: number }>('SELECT id FROM markets ORDER BY id').map(({ id }) => id);
  }

  /** See marketName. Recorded or not. An old ticker of another type than USD-M is named with it. */
  nameOf(id: number): string | undefined {
    const market = this.#db.get<Omit<Market, 'steps'> & { type: string }>(
      `SELECT ${FIELDS}, type FROM markets WHERE id = ?`,
      id,
    );
    if (!market) return undefined;
    const { exchange, type } = market;
    return marketName(type === TYPE ? market : { ...market, exchange: `${exchange} ${type}` });
  }

  /**
   * A ticker added again in the same unit keeps its id and base step: stored levels are counted in it. In another
   * unit it is a market of its own. Returns the id.
   */
  add({ exchange, symbol, scale, base, contractSize, tickSize, baseStep }: NewMarket): number {
    return this.#db.get<{ id: number }>(
      `INSERT INTO markets (exchange, type, symbol, scale, base, contractSize, tickSize, baseStep)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (exchange, type, symbol, scale) DO UPDATE SET recorded = 1, base = excluded.base,
          contractSize = excluded.contractSize, tickSize = excluded.tickSize
        RETURNING id`,
      ...[exchange, TYPE, symbol, scale, base, contractSize, tickSize, baseStep],
    )!.id;
  }

  /** Its data stays until it is too old to be kept, see Cleaner. */
  stop(id: number) {
    this.#db.run('UPDATE markets SET recorded = 0 WHERE id = ?', id);
  }
}
