import type { Market } from '@tapelog/contracts';

export type LevelQuery = { fromTs: number; toTs: number; step: number; xBps: number; horizonMs: number };

/** Messages between LevelReader and its worker. `level` asks for the details of one level. */
export type Job = { id: number; market: Market; query: LevelQuery; level?: number | undefined };
export type Answer = { id: number; result: unknown } | { id: number; error: string };
