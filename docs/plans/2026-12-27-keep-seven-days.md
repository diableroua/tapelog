# Keep 7 days: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The database keeps 7 days and stops growing, a ticker starts empty, only breaks of up to 1 h are filled, and the screen tells unrecorded time from a gap.

**Architecture:** A `Cleaner` in the engine deletes old rows of every stored market in short portions while recording goes on. The feed keeps its machinery for holes, limited to 1 h and to REST. The start of the stored data becomes a value of its own beside the list of gaps.

**Tech Stack:** TypeScript, Node 26, `node:sqlite`, React, Vitest, Playwright. No new dependencies.

**Approved** on 2026-12-27, to be built by superpowers:subagent-driven-development, one task after another.

**Spec:** `docs/designs/2026-12-27-keep-seven-days.md`, and `docs/spec.md`, "Recording on the server".

## Global Constraints

- Kept: 7 days and 1 hour, by the clock. A cleaning at the start and then every hour.
- Filled: holes of at most 1 h, exactly 1 h included, until 24 h after their end by the clock.
- `packages/core` stays without a clock. No Node API in `packages/engine` and `packages/exchanges` outside tests.
- Bars change only with the segment list or in the last second of the last segment (`levels/BarCache.ts`). Task 1 adds one more case.
- No migration is needed. Existing entries of `migrations.ts` are never edited.
- Tests never use `data/tapelog.db` or port 8377.
- Each task ends with `pnpm test`, `pnpm check` and a commit. A guide or a rule in `docs/spec.md` that a task makes untrue is corrected in the commit of that task.
- Everything committed is in English.

## Review Focus

- The computer sleeps or the service is off for more than 7 days: the first cleaning leaves an empty ticker, and new trades are stored in the segment that was kept (task 1, task 2).
- A ticker is silent for days while recorded: its last segment is only shortened and the next trade continues it (task 1).
- A ticker is stopped and added again during a cleaning: nothing fails, and its rows are still cleaned (task 2).
- A break of 40 min on Bybit: it is a gap at once, without "Retrying", and ranking goes on with a new warm-up (task 3).
- A custom period that ends before the data begins: "Nothing recorded in this period" and no gap (task 5).

---

### Task 1: Delete rows before a time

**Proof:** evidence-tests

**Files:**

- Create: `packages/engine/src/storage/cleanBefore.ts`, `packages/engine/src/storage/cleanBefore.test.ts`
- Modify: `storage/SegmentStore.ts`, `storage/BarStore.ts`, `storage/SeriesStore.ts`, `storage/index.ts`, `levels/BarCache.ts`, `levels/BarCache.test.ts` (all in `packages/engine/src`)

**Interfaces:**

- Produces: `SegmentStore.cutBefore(market: number, ts: number): boolean`, true when something changed. `BarStore.firstTs(market)` and `SeriesStore.firstTs(market)`: `number | undefined`, for bars the earlier of the first bar and the first minute of cells. `BarStore.deleteRange(market, fromTs, toTs)` and `SeriesStore.deleteRange(market, fromTs, toTs)`: from included, to not. `function* cleanBefore(storage, market: number, ts: number, onCut: () => void): Generator<void>`.

- [ ] **Step 1: Write failing tests** in `cleanBefore.test.ts`, with `makeTrades(3)`, `storeAll` and a cut at `1.5 * DAY`:
  - "keeps everything after the time as it was": bars, `volumes` and series from the cut on equal those read before the cleaning, and nothing is left before it (`firstTs` is at or after the cut);
  - "ends the same when it was stopped after any portion": stop after 0, 1 and 5 steps, run a new one to the end, compare with an uninterrupted one;
  - "cuts the segment that spans the time and deletes those before it": segments `[0..1 h]`, `[2 h..40 h]`, `[41 h..60 h]`, cut at 36 h, leave starts 36 h and 41 h;
  - "never deletes the last segment": one segment `[0..1 h]`, cut at 36 h: its id, `lastId` and `toTs` stay and `fromTs` equals `toTs`; `storage.save` with its id then extends it;
  - "leaves the other markets alone";
  - "rounds the time down to a whole minute", as cells are counted by minute.
