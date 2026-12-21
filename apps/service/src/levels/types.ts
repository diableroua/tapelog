import type { Market } from '@tapelog/contracts';

export type LevelQuery = { fromTs: number; toTs: number; step: number; xBps: number; horizonMs: number };

/** The levels of several markets, or the details of one level. */
export type Task = { query: LevelQuery } & (
	{ kind: 'view'; markets: Market[] } | { kind: 'detail'; market: Market; level: number }
);

/** Messages between LevelReader and its worker. */
export type Job = Task & { id: number };
export type Answer = { id: number; result: unknown } | { id: number; error: string };
