import type { Trade } from '@tapelog/core';

/** Binance numbers the trades of a ticker one by one (futures from 1), so a jump in ids is a gap. */
export type BinanceTrade = Trade & { id: number };

/** Trade size in coins. Sizes of coin-settled futures come in contracts of a fixed dollar value. */
export const toCoins = (size: number, price: number, contractUsd: number | null) =>
	contractUsd === null ? size : (size * contractUsd) / price;