- [ ] **Step 2: Run** `pnpm exec vitest run packages/engine/src/storage/cleanBefore.test.ts`. Expected: FAIL, `cleanBefore` does not exist.
- [ ] **Step 3: Implement.** `cutBefore` runs in one transaction: it deletes segments with `toTs < ts` except the last of the market, and sets `fromTs = min(ts, toTs)` where `fromTs < ts`. `cleanBefore` calls it first, then `onCut` when it returned true, then deletes one hour of data in a transaction and yields, always from the first row left, so that empty days take no steps.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Write failing tests** in `BarCache.test.ts`: "does not read again after old data was deleted" (count the calls of `bars.range` with a start before the last second: none after `cutBefore` moved the first start or removed leading segments); "reads again when the first two segments are joined".
- [ ] **Step 6: Implement** in `isExtension`: leading segments may be gone, and the first one left may start later than before, never earlier. Correct the comment of the class and the rule in the guide of the engine.
- [ ] **Step 7: Run** `pnpm test` and `pnpm check`. Expected: PASS. Commit "Delete stored rows before a time in short portions".

### Task 2: Clean every ticker each hour

**Proof:** evidence-tests

**Files:**

- Create: `packages/engine/src/feed/Cleaner.ts`, `packages/engine/src/feed/Cleaner.test.ts`
- Modify: `feed/Recorder.ts`, `feed/Feed.ts`, `storage/MarketStore.ts`, `feed/Recorder.test.ts`

**Interfaces:**

- Consumes: `cleanBefore` of task 1.
- Produces: `KEEP_MS = 7 * DAY + HOUR`, exported from `feed/Cleaner.ts`. `class Cleaner` with `constructor({ storage, onCut }: { storage: Storage; onCut: (market: number) => void })`, `run(): Promise<void>` (does nothing while a cleaning is going on or when the last one began less than 1 h ago) and `close(): void`. `MarketStore.ids(): number[]`, recorded or not. `Feed.noteCut(): void`, which reads the segments again.

- [ ] **Step 1: Write failing tests** with the frozen clock of `testing/clock.ts`:
  - "deletes what is older than 7 days and 1 hour, for recorded and stopped tickers";
  - "cleans at the start and then once an hour": count by `onCut` or by rows left after moving the clock by 59 min and by 1 h;
  - "lets live trades in between two portions": trades pushed into a feed during a cleaning are all stored, and `countTrades` of the kept time equals the trades pushed;
  - "goes on with the next ticker when one fails, and tries again an hour later": the failure is logged once with the name of the ticker;
  - "stops after close": no write after `close()`, and the promise of `run` resolves;
  - in `Recorder.test.ts`: "a ticker silent for 8 days continues its segment", with a new trade as next, stored once, and the status has no old gaps.
