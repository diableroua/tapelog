# Engine

Takes trades, stores results in SQLite and reads them back for the screen. Path of a trade: exchange → `Recorder` → `Feed` → `Ingest` → `Storage.save` → `settle` fills in what happened later. Runs in the service. It was kept free of Node for an engine in the browser, which was dropped on 2026-12-27 (`docs/decisions.md`); the rule below still holds.

## Where to look

- Starting and stopping tickers: `feed/Recorder.ts`
- Live trades, retries, the order of loading and ranking: `feed/Feed.ts`
- Finding and filling holes: `feed/findHole.ts`, `feed/HistoryLoader.ts`, `feed/HoleWriter.ts`
- Trades into rows: `feed/Ingest.ts`. Percentiles and labels: `feed/MarketRanker.ts`, `feed/rankPending.ts`
- Retention and reversal: `feed/settle.ts`
- Tables: `storage/migrations.ts` and one class per table group next to it. What SQLite has to offer: `storage/Connection.ts`
- Deleting old rows: `feed/Cleaner.ts` decides when and how much is kept, `storage/cleanBefore.ts` deletes
- Level table: `levels/levelRows.ts`, `levels/levelDetail.ts`; several markets and their summary: `levels/levelsView.ts`; bars kept between queries, within a budget: `levels/BarCache.ts`
- Gaps: `storage/gapsOf.ts`, for levels and the status; after the last stored trade only spans without a connection count (`Feed.offline`)
- Marks with their results: `marks/listMarks.ts`

## Rules

- No Node API outside tests and `testing/`: `tsconfig.browser.json` and ESLint check it. What differs between Node and a browser is given from outside: an open `Connection` here, `ArchiveFiles` in `packages/exchanges/`.
- `levels/` and `marks/` only read. SQL stays in `storage/`. Other folders are imported through their `index.ts`; tests may reach inside.
- Change the schema only by adding an entry to `storage/migrations.ts`. Bars change only with the segment list, in one transaction, or in the last second of the last segment, or are deleted after the segments were cut to a later start (`storage/cleanBefore.ts`): `levels/BarCache.ts` relies on it.

## Not visible from the code

- A segment means "every trade in this time is processed". Its trades are never added again: volumes would double. When the connector reports trades missed inside it, `Feed.cut` splits it, so they load as a hole; a cut that is not a short hole restarts live ranking as a reconnection does. After a restart the first trade continues the last segment when it is next to it (`Feed.after`); series open at the restart end there.
- `fromTs` of a segment can be earlier than its first trade, when it is known that nothing was traded before.
- A ticker's id and base step never change: stored levels are counted in them.
- In `feed/Feed.ts` nothing may wait between the last step of ranking and the switch to the new ranker: live series in between would stay without ranks. Long work lets live trades in only at `nextTurn`.
- After a failed save an `Ingest` has lost its unsaved trades: drop it, so that they become a hole. `Feed` does this in `#save`.
- Holes are filled one at a time in time order (`HistoryLoader.fillHoles`): a hole's series are ranked against the 24 h before it, so a short hole behind a long load waits for it.
- History is stored after the live trades that follow it, so the bar of the shared second is joined in a special way (`Join`).
- Ranking passes a long hole only when it is given up, which needs 24 h stored after it, so it is never tried again, or after 3 failures when it is cut into ranked data. A late hole (before ranked series) is still filled until 24 h after it are stored (`feed/findHole.ts`), while the rank entries before it are kept (`RANK_KEEP_MS`): its own series are ranked against the 24 h before them, ranks after it stay, and the live ranker is rebuilt. Small series after it are not stored and old rank entries are deleted, so ranks after it are never redone. Ranking goes on across a short hole (`isShortHole`) after a few failed attempts.
- `settle` must start from where it stopped, not from now: a quiet ticker can be silent for longer than its lookback.

## After a change

`pnpm test`: `feed/Feed.test.ts` compares broken and resumed loading with one pass. For changes in loading, also do a real run and compare volumes with exchange candles.
