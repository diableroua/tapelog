import { DatabaseSync } from 'node:sqlite';
import type { Trade } from '@tapelog/core';
import { Ingest } from '../feed/Ingest.ts';
import { MarketRanker } from '../feed/MarketRanker.ts';
import { settle } from '../feed/settle.ts';
import { openStorage, type Storage } from '../storage/index.ts';
import { market } from './market.ts';
import { openMemory } from './openMemory.ts';

/** A database in memory with all trades processed in one pass. */
export function storeAll(trades: Trade[], storage = openMemory()) {
  const ingest = new Ingest({ storage, market, ranker: new MarketRanker() });
  for (const trade of trades) ingest.push(trade);
  ingest.commit(true);
  settle(storage, 0, 0, trades.at(-1)!.ts);
  return storage;
}

/** The same as storeAll for each call of the result: the trades are stored once, then the database is copied. */
export function copiesOf(trades: Trade[]): () => Storage {
  const connection = new DatabaseSync(':memory:');
  storeAll(trades, openStorage(connection));
  const bytes = connection.serialize();
  connection.close();
  return () => {
    const copy = new DatabaseSync(':memory:');
    copy.deserialize(bytes);
    return openStorage(copy);
  };
}
