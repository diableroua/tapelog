# Engine

Takes trades, stores results in SQLite and reads them back for the screen. Path of a trade: exchange → `Recorder` → `Feed` → `Ingest` → `Storage.save` → `settle` fills in what happened later. Runs in the service. It was kept free of Node for an engine in the browser, which was dropped on 2026-12-27 (`docs/decisions.md`); the rule below still holds.

## Where to look

- Starting and stopping tickers: `feed/Recorder.ts`. Trades of a ticker in another unit of its coin than Binance's are converted in `feed/inUnit.ts`, which wraps its exchange: everything behind it sees one unit
- Which tickers are recorded: `coins/CoinChooser.ts` checks hourly and starts and stops them through `Recorder`. The rule of the turnover: `coins/nextCoins.ts`; which tickers of other exchanges are such a coin: `coins/matchCoin.ts`; the stored coins: `storage/CoinStore.ts`
- Live trades, retries, the order of filling holes and ranking: `feed/Feed.ts`
- Finding and filling holes: `feed/findHole.ts`, `feed/HoleLoader.ts`, `feed/HoleWriter.ts`
- Trades into rows: `feed/Ingest.ts`. Percentiles and labels: `feed/MarketRanker.ts`, `feed/rankPending.ts`
- Retention and reversal: `feed/settle.ts`. It must start from where it stopped, not from now: a quiet ticker can be silent for longer than its lookback
- Tables: `storage/migrations.ts` and one class per table group next to it. What SQLite has to offer: `storage/Connection.ts`
- Deleting old rows: `feed/Cleaner.ts` decides when and how much is kept, `storage/cleanBefore.ts` deletes. Rank entries of a ticker with live ranking go earlier (`#prune` in `feed/Feed.ts`)
- Level table: `levels/levelRows.ts`, `levels/levelDetail.ts`; several markets and their summary: `levels/levelsView.ts`; bars kept between queries, within a budget: `levels/BarCache.ts`
- Gaps: `storage/gapsOf.ts`, for levels and the status; after the last stored trade only spans without a connection count (`Feed.offline`), and the time before the first segment is no gap (`unrecordedIn`)
- Marks with their results: `marks/listMarks.ts`, with statistics for the screen: `marks/marksView.ts`. Keeping the results for good, before a cleaning deletes the prices, those with an unknown move only then: `marks/keepResults.ts`

## Rules

- No Node API outside tests and `testing/`: `tsconfig.browser.json` and ESLint check it. What differs between Node and a browser is given from outside: an open `Connection` here, `ArchiveFiles` in `packages/exchanges/`.
- `levels/` only reads. `marks/` reads, and writes only the results of marks. SQL stays in `storage/`. Other folders are imported through their `index.ts`; tests may reach inside.
- Change the schema only by adding an entry to `storage/migrations.ts`. The column `type` of `markets` is known to `storage/` alone: it keeps the stopped spot and COIN-M tickers apart from USD-M ones of the same symbol. Bars change only with the segment list, in one transaction, or in the last second of the last segment, or are deleted after the segments were cut to a later start (`storage/cleanBefore.ts`): `levels/BarCache.ts` relies on it.

## Not visible from the code

- A segment means "every trade in this time is processed". Its trades are never added again: volumes would double. When the connector reports trades missed inside it, `Feed.cut` splits it, so they load as a hole; a cut that is not a short hole restarts live ranking as a reconnection does. After a restart the first trade continues the last segment when it is next to it (`Feed.after`); series open at the restart end there.
- `fromTs` of a segment is the time of its first trade, or the time a cleaning cut it at (`cutBefore` in `storage/SegmentStore.ts`), when the next trade can be later.
- A market's id, base step and scale never change: stored prices and levels are counted in them. The same ticker with another scale is another market, and only one of them is recorded at a time (`Recorder.start`).
- In `feed/Feed.ts` nothing may wait between the last step of ranking and the switch to the new ranker: live series in between would stay without ranks. Long work lets live trades in only at `nextTurn`.
- `CoinChooser` waits for exchanges and between two starts, and the service can stop there: after each wait it looks at `#isClosed` before it stores, starts or stops anything. A list that failed, is empty or has no prices is unknown, never "no tickers", and a listed ticker without a price or turnover is not a delisted one. It asks `Recorder.listed`, which has those too; `Recorder.tickers` has only what can be started.
- After a failed save an `Ingest` has lost its unsaved trades: drop it, so that they become a hole. `Feed` does this in `#save`.
- Holes are filled one at a time in time order (`HoleLoader.fillHoles`): a hole's series are ranked against the 24 h before it, so a hole behind a slow load waits for it. A cleaning can delete the segment before a hole during its load (the computer slept for days): then nothing more of it is written.
- The trades of a hole are stored after the live trades that follow it, so the bar of the shared second is joined in a special way (`Join`).
- Nothing is loaded before the first segment, and a hole of over 1 h is never tried (`feed/findHole.ts`). Ranking waits for any other hole for 3 counted failures, then goes on: across a short one (`isShortHole`) without a new warm-up, after a longer one with it. A `HistoryLimit` ends the attempts for the life of the feed, and nothing waits. A late hole (before ranked series) is still filled until 24 h after its end by the clock, while the rank entries before it are kept (`RANK_KEEP_MS`): its own series are ranked against the 24 h before them, ranks after it stay, and the live ranker is rebuilt. Small series after it are not stored and old rank entries are deleted, so ranks after it are never redone.

## After a change

`pnpm test`: `feed/Feed.test.ts` compares a broken stream with one pass. For changes in filling holes, also do a real run and compare volumes with exchange candles.
