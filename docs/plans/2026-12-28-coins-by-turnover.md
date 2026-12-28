# Choose the coins by turnover: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The service chooses the USD-M coins by their turnover on Binance and records all their tickers on four exchanges in one unit of price.

**Architecture:** A new folder `coins/` of the engine holds the rule, the matching of tickers and `CoinChooser`, which runs hourly from the service's timer and starts and stops tickers through `Recorder`. A stored market gets a scale, and `Recorder` wraps its exchange so that everything behind it sees prices in Binance's unit.

**Tech Stack:** TypeScript, Node 26, `node:sqlite`, React, Vitest. No new dependencies.

**Approved** with its design on 2026-12-28, to be built by superpowers:subagent-driven-development.

**Spec:** `docs/designs/2026-12-28-coins-by-turnover.md`

## Global Constraints

- In at $100M or more, out after 3 days in a row below $50M, checked hourly, a failed check again after 5 min. Exactly $50M is not below.
- A list that cannot be read or is empty changes nothing on that exchange. Binance's: nothing anywhere.
- Prices of two units never mix in one market. A market's id, base step and scale never change.
- The schema changes only by new entries at the end of `migrations.ts`. No stored row is lost.
- No Node API in `packages/engine` outside tests. SQL stays in `storage/`. Only connectors know formats of exchanges.
- Spot and COIN-M keep working as they are.
- Tests never use the network, `data/tapelog.db` or port 8377, and never wait for real time.
- Each task ends with `pnpm test`, `pnpm check` and a commit. A guide or a rule of `docs/spec.md` that a task makes untrue is corrected in its commit. Everything committed is in English.

## Review Focus

- The service stops while a check waits for an exchange: nothing starts or is written afterwards (task 3).
- A Hyperliquid coin stored in two units: the old one stops before the new one starts, as the shared socket refuses the same coin twice (task 3).
- The computer slept for two days with a coin below the limit: the time does not count, the coin stays (task 2).
- A database with a hand-chosen `PEPE-USDT-SWAP` in its own unit: its rows stay apart from the new ones (tasks 1 and 3).
- The coin on the screen leaves the recording: the windows say so instead of failing (task 4).

---

### Task 1: A market in Binance's unit

**Proof:** evidence-tests

**Files:**

- Create: `packages/engine/src/feed/inUnit.ts`, `packages/engine/src/feed/inUnit.test.ts`
- Modify: `packages/contracts/src/markets.ts`; `packages/engine/src/`: `storage/migrations.ts`, `storage/MarketStore.ts`, `storage/Storage.test.ts`, `feed/Recorder.ts`, `feed/Recorder.test.ts`, `testing/market.ts`; other fixtures of `Market`; `packages/engine/CLAUDE.md`

**Interfaces:**

- Produces: `Market.scale: number`, "a price here is the exchange's price times this; 1 unless the exchange counts the coin in another unit than Binance". Migration 6 adds `scale REAL NOT NULL DEFAULT 1` to `markets` and widens its uniqueness to `(exchange, type, symbol, scale)`: SQLite needs a new table, into which every row is copied with its id. `MarketStore.add` takes `scale` and conflicts on the four columns.
- Produces: `inUnit(exchange: Exchange, scale: number): Exchange`. With 1 it returns the exchange itself. Otherwise `openStream` and `loadHole` give trades with `price * scale` and `qty / scale`, both rounded to 12 significant digits so that `0.0000037161 * 1000` is `0.0037161`; ids, times, sides, `isNext`, `onMissed`, `onState`, `after`, batches and errors pass unchanged, a `HistoryLimit` as the same object.
- Produces: `Recorder.start(venue: Venue, ticker: Ticker, unit?: { base: string; scale: number }): Market`. It stores the ticker with the unit's base and scale (default: its own base and 1), tick size and price converted before `baseStepFor`, and starts it unless it is recorded. `Recorder.add` keeps its behaviour and calls it. The present private `#start(market)` gets another name.

- [ ] **Step 1: Write failing tests:**
  - `inUnit.test.ts`: a live trade of 0.0000037161 and 2 000 000 coins with scale 1000 arrives as 0.0037161 and 2000 with the same id, time, side and `isNext`; the same for a trade of `loadHole`; scale 0.001 turns 0.5 and 10 into 0.0005 and 10 000; a `HistoryLimit` thrown by `loadHole` arrives as the same object; `onMissed`, `onState`, `after` and the closing function pass through; scale 1 returns the same exchange.
  - `Storage.test.ts`: a database of schema version 5 with markets 0, 1 and one stopped market, a segment and a mark opens with the same ids, fields and `recorded`, scale 1 for each, and the segment and the mark still belong to them. The same symbol with scale 1 and 1000 gives two ids; adding either again gives its own id and keeps its base step.
  - `Recorder.test.ts`: `start` with `{ base: '1000PEPE', scale: 1000 }` for a ticker PEPE of price 0.0000037161 and tick 1e-10 gives a market with base `1000PEPE`, scale 1000, tick size 1e-7 and base step 0.000001 (0.02% of 0.0037161 is 7.4e-7; round numbers around it: 5e-7 and 1e-6, the closer by ratio is 1e-6), and a live trade is stored with its price times 1000 and its dollars unchanged. After a new `Recorder` on the same storage the stream is converted again.
