import type { Trade } from '@tapelog/core';

/** Binance numbers trades one by one, so a jump in ids is a gap. */
export type BinanceTrade = Trade & { id: number };
