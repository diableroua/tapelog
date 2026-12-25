# Service

Takes trades, stores results in SQLite, answers the interface. Path of a trade: exchange → `Recorder` → `Feed` → `Ingest` → `Storage.save` → `settle` fills in what happened later → live updates and API.

## Where to look

- Creating and connecting everything: `src/startService.ts`, the only file that names an exchange (the browser test puts `browser-test/terminal/fakeExchanges.ts` in their place: a new one is added there too). `src/start.ts` runs the whole terminal: this service on a free port and the interface as its child process (`src/startInterface.ts`); `src/main.ts` runs the service alone; stopping on a signal: `src/handleStop.ts`; the time on every printed line: `src/stampLines.ts`, so no message adds it
- Starting and stopping tickers: `feed/Recorder.ts`
- Live trades, retries, the order of loading and ranking: `feed/Feed.ts`
- Finding and filling holes: `feed/findHole.ts`, `feed/HistoryLoader.ts`, `feed/HoleWriter.ts`
- Trades into rows: `feed/Ingest.ts`. Percentiles and labels: `feed/MarketRanker.ts`, `feed/rankPending.ts`
- Retention and reversal: `feed/settle.ts`
- Tables: `storage/migrations.ts` and one class per table group next to it
- Level table: `levels/levelRows.ts`, `levels/levelDetail.ts`; several markets and their summary: `levels/levelsView.ts`. All run in workers by `levels/LevelReader.ts`, one job at a time per worker, skipping queries the client abandoned: each market asked for in the last minute (`RECENT_MS`) has a home worker that keeps its bars between queries in `levels/BarCache.ts`, within a budget per worker. Gaps: `storage/gapsOf.ts`, for levels and the status; after the last stored trade only spans without a connection count (`Feed.offline`)
- API: `server/routes.ts`, parameters in `server/params.ts`, types in `packages/contracts/src/`. Window layout of the interface: `layout/`, a file named after the database (`tapelog.layout.json`, `layout/layoutPathOf.ts`)

## Rules

- `server/` is HTTP only, `levels/` and `marks/` only read; level workers open the database read-only and never migrate it. Their connections keep SQLite from emptying the WAL file by itself, so the writer does it in `Database.close`, waiting at most 1 s for their reads; a stop tells them to end but never awaits them. SQL stays in `storage/`. Other folders are imported through their `index.ts`; tests may reach inside.
- Change the schema only by adding an entry to `storage/migrations.ts`. Bars change only with the segment list, in one transaction, or in the last second of the last segment: `levels/BarCache.ts` relies on it.
- Keep the Host and Origin checks (`createGuard` of `packages/contracts/`), and listen only on 127.0.0.1. The interface checks the browser's request itself (`apps/web/src/proxy.ts`), as this service then sees the Host that Next asks it by.

## Not visible from the code

- A segment means "every trade in this time is processed". Its trades are never added again: volumes would double. When the connector reports trades missed inside it, `Feed.cut` splits it, so they load as a hole; a cut that is not a short hole restarts live ranking as a reconnection does. After a restart the first trade continues the last segment when it is next to it (`Feed.after`); series open at the restart end there.
- `fromTs` of a segment can be earlier than its first trade, when it is known that nothing was traded before.
- A ticker's id and base step never change: stored levels are counted in them.
- In `feed/Feed.ts` nothing may wait between the last step of ranking and the switch to the new ranker: live series in between would stay without ranks.
- After a failed save an `Ingest` has lost its unsaved trades: drop it, so that they become a hole. `Feed` does this in `#save`.
- Holes are filled one at a time in time order (`HistoryLoader.fillHoles`): a hole's series are ranked against the 24 h before it, so a short hole behind a long load waits for it.
- History is stored after the live trades that follow it, so the bar of the shared second is joined in a special way (`Join`).
- Ranking passes a long hole only when it is given up, which needs 24 h stored after it, so it is never tried again, or after 3 failures when it is cut into ranked data. A late hole (before ranked series) is still filled until 24 h after it are stored (`feed/findHole.ts`), while the rank entries before it are kept (`RANK_KEEP_MS`): its own series are ranked against the 24 h before them, ranks after it stay, and the live ranker is rebuilt. Small series after it are not stored and old rank entries are deleted, so ranks after it are never redone. Ranking goes on across a short hole (`isShortHole`) after a few failed attempts.
- `settle` must start from where it stopped, not from now: a quiet ticker can be silent for longer than its lookback.
- The database can be in use by the user's running terminal. Test with `TAPELOG_PORT` and `TAPELOG_DB` on a separate port and file, and stop only what you started.
- `pnpm start` builds the interface into the .next folder of `apps/web`, which a running terminal serves its pages from. So it starts the service first and refuses, before it builds, when the port or the database is in use. A second terminal from the same folder with another port and database, or a build by hand, still breaks the page of the first: use another folder, or `src/main.ts` with the development server. The interface ending by itself stops the service, and it ends with the service, even a killed one.

## After a change

`pnpm test`: `feed/Feed.test.ts` compares broken and resumed loading with one pass. For changes in loading, also do a real run and compare volumes with exchange candles.