- [ ] **Step 2: Run** `pnpm exec vitest run packages/engine/src/feed/inUnit.test.ts packages/engine/src/feed/Recorder.test.ts packages/engine/src/storage/Storage.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Guide of the engine:** where the unit is converted, and that a market's scale never changes.
- [ ] **Step 5: Run** the same command, then `pnpm test` and `pnpm check`. Expected: PASS. Commit "Store a ticker in the unit of price of its coin".

### Task 2: The rule and the matching

**Proof:** evidence-tests

**Files:**

- Create: `packages/engine/src/coins/`: `nextCoins.ts`, `nextCoins.test.ts`, `matchCoin.ts`, `matchCoin.test.ts`
- Modify: `packages/contracts/src/markets.ts`; `packages/exchanges/src/binance/tickers.ts`, `packages/exchanges/src/binance/tickers.test.ts`; `docs/exchanges.md`

**Interfaces:**

- Produces: `Ticker.isCrypto?: boolean`, told by Binance futures only: `underlyingType === 'COIN'`, undefined when the exchange gives no such field.
- Produces in `nextCoins.ts`: `interface ChosenCoin { base: string; belowMs: number | null; checkedTs: number }`, `belowMs` null while the last check was not below the limit; `interface CoinLimits { inUsd: number; outUsd: number; outMs: number }`; `turnoverOf(tickers: Ticker[]): Map<string, number>`, the sum by base over tickers with `isCrypto === true`; `nextCoins(chosen: ChosenCoin[], turnover: Map<string, number>, limits: CoinLimits, now: number): ChosenCoin[]`; `MAX_CHECK_GAP_MS = 2 * HOUR`.
- Rule of `nextCoins`: a chosen coin at `outUsd` or more gets `belowMs: null`. Below it, null becomes 0, a number grows by `now - checkedTs` when that is from 0 to `MAX_CHECK_GAP_MS`, both included, otherwise it stays; at `outMs` or more the coin is left out. A base not chosen comes in at `inUsd` or more. Every coin returned has `checkedTs: now`.
- Produces in `matchCoin.ts`: `splitBase(base: string): { multiplier: number; coin: string }`, multiplier from a leading `1M` or a 1 with at least three zeros when letters or digits follow, else 1 (`1INCH` is a coin); `scaleTo(base: string, ticker: Ticker): number | undefined`, the multiplier of `base` divided by the ticker's when both are the same coin, else undefined; `isSamePrice(price: number, reference: number): boolean`, at most 1.5 times apart either way, 1.5 included.

- [ ] **Step 1: Write failing tests** with values by hand:
  - `nextCoins`: in at exactly 100M and not at 99 999 999; a chosen coin at 60M stays with null; at exactly 50M null; first check below gives 0; hourly checks below leave it at 71 h and drop it at 72 h; a check at 50M in between starts again at 0 with the next one below; a gap of exactly 2 h counts, 2 h and 1 ms adds nothing and keeps the count; a clock set back adds nothing; a base missing from the turnover is below; a coin that left comes in again at 100M and not at 99M.
  - `turnoverOf`: BTCUSDT 70M and BTCUSDC 40M give 110M; a ticker with `isCrypto` false or undefined is not counted.
  - `splitBase`: `1000PEPE`, `10000SATS`, `1MBABYDOGE` (1 000 000), `1INCH`, `BTC`, `1000`. `scaleTo`: `1000PEPE` with PEPE is 1000, with 1000PEPE 1; `TAG` with 1000TAG 0.001; `1000SATS` with 10000SATS 0.1; `ON` with `ONDO` undefined.
  - `isSamePrice`: 0.240 and 0.174 are the same, 59.1 and 113.27 are not, exactly 1.5 is, both ways round.
  - `toTickers` of Binance: `COIN` gives true, `EQUITY` false, a symbol without the field undefined.
- [ ] **Step 2: Run** `pnpm exec vitest run packages/engine/src/coins packages/exchanges/src/binance/tickers.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Both files are pure functions without a clock.
- [ ] **Step 4: Document** in `docs/exchanges.md`, verified live on 2026-12-28: `underlyingType` and `contractType` of Binance USD-M; units that differ (PEPE, SHIB, BONK, FLOKI, SATS on OKX, TAG, TOSHI, TURBO on Bybit); names that are another asset; the limits of connections that the design cites.
- [ ] **Step 5: Run** the same command, then `pnpm test` and `pnpm check`. Expected: PASS. Commit "Add the rule that chooses coins and finds their tickers".

