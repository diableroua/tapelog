# Service

Takes trades, stores results in SQLite, answers the interface. Path of a trade: exchange → `Recorder` → `Feed` → `Ingest` → `Storage.save` → `settle` fills in what happened later → live updates and API.

## Where to look

- Creating and connecting everything: `src/main.ts`, the only file that names an exchange
- Starting and stopping tickers: `feed/Recorder.ts`
- Live trades, retries, the order of loading and ranking: `feed/Feed.ts`
- Finding and filling holes: `feed/findHole.ts`, `feed/HistoryLoader.ts`
- Trades into rows: `feed/Ingest.ts`. Percentiles and labels: `feed/MarketRanker.ts`, `feed/rankPending.ts`
- Retention and reversal: `feed/settle.ts`
- Tables: `storage/migrations.ts` and one class per table group next to it
- Level table: `levels/levelRows.ts`, `levels/levelDetail.ts`, run in a worker by `levels/LevelReader.ts`
- API: `server/routes.ts`, parameters in `server/params.ts`, types in `packages/contracts/src/index.ts`

## Rules

- `server/` is HTTP only, `levels/` and `marks/` only read. SQL stays in `storage/`.
- Other folders are imported through their `index.ts`; tests may reach inside.
- Change the schema only by adding an entry to `storage/migrations.ts`.
- Keep the Host and Origin checks, and listen only on 127.0.0.1.

## Not visible from the code

- A segment means "every trade in this time is processed". Its trades are never added again: volumes would double.
- `fromTs` of a segment can be earlier than its first trade, when it is known that nothing was traded before.
- A ticker's id and base step never change: stored levels are counted in them.
- Steps marked as synchronous in `feed/Feed.ts` must stay so: a live trade in between would be lost or counted twice.
- The database can be in use by the user's running terminal. Test with `TAPELOG_PORT` and `TAPELOG_DB` on a separate port and file, and stop only what you started.
- `pnpm start` rebuilds the interface files that a running terminal serves.

## After a change

`pnpm test`: `feed/Feed.test.ts` compares broken and resumed loading with one pass. For changes in loading, also do a real run and compare volumes with exchange candles.
