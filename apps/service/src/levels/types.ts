import type { Market } from '@tapelog/contracts';

export type LevelQuery = { fromTs: number; toTs: number; step: number; xBps: number; horizonMs: number };

/**
 * The levels of one market of a view, or the details of one level.
 * `reference` is the market a column is aligned to, none for the reference itself.
 * `kept` are the markets whose bars the worker keeps for the next queries.
 */
export type Task = { query: LevelQuery } & (
	| { kind: 'column'; market: Market; reference: number | undefined; kept: number[] }
	| { kind: 'detail'; market: Market; level: number }
);

/** Messages between LevelReader and its workers. */
export type Job = Task & { id: number };
export type Answer = { id: number; result: unknown } | { id: number; error: string };
