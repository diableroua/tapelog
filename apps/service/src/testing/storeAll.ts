import type { Trade } from '@tapelog/core';
import { Ingest } from '../feed/Ingest.ts';
import { MarketRanker } from '../feed/MarketRanker.ts';
import { settle } from '../feed/settle.ts';
import { openStorage } from '../storage/index.ts';
import { market } from './market.ts';

/** A database in memory with all trades processed in one pass. */
export function storeAll(trades: Trade[]) {
  const storage = openStorage(':memory:');
  const ingest = new Ingest({ storage, market, ranker: new MarketRanker() });
  for (const trade of trades) ingest.push(trade);
  ingest.commit(true);
  settle(storage, 0, 0, trades.at(-1)!.ts);
  return storage;
}