### Task 3: Check every hour and record what was chosen

**Proof:** evidence-tests

**Files:**

- Create: `packages/engine/src/storage/CoinStore.ts`, `packages/engine/src/coins/CoinChooser.ts`, `packages/engine/src/coins/CoinChooser.test.ts`, `packages/engine/src/coins/index.ts`, `packages/contracts/src/coins.ts`, `apps/service/src/coinLimits.ts`, `apps/service/src/coinLimits.test.ts`
- Modify: `packages/engine/src/`: `storage/migrations.ts`, `storage/Storage.ts`, `storage/index.ts`, `storage/Storage.test.ts`, `index.ts`; `packages/contracts/src/index.ts`; `apps/service/src/`: `startService.ts`, `handleStop.ts`, `handleStop.test.ts`, `server/routes.ts`, `server/server.test.ts`; `browser-test/terminal/fakeExchanges.ts`; `packages/engine/CLAUDE.md`, `apps/service/CLAUDE.md`, `docs/spec.md`

**Interfaces:**

- Consumes: `Recorder.start`, `Recorder.stop`, `Recorder.markets`, `Recorder.venues`, `Recorder.tickers` and `Market.scale` of task 1, everything of task 2.
- Produces: migration 7, `CREATE TABLE coins (base TEXT PRIMARY KEY, belowMs INTEGER, checkedTs INTEGER NOT NULL) WITHOUT ROWID`. `CoinStore.list(): ChosenCoin[]`, `CoinStore.replace(coins: ChosenCoin[])` in one transaction, as `Storage.coins`.
- Produces in contracts: `CoinsView { coins: { base: string; volumeUsd: number | null }[]; checkedTs: number | null; errors: string[] }`, GET `/api/coins`: the chosen coins, the most traded first; the turnover is that of the last successful check, null before the first one after a start; `checkedTs` is the time of the last successful check of Binance; `errors` are those of the last check, each naming the exchange, empty when all succeeded.
- Produces: `CoinChooser({ storage, recorder, limits })` with `run(): Promise<void>`, `view(): CoinsView` and `close()`. `run` never rejects, does nothing while a check goes on, when none is due or after `close`. Due: at the first call, 1 h after the start of the last check, 5 min after one with an error; by the absolute difference of the clock, as in `Cleaner`.
- Produces: `readCoinLimits(env: Record<string, string | undefined>): CoinLimits`.

- [ ] **Step 1: Write failing tests** with fake exchanges and the frozen clock of `testing/clock.ts`:
  - a coin of 110M over two Binance tickers starts both, and its tickers on OKX, Bybit and Hyperliquid whatever their turnover; one of 99M does not start; a stock of 500M does not start;
  - `PEPE-USDT-SWAP` starts for `1000PEPE` with scale 1000; ON of 102 dollars does not start for ON of 0.1, is logged once over two checks, and starts when its price comes near; a recorded ticker whose price moved away goes on;
  - USD-M tickers chosen by hand stop at the first successful check when their coin is not chosen; spot and COIN-M ones are not touched;
  - a coin leaves on all exchanges after 72 hourly checks below 50M and its segments stay stored; a new `CoinChooser` in the middle goes on counting;
  - Binance's list fails, then is empty, then has no crypto: nothing starts or stops, the stored coins are the same, `errors` names Binance, the next check comes after 5 min and not before; OKX fails: its tickers go on, also those of a coin that left, the other exchanges are brought up to date, and the check after 5 min does the rest;
  - a ticker no longer listed stops and starts again when it is back;
  - `close` while a list is awaited: nothing starts, stops or is written afterwards;
  - a ticker that throws at its start is logged, named in `errors`, and the others start;
  - a stored hand-chosen market of the same symbol with scale 1 is stopped before the one with scale 1000 starts (order of the calls), and both keep their ids;
  - `Storage.test.ts`: a database of version 6 opens with an empty list of coins; `replace` drops coins not given and keeps `belowMs` null apart from 0;
  - `coinLimits.test.ts`: the defaults; `TAPELOG_COIN_IN_USD=2e8`; an empty text, `abc`, `0`, `-1` and `Infinity` throw with the name of the variable; the lower limit above the upper one throws, equal ones do not;
  - `server.test.ts`: GET `/api/coins`; POST and DELETE of `/api/markets` for a USD-M ticker answer 400 "USD-M tickers are chosen by turnover"; spot works as before.
