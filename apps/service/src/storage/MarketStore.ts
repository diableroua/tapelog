import type { Market } from '@tapelog/contracts';
import { stepsFrom } from '@tapelog/core';
import type { Database } from './Database.ts';

export type NewMarket = Omit<Market, 'id' | 'steps'>;

const FIELDS = 'id, exchange, type, symbol, contractUsd, tickSize, baseStep';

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

	/** A ticker added again keeps its id and base step: stored levels are counted in it. Returns the id. */
	add({ exchange, type, symbol, contractUsd, tickSize, baseStep }: NewMarket): number {
		return this.#db.get<{ id: number }>(
			`INSERT INTO markets (exchange, type, symbol, contractUsd, tickSize, baseStep) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT DO UPDATE SET recorded = 1, contractUsd = excluded.contractUsd, tickSize = excluded.tickSize
        RETURNING id`,
			...[exchange, type, symbol, contractUsd, tickSize, baseStep],
		)!.id;
	}

	/** Its data stays. */
	stop(id: number) {
		this.#db.run('UPDATE markets SET recorded = 0 WHERE id = ?', id);
	}
}