- [ ] **Step 2: Run** `pnpm exec vitest run packages/engine/src/feed/Cleaner.test.ts packages/engine/src/feed/Recorder.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Between portions `await nextTurn()`. `Recorder` creates the cleaner, calls `run()` in `flush()` without waiting for it and `close()` before it closes the feeds. `onCut` calls `Feed.noteCut` or reads the segments of an unconnected market again.
- [ ] **Step 4: Run** the same command, then `pnpm test` and `pnpm check`. Expected: PASS. Commit "Keep 7 days of every ticker".

### Task 3: Fill only holes of up to 1 h

**Proof:** evidence-tests

**Files:**

- Modify: `packages/engine/src/feed/`: `findHole.ts`, `HistoryLoader.ts` (renamed to `HoleLoader.ts`, class `HoleLoader`), `HoleWriter.ts`, `Feed.ts`, `MarketRanker.ts`; `storage/SegmentStore.ts` (without `startFrom`); `packages/engine/src/testing/`; the tests of the feed; `browser-test/terminal/`, `browser-test/terminal.browser.ts`

**Interfaces:**

- Produces: `FILL_MAX_MS = HOUR` in `findHole.ts`. `StoredHole.left: Segment`, always there. `findHoles(all: Segment[], { nowTs, rankedTs, skipped })`, without `startTs`.

- [ ] **Step 1: Write failing tests:**
  - `findHole.test.ts`: "finds no hole before the first segment"; "finds a hole of exactly 1 h, but none of 1 ms more"; "gives up a hole 24 h after its end by the clock", also when little was stored after it;
  - `Feed.test.ts`: "asks for nothing before the first trade of a new ticker", and its series wait for no load: they are ranked with a warm-up from the first trade; "a break of more than 1 h is a gap at once": `loadHole` is not called, `error` is null, series after it get a new warm-up;
  - `Feed.limits.test.ts`, written anew: "a hole that meets a limit of the exchange is permanent at once": one call of `loadHole`, `error` null, one log line, ranking goes on at the next flush; "another hole after it is still tried";
  - `Feed.waiting.test.ts`: "ranks across a hole of 40 min after 3 failed attempts with a new warm-up, and still fills it later".
- [ ] **Step 2: Run** `pnpm exec vitest run packages/engine/src/feed`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - `Feed`: `HISTORY_DAYS`, `GIVE_UP_MS`, `GIVE_UP_FAILURES` and `hasFullWindow` go. `#canPass` is: connected, and at least 3 counted failures. A `HistoryLimit` puts the hole into the skipped ones for the life of the feed.
  - The log line of a limit: `A gap of <minutes> min stays: <limit>`.
  - `RANK_KEEP_MS` counts `FILL_MAX_MS` in place of `DEFAULTS.shortHoleMs`: the series of a hole of 1 h need the 24 h before it.
  - `LOAD_FAILED` becomes `Cannot fill a gap`.
- [ ] **Step 4: Rework the tests that relied on loading days.** Trades before the hole are stored first with `storeAll`-like ingestion and the hole is at most 1 h. A test is deleted only when its rule is gone: loading from the start of the history, giving up a long hole after an hour, promises of the archive at 01:10. The commit message lists each deleted test with the rule that is gone. All tests of joins, failed saves, cuts, late filling and closing stay.
- [ ] **Step 5: The browser test:** the fake exchange no longer waits to be asked for history before the first trade. The gap of 30 min meets its limit, so ranking goes on after it. Correct the expected tape and its comment by that rule.
- [ ] **Step 6: Run** `pnpm test`, `pnpm check`, `pnpm test:browser`. Expected: PASS. Correct "Loading", "Quiet and new tickers", "Holes that cannot be filled", "Expected limits" and "Short holes" in `docs/spec.md`, and the guide of the engine. Commit "Fill only breaks of up to 1 h and load no history".

### Task 4: Fill holes from REST alone

**Proof:** evidence-tests

**Files:**

- Modify: `packages/exchanges/src/`: `types.ts`, `HistoryLimit.ts`, `HoleCursor.ts`, `sequential/loadHole.ts`, `binance/BinanceExchange.ts`, `okx/OkxExchange.ts`, `bybit/BybitExchange.ts`, `archive/readArchive.ts`, their tests; `apps/service/src/startService.ts`
- Delete: `bybit/ArchiveDays.ts`, `bybit/archive.ts`, `okx/archive.ts`, their tests and fixtures, and whatever in `archive/` only they used

**Interfaces:**

- Produces: `Hole { after: TradePoint; before: TradePoint }`. `HistoryLimit(message, { limit })`, without `availableTs`. `new OkxExchange()` and `new BybitExchange()` without arguments. `BinanceExchange.readDay` stays as it is, for the research.

- [ ] **Step 1: Write failing tests:**
  - `sequential/loadHole.test.ts`: "asks REST for every trade of a hole across midnight" and gets ids without a jump; "throws when an id is missing";
  - Binance and OKX `loadHole` tests: a hole of 1 h that ends today and began yesterday makes no request to an archive address;
  - Bybit: "fills a hole that the latest 1000 trades reach"; "throws a `HistoryLimit` for one they do not reach, and yields nothing before it".
- [ ] **Step 2: Run** `pnpm exec vitest run packages/exchanges`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** `loadHole` for consecutive ids asks `tradesFrom(nextId)` until the trade before `before.id`. The limit of Bybit reads `only its latest 1000 trades are offered`. Remove what has no use left, `deleteOldDays` and the listing time of OKX among it.
- [ ] **Step 4: Run** `pnpm test`, `pnpm check`, `pnpm --filter @tapelog/research test`. Expected: PASS. Correct the exchanges in `docs/spec.md`, the notes on holes in `docs/exchanges.md` (facts about archives stay) and the guide of the exchanges. Commit "Fill holes from REST alone and drop the archives of OKX and Bybit".

