import type { SeriesRow } from '@tapelog/contracts';
import type { Bar, Cell } from '@tapelog/core';
import { BarStore, type Join } from './BarStore.ts';
import { CoinStore } from './CoinStore.ts';
import type { Connection } from './Connection.ts';
import { Database } from './Database.ts';
import { MarketStore } from './MarketStore.ts';
import { MarkStore } from './MarkStore.ts';
import { RankStore, type RankEntry } from './RankStore.ts';
import { SegmentStore, type Segment } from './SegmentStore.ts';
import { SeriesStore } from './SeriesStore.ts';

/** Results of processing consecutive trades. */
export interface Batch {
  /** undefined when only series of already saved trades were closed. */
  trades: Omit<Segment, 'id'> | undefined;
  bars: Bar[];
  cells: Cell[];
  series: SeriesRow[];
  ranks: RankEntry[];
  join?: Join | undefined;
}

/** All stored data. Code that needs a part of it asks for that part: Pick<Storage, 'bars'>. */
export interface Storage {
  markets: MarketStore;
  segments: SegmentStore;
  bars: BarStore;
  series: SeriesStore;
  ranks: RankStore;
  marks: MarkStore;
  coins: CoinStore;
  /**
   * Saves a batch together with the fact that its trades are processed.
   * Extends the given segment or starts a new one. Returns the segment id.
   */
  save: (market: number, batch: Batch, segmentId: number | undefined) => number | undefined;
  transaction: (work: () => void) => void;
  close: () => void;
}

/** A read-only storage neither migrates nor writes. When this throws, the connection is still open. */
export function openStorage(connection: Connection, { isReadOnly = false } = {}): Storage {
  const db = new Database(connection, isReadOnly);
  const segments = new SegmentStore(db);
  const bars = new BarStore(db);
  const series = new SeriesStore(db);
  const ranks = new RankStore(db);
  return {
    markets: new MarketStore(db),
    segments,
    bars,
    series,
    ranks,
    marks: new MarkStore(db),
    coins: new CoinStore(db),
    save(market, { trades, ...batch }, segmentId) {
      let id = segmentId;
      db.transaction(() => {
        bars.add(market, batch.bars, batch.cells, batch.join);
        series.add(batch.series);
        ranks.add(market, batch.ranks);
        if (!trades) return;
        if (id === undefined) id = segments.add(market, trades);
        else segments.extend(id, trades.lastId, trades.toTs);
      });
      return id;
    },
    transaction: (work) => db.transaction(work),
    close: () => db.close(),
  };
}