- [ ] **Step 2: Run** `pnpm exec vitest run packages/engine/src/coins packages/engine/src/storage/Storage.test.ts apps/service/src/coinLimits.test.ts apps/service/src/server apps/service/src/handleStop.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Order of a check: read Binance's list; calculate and store the coins; read the other USD-M lists at the same time; then for each venue that answered first stop what does not belong, then start what is missing, letting live trades in between two starts (`nextTurn`). A market belongs when its coin is chosen, the exchange lists its symbol and its scale is the one that `scaleTo` gives. The service calls `run` in its timer beside `flush`, and `handleStop` closes the chooser before the recorder. In the fake exchanges BTCUSDT gets `isCrypto: true` and 200M, and each other USD-M exchange lists one ticker of a coin that Binance does not have, so that no list is empty.
- [ ] **Step 4: Documents.** The guides of the engine and the service. `docs/spec.md`: the settings, the count of the three days, the matching and the unit, under Recording on the server.
- [ ] **Step 5: Run** the same command, then `pnpm test`, `pnpm check` and `pnpm test:browser`. Expected: PASS. Commit "Record the coins with a large turnover".

### Task 4: The screen follows the chosen coins

**Files:**

- Modify: `apps/web/src/features/markets/`: `helpers.ts`, `helpers.test.ts`, `queries.ts`, `useMarkets.ts`, `index.ts`, `CoinPicker/CoinPicker.tsx`, `ColumnPicker/ColumnPicker.tsx`; `apps/web/src/api/index.ts`; `apps/web/src/app/`: `ColumnHead/ColumnHead.tsx`, `LevelsBoard/LevelsBoard.tsx`, `Terminal/Terminal.tsx`; `browser-test/terminal.browser.ts`; `apps/web/CLAUDE.md`, `docs/spec.md`, `docs/tests.md`

**Interfaces:**

- Consumes: GET `/api/coins` with `CoinsView`, `Market.scale`.
- Produces: `coinsQuery` and `marketsQuery`, both asked again every minute through `polling()`. `findRecordedCoins(markets: Market[], coins: CoinsView['coins'], text: string)` in `helpers.ts`: options in the form of `findCoins` for the recorded USD-M coins containing the text, those starting with it first, then by turnover, an unknown turnover last and without a number; the note is `152M / 24h · 4 exch.` in the format of `usd`, exchanges counted from the recorded markets. `checkTexts({ checkedTs, errors }: CoinsView): string | null`: null without errors, else `Coins not checked since 14:05: <errors joined by "; ">`, or `Coins not checked yet: ...` when `checkedTs` is null.

- [ ] **Step 1: Write failing tests** in `helpers.test.ts` for both functions: the order, the unknown turnover, a coin on two exchanges with two tickers on one of them counts 2, each text; and in `terminal.browser.ts`: the coin list of USD-M offers BTC with its turnover and nothing else, and there is no `Record` and no `Stop recording` button for USD-M.
- [ ] **Step 2: Run** `pnpm exec vitest run apps/web/src/features/markets`. Expected: FAIL.
- [ ] **Step 3: Implement.** For USD-M the coin picker uses `findRecordedCoins`, and the column picker offers only the recorded tickers of the coin, without the buttons, and says `Not recorded` where the exchange has none. The text of `checkTexts` stands beside the coin picker in the class `error`. A column with a scale other than 1 shows `×1000` beside its ticker with the hint `Prices are converted to the unit of Binance: ×1000`. Hints that ask to record a ticker change for USD-M to `This coin is not recorded`. When the coin shown leaves the recording, the windows stay and say the same.
- [ ] **Step 4: Documents.** Market and Recording under Screen in `docs/spec.md`, the guide of the interface, rows and counts of `docs/tests.md` for all tasks.
- [ ] **Step 5: Run** the same command, then `pnpm test`, `pnpm check` and `pnpm test:browser`. Expected: PASS. Commit "Offer the recorded coins with their turnover".

### Task 5: Trial on live data

Done by the lead, without a commit of code. The service runs on a temporary database and port with the default limits.

- [ ] **Step 1:** Start it and wait until every chosen ticker is connected. Compare the recorded tickers with a list made apart from the code, straight from the exchanges' REST.
- [ ] **Step 2:** For 10 min measure processor, memory, growth of the database and the longest delay of the 500 ms timer. Compare whole minutes of volume of three tickers, `PEPE-USDT-SWAP` among them, with the 1-minute candles of their exchanges.
- [ ] **Step 3:** Stop it, start it again within a minute: the same coins, no new check of the count, short holes filled where the exchange allows it.
- [ ] **Step 4:** Write the numbers into `docs/spec.md`, step 2 of stage 5. Commit "Note the trial of the chosen coins".
