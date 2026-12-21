import type { Side, Trade } from '@tapelog/core';

type RawSide = 'Buy' | 'Sell';

/** A trade in the stream. S is the taker side, v the size in coins, T the time in ms, BT a block trade. */
export type RawStreamTrade = { T: number; S: RawSide; v: string; p: string; i: string; BT: boolean };

/** A trade of REST recent-trade, the same trade as in the stream under other names. */
export type RawRestTrade = {
	execId: string;
	time: string;
	side: RawSide;
	size: string;
	price: string;
	isBlockTrade: boolean;
};

export type BlockTrades = 'ordinary' | 'dropped';

/**
 * PENDING DECISION, settled by the overnight comparison with the archive of 2026-12-21 (after 01:30 UTC on
 * 2026-12-22): what a block trade (stream BT, REST isBlockTrade) is.
 * - 'ordinary' (chosen until then): kept as an ordinary trade, never offBook. The archive has no BT column, so history
 *   cannot tell block trades apart, and history and live data must give the same result.
 * - 'dropped': dropped live and from REST, for the case that the archive leaves block trades out.
 * RPI fills are ordinary trades either way.
 */
export const BLOCK_TRADES: BlockTrades = 'ordinary';

/** Every side in Bybit data is the taker's. */
export const sideOf = (side: string): Side => (side === 'Buy' ? 1 : -1);

const isKept = (isBlockTrade: boolean, blockTrades: BlockTrades) => blockTrades === 'ordinary' || !isBlockTrade;

/** The trades of a stream message in their order. */
export const streamTrades = (data: RawStreamTrade[], blockTrades: BlockTrades = BLOCK_TRADES): Trade[] =>
	data
		.filter(({ BT }) => isKept(BT, blockTrades))
		.map(({ T, S, v, p, i }) => ({ id: i, ts: T, price: Number(p), qty: Number(v), side: sideOf(S) }));

/** REST lists the newest trade first. Reversed, trades of one millisecond are in the order of the stream. */
export const restTrades = (list: RawRestTrade[], blockTrades: BlockTrades = BLOCK_TRADES): Trade[] =>
	list
		.filter(({ isBlockTrade }) => isKept(isBlockTrade, blockTrades))
		.map(({ execId, time, side, size, price }) => ({
			id: execId,
			ts: Number(time),
			price: Number(price),
			qty: Number(size),
			side: sideOf(side),
		}))
		.reverse();