### Task 5: Tell unrecorded time from a gap

**Files:**

- Modify: `packages/contracts/src/status.ts`, `packages/contracts/src/levels.ts`; `packages/engine/src/storage/gapsOf.ts`, `levels/levelsView.ts`, `feed/Feed.ts`, `feed/Recorder.ts`; `apps/web/src/features/levels/helpers.ts`, `levels/GroupHead/GroupHead.tsx`, `status/StatusLine/StatusLine.tsx`, `status/StatusMark/StatusMark.tsx`; their tests; `browser-test/terminal.browser.ts`

**Interfaces:**

- Produces: `Status.dataFromTs: number | null` and `LevelColumn.dataFromTs: number | null`, the start of the first segment, null when nothing is stored. `LevelColumn.isRecorded: boolean`, false when the unrecorded time and the gaps cover the whole period up to now. `gaps` of both begin after `dataFromTs`; with nothing stored the list is empty. `unrecordedIn(segments, fromTs, toTs, nowTs): Interval[]` beside `gapsOf`.
- `columnNote(column, hasLevels, isConnected, periodFromTs)`.

- [ ] **Step 1: Write failing tests:**
  - `gapsOf.test.ts`: no gap before the first segment; with no segments no gaps and the whole period unrecorded; a period that ends before the first segment is unrecorded and has no gap;
  - `levelsView.test.ts`: a column whose data begins 5 min and 1 ms after the period is incomplete and does not confirm, one that begins 5 min after is not incomplete; a period inside a gap has `isRecorded` false; a connected quiet market with stored data has `isRecorded` true and no rows;
  - `helpers.test.ts`, the notes in this order: `Nothing recorded in this period` when not recorded, `No trades in this period` when recorded without rows, then `Data from 27.12 14:05: volume is partial` when the data begins inside the period and the column is incomplete, `Data from 27.12 14:05, with gaps: volume is partial` when it also has gaps, else the notes of today;
  - the status line: `Data from 27.12 14:05` without the class `warn`, `Filling a gap: …`, `Waiting for the first trade`. A ticker without gaps whose data begins inside the period has no warning sign on its tape.
- [ ] **Step 2: Run** `pnpm exec vitest run packages/engine apps/web`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Times are written by the present `time(ts, false)`. `isIncomplete` counts the unrecorded time and the gaps together.
- [ ] **Step 4: Browser test:** with data only from the last hour and the period of 24 h, the levels say `Data from`, the sums have "≥", and "No trades in this period" is nowhere.
- [ ] **Step 5: Run** `pnpm test`, `pnpm check`, `pnpm test:browser`. Expected: PASS. Correct Screen and Summary in `docs/spec.md`. Commit "Show the time before the data as not recorded".

### Task 6: Trial on real data

**Files:** none are committed but corrections of documents. The script and its output stay outside the repository.

- [ ] **Step 1:** Copy the database with its `-wal` file to a temporary folder and run `PRAGMA integrity_check` on the copy. Expected: `ok`. The original is not opened.
- [ ] **Step 2:** Clean the copy. Record: the time in all, the longest portion, the number of trades by market in the kept time before and after. Expected: equal numbers, no portion above 100 ms.
- [ ] **Step 3:** Write another day of made-up trades, clean again with the clock a day later. Expected: the file does not grow.
- [ ] **Step 4:** Run the service for 15 min on a new database and a free port with BTC and one quiet coin on all four exchanges, stop it for 2 min and start it again. Expected: Binance and OKX have no gap, BTC on Bybit and Hyperliquid has one of about 2 min without an error, a new ticker shows "Data from", and minute volumes match the exchanges' 1-minute candles in whole recorded minutes.
- [ ] **Step 5:** Mark step 1 as done in `docs/spec.md`, "Recording on the server", update the counts in `docs/tests.md`, commit "Record the trial of keeping 7 days".
