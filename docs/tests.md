# Test matrix

Which rules of `docs/spec.md`, `docs/exchanges.md`, the module guides and `CLAUDE.md` are proven by tests, and how well. Updated by the test engineer; the mutation log at the end is the evidence for the verdicts.

Verdicts:
- **proven**: a test states the rule, has an independent oracle, and fails under a minimal mutation of it;
- **weak**: a test exists but survives a plausible mutation, mirrors the code, or checks only existence;
- **flaky risk**: depends on real time, a fixed port, races or leftovers;
- **missing**: no test.

Mutation ids (`C3`, `S5`...) refer to the log at the end. Paths are relative to the module.

## packages/core

| Rule | Tests | Verdict |
|---|---|---|
| Series: same side, pauses ≤ 50 ms, known 50 ms after last trade | `series/SeriesBuilder.test.ts:8` | proven (C9, C10) |
| Effect in bps from price before to last price, signed by side | `series/SeriesBuilder.test.ts:8`, `levels/levels.test.ts:38` | proven (C11) |
| First trade starts a series only with a known price before it | `series/SeriesBuilder.test.ts:25` | proven |
| Percentile: equal values count half, window of the past 24 h | `ranking/RollingRank.test.ts:6` (seeded, direct count) | proven (C7, C8) |
| Size classes 0–90, 90–99, 99–100; efficiency ranked within the class | `apps/research/.../Labeler.test.ts:37` only | weak (C5 survives) |
| Pushed: efficiency ≥ 80 and effect > 0 | `apps/research/.../Labeler.test.ts:24` (one case) | weak (C1, C4 survive) |
| Absorbed: efficiency ≤ 20 | `apps/research/.../Labeler.test.ts:37` (one case) | weak (C2 survives) |
| Labels only at size percentile ≥ 99 | none | missing (C3 survives) |
| `sizeBin`, `effectBin` (stored ranks depend on them) | none | missing (C16 survives) |
| Retention at 10 s, 1 min, 5 min; unknown before its time | `bars/bars.test.ts:40` (10 s only) | weak (C13 survives) |
| Retention unknown without a trade in the 10 s before | `bars/bars.test.ts:40` | weak (C12 survives: boundary not hit) |
| Reverted: lost ≥ 50 % of a positive effect | `bars/bars.test.ts:48` | proven (C14) |
| Reverted only within 1 min | none | missing (C15 survives) |
| Bars and minute × level cells | `bars/bars.test.ts:8` | proven |
| Level bucket, edge price goes up | `levels/levels.test.ts:26` | proven (C17) |
| New visit only after a move of one step away | `levels/levels.test.ts:15` | proven (C18) |
| Held/broken: which X comes first; none at the horizon | `levels/levels.test.ts:38,50,74` | proven (C20); X boundary weak (C19 survives) |
| Unknown result after a data gap (parts never joined) | `levels/levelHistory.test.ts:20`, `levels/levels.test.ts:106` | proven |
| Order of high and low inside a 1 s bar (rising: open, low, high, close) | none | missing (C21 survives) |
| Base step ≈ 0.02 % of price, 1/2/5 × 10ⁿ, tick allows | `levels/steps.test.ts:4,13` | proven (C25 survives but is near-equivalent: exact ties) |
| Alignment: median offset, shift rounded, no −0, > 2 % not aligned | `levels/align.test.ts:25-45` | proven (C22) |
| Confirmation: nearest-rank 80th percentile | `levels/align.test.ts:49` | proven (C23) |
| Short holes: total ≤ 5 min | `params.test.ts:4` | proven (C24) |
| No lookahead: a result at t uses nothing after t | `bars/bars.test.ts:40` (bars before now), research `Labeler.test.ts:42` (append) | weak: no property test over seeded streams for core series and ranks |

## packages/exchanges

| Rule | Tests | Verdict |
|---|---|---|
| Consecutive ids: a jump is not next, repeats dropped (Binance, OKX) | `binance/BinanceExchange.test.ts:44`, `okx/OkxExchange.test.ts:102` | proven (E1, E2) |
| Restart continues after the stored trade (`after`) | `binance/...:58,68`, `okx/...:114`, `RecentIds.test.ts:280-328`, `bybit/...:186`, `hyperliquid/...:191` | proven (E2, E6) |
| `loadHole` gives every trade or throws on a missing id | `sequential/loadHole.test.ts:58,73,137` | proven (E3, E5) |
| Archive for closed days, REST for the rest; holes < 30 min via REST | `sequential/loadHole.test.ts:46,88,100` | weak (E4 survives) |
| Futures REST reaches 2 days: older holes from archives | `sequential/loadHole.test.ts:100` | proven |
| First trade id 0 (spot) proves days without archive are empty | `binance/BinanceExchange.test.ts:78` | proven; futures id 1: missing |
| OKX archive days 16:00–16:00 UTC | `sequential/loadHole.test.ts:145-183`, `okx/OkxExchange.test.ts:147` | proven |
| Same trade from stream, REST and archive (size in coins, ms, aggressor) | `binance/rest.test.ts:5,13`, `binance/archive/archive.test.ts`, `okx/trades.test.ts`, `bybit/trades.test.ts:15` | proven (E10, E11, E12) |
| Bybit archive time: 4th decimal dropped | `bybit/archive.test.ts:40-56` | weak (E14 survives) |
| Hyperliquid `B`/`A` aggressor side | `hyperliquid/HyperliquidExchange.test.ts:123` | proven (E13) |
| `kPEPE` is `1000PEPE` | `hyperliquid/tickers.test.ts:5` | proven (E15) |
| Unordered ids: snapshot past the last trade continues as next | `RecentIds.test.ts:108-170`, `bybit/...:143`, `hyperliquid/...:145` | proven (E6) |
| Late trade or snapshot trade never received: reported once via `onMissed` | `RecentIds.test.ts:71,170-271` | proven (E7) |
| `HoleCursor`: ends by id, cut oldest ms, refuses foreign sources | `HoleCursor.test.ts:37-130` | proven (E9); E8 hangs instead of failing |
| Silence 15 s reconnects; pings; restart on handler error | `openSocket.test.ts:49-202` | proven (E16) |
| Retry codes (OKX 500xx, Bybit 10006/10429), 429 holds the limiter | `fetchJson.test.ts:51,63`, `okx/rest.test.ts:75`, `bybit/tickers.test.ts:70` | proven |
| Archives: two at once, 9 days kept, broken file deleted | `archive/readArchive.test.ts` | proven; real 10 ms wait at `:40` is a flaky risk |
| Hyperliquid: listed coins only, one socket, answer timeout restarts | `hyperliquid/HyperliquidExchange.test.ts:219-425` | proven (sampled) |

## apps/service

| Rule | Tests | Verdict |
|---|---|---|
| Volume conservation in levels (every trade counted) | `levels/levels.test.ts:14` | proven (hand sum of trades) |
| Batch equals trade by trade (late start, breaks, restart) | `feed/Feed.test.ts:75,147`, `feed/Feed.textIds.test.ts:136` | proven (one pass as reference) |
| No loss when saving fails | `feed/Feed.test.ts:129,237`, `feed/Feed.failures.test.ts:82` | proven |
| Warm-up 24 h: no ranks or labels | `feed/Feed.test.ts:182`, `feed/MarketRanker.test.ts:8` | weak: the 24 h boundary is not checked |
| Tape keeps series ≥ 90th size percentile | none with an oracle (reference uses the same code) | missing |
| Reversal only for pushed series (`settle`) | none with an oracle | missing |
| Short hole: tried at 0, 30, 90 s, then ranking goes on, no new warm-up | `feed/Feed.failures.test.ts:352,374,435,461,499`, `feed/Feed.test.ts:100` | proven |
| Long hole: permanent after 1 h, ≥ 5 failures and 24 h stored | `feed/Feed.failures.test.ts:132,165,390`, `feed/Feed.test.ts:259` | proven |
| Failure counting: connected, nothing stored, storing not failed | `feed/Feed.failures.test.ts:513-695` | proven |
| Retry slows 30 s doubling to 30 min | `feed/Feed.failures.test.ts:461,540,618` | proven |
| Cut late hole: waits 3 attempts, then new warm-up; filled late keeps ranks | `feed/Feed.textIds.test.ts:237-365` | proven |
| A run is cut once | `feed/Feed.textIds.test.ts:202`, `RecentIds.test.ts:205` | proven |
| `findHole`: oldest first, short and late until 24 h stored | `feed/findHole.test.ts:10-89` | proven |
| Gaps: holes, offline spans after the last trade, never past now | `storage/gapsOf.test.ts`, `feed/Recorder.test.ts:152,172,219`, `levels/levelsView.test.ts:101-187` | proven |
| Levels: unknown after a hole; visits near the end decided after it | `levels/levels.test.ts:30,56,69` | proven |
| Summary: aligned sum, not aligned left out, incomplete adds but never confirms | `levels/levelsView.test.ts:52-143` | proven |
| SQL level rule equals `levelOf` | `storage/Storage.test.ts:138` | proven |
| Common seconds, sampling at most 50 000 | `storage/Storage.test.ts:169-221` | proven |
| One writer: lock | `storage/Storage.test.ts:130` | proven |
| Migrations, read-only workers, newer version refused | `storage/Storage.test.ts:19-95` | proven |
| Batch saved whole or not at all | `storage/Storage.test.ts:119` | proven |
| `close()` saves the rest, nothing after | `feed/Feed.test.ts:147,214` | proven |
| Bar cache equals a fresh read | `levels/BarCache.test.ts:31-181` | proven (sampled) |
| Workers: one job at a time, abandoned skipped, replaced when stopped | `levels/LevelReader.test.ts:88-220` | proven (sampled) |
| Origin and Host guard; listen on 127.0.0.1 | `server/server.test.ts:57,97,212` | proven guard; listen address: missing |
| Layout file: unknown or broken gives none, atomic write | `layout/layout.test.ts:15,46`, `server/server.test.ts:195` | proven; temp dir not removed at `layout.test.ts:47` |
| Marks enter 1 s later, exit after the horizon | `marks/listMarks.test.ts:5` | proven |
| Server tests on fixed port 18377 with real 50 ms waits | `server/server.test.ts:10,216` | flaky risk |

## apps/web

| Rule | Tests | Verdict |
|---|---|---|
| Unknown shown as unknown, not zero | `lib/format.test.ts:30` | proven (W3) |
| Labels off by default | `features/filters/helpers.test.ts:13` | proven (W4) |
| Gaps of the service cut to the period, short ones kept | `features/status/helpers.test.ts:9` | proven (W1) |
| Incomplete columns do not confirm; m counts complete aligned columns | `features/levels/helpers.test.ts:67` | proven (W2) |
| Summary shown as "≥" when incomplete | none (inside a component) | missing |
| Columns on the reference scale; not aligned at own prices | `features/levels/helpers.test.ts:41,59` | proven |
| Steps offered: shared by all shown columns | `features/filters/helpers.test.ts:55` | proven |
| Tape: new rows on top, limit, fixed period not extended | `features/tape/helpers.test.ts:8,20` | proven (W5) |
| Marks mean after fees | `features/marks/helpers.test.ts:4` | proven (W6) |
| Tiling: split, swap, remove, resize, hidden kept | `components/Tiling/helpers.test.ts` | proven (not mutated yet) |
| Default layout, hidden tape back in place, reopened levels above tapes | `features/layout/helpers.test.ts` | proven (not mutated yet) |
| Layout not saved before the service answered; saved 0.5 s after a change | none (inside `useLayout`) | missing |
| Tape pause and waiting count | none (hook) | missing |

## apps/research

| Rule | Tests | Verdict |
|---|---|---|
| Labels at the moment known, warm-up 24 h | `labels/Labeler.test.ts:24,37` | proven (R1) |
| Reverted when half of the move is lost within 1 min | `labels/Labeler.test.ts:24` | proven (R2) |
| Past labels do not change when data is appended | `labels/Labeler.test.ts:42` | proven |
| Entry at first trade ≥ 1 s after known; hole skips the case | `outcomes/outcomes.test.ts:10,24` | proven (R3) |
| Block bootstrap interval | `stats/stats.test.ts:4` | weak: wide bounds, vague name |
| Costs 5 bps per side, baseline by hour of day | none | missing |

## Root rules

| Rule | Tests | Verdict |
|---|---|---|
| Guides name existing paths | `guides.test.ts:22` | proven |
| `core` has no Node API, timers or clock | hook `.claude/hooks/check-core.mjs` only | missing as a test |
| History and live go through the same core code | `feed/Feed.test.ts:75` (indirect) | proven |

## Gaps, ranked by risk

| # | Rule | Risk | Level and approach |
|---|---|---|---|
| 1 | Pushed: efficiency ≥ 80 and effect > 0 | Wrong labels | Unit, `ranking/labelOf.test.ts`: table of `{sizeRank, efficiency, effect}` at 79.9/80/80.1 and effect 0/+0.1; oracle: the spec table |
| 2 | Absorbed: efficiency ≤ 20 | Wrong labels | Same table at 20/20.1 |
| 3 | Labels only at size percentile ≥ 99 | Labels on small series | Same table at 98.9/99 |
| 4 | Size classes 0–90/90–99/99–100, efficiency within the class | Wrong efficiency | Unit, `SeriesRanker.test.ts`: 100 hand-made series, sizes known, a probe at rank 90 and 99 lands in the class whose effects rank it; oracle: direct count per class |
| 5 | Tape keeps series ≥ 90th size percentile, smaller not stored | Missing or extra rows | Unit on `MarketRanker`: 100 entries of increasing size after a full window; oracle: hand rank |
| 6 | Warm-up: no ranks until 24 h of data, ranks from exactly 24 h | Early labels | Unit on `MarketRanker` with `coveredFromTs`: entries at 24 h − 1 ms and 24 h |
| 7 | Retention at 1 min and 5 min, and the 10 s lag bound | Wrong retention | Unit `aftermath` with flat bars at hand-picked seconds; oracle: hand bps |
| 8 | Reversal only within 1 min | Late reversals | Unit `aftermath`: a bar crossing the limit at 59 s and at 61 s |
| 9 | Reversal only for pushed series in `settle` | Reverted on absorbed rows | Scenario: temp storage with one absorbed and one pushed row and bars that revert; oracle: hand |
| 10 | `sizeBin`, `effectBin` | Stored ranks shift | Unit: hand values (e.g. $1, $e, $1000; −100, 0, +0.005 bps) |
| 11 | Reaction exactly at X | Off-by-one in held/broken | Unit `ReactionTracker` with prices giving exactly X bps in binary (e.g. 1024 → 1024 × 1.0025) |
| 12 | Bar tick order (rising: low before high) | Wrong held/broken in history | Unit `levelHistory` with one bar whose order decides the result |
| 13 | No lookahead in core: results for a prefix equal those of the whole stream | Lookahead | Property, seeded: `SeriesBuilder` + `SeriesRanker` + `aftermath` over a prefix vs the full stream |
| 14 | Batch equals trade by trade at core level | Divergence | Property, seeded: `Aggregator`/`SeriesBuilder` fed whole vs split at random points; oracle: the same code fed whole is acceptable only as the property itself, plus a hand total |
| 15 | Archive vs REST choice: holes < 30 min via REST | Slow loads, needless 30 MB downloads | Unit `sequential/loadHole` with fake sources counting `readDay` calls |
| 16 | Bybit archive 4th decimal dropped, not rounded | Trades moved to the next ms, duplicates at joins | Unit `bybit/archive` with `…801.0109` → 801 010 ms |
| 17 | Binance futures first id 1 | History refused or skipped | Unit `BinanceExchange` with fake fetch, futures `isFirst` |
| 18 | `HoleCursor` without the trade after the hole must throw, not loop | Hang of the loader | Unit with a source that ends before `before.ts` (fix the hang found by E8) |
| 19 | Server listens only on 127.0.0.1 | Exposed API | Scenario: `startServer` on port 0, read `address()` |
| 20 | Server tests on a fixed port, real waits | Flaky suite in parallel worktrees | Use port 0 and drive the aborted request by events |
| 21 | X at least one step (spec) | Reactions smaller than a level | Spec/code mismatch: reported, no test until decided |
| 22 | Layout not written before the service answered | Saved layout overwritten | Extract a pure helper from `useLayout`; unit test |
| 23 | Summary "≥" and incomplete names | Partial sums shown as full | Extract the text into `features/levels/helpers.ts`; unit test |
| 24 | Tape pause and waiting count | Display | Extract counting into a helper; unit test |
| 25 | Costs and baseline in research | Wrong conclusions | Unit on `replay.ts` fee and the hour-of-day baseline |
| 26 | Bootstrap interval | Wrong intervals | Unit with blocks whose exact interval is known (constant blocks, two values) |
| 27 | `core` without Node API | Rule drift | Test that greps `packages/core/src` imports and globals |
| 28 | Temp dir of `layout.test.ts` | Leftovers | Remove in `finally` |
| 29 | Real 10 ms waits in `readArchive.test.ts:40`, `bybit/BybitExchange.test.ts:224,235` | Vacuous "nothing happened" checks | Wait on the promise or event instead |
| 30 | Volume per minute equals exchange candles | Data correctness | Recorded fixture of one minute of trades plus its candle, per exchange |

## Mutation log

Each mutation was applied alone, the named tests run, and the file restored. KILLED lists the first failing test.

| Id | File | Mutation | Result |
|---|---|---|---|
| C1 | `core/ranking/labelOf.ts` | `efficiency >= pushedMin` → `>` | SURVIVED |
| C2 | same | `efficiency <= absorbedMax` → `<` | SURVIVED |
| C3 | same | label from size rank 90 instead of 99 | SURVIVED |
| C4 | same | `effectBps > 0` → `>= 0` | SURVIVED |
| C5 | `core/ranking/SeriesRanker.ts` | `sizeRank >= bound` → `>` | SURVIVED |
| C6 | same | efficiency always from class 0 | KILLED: Labeler "labels a large series without a move as absorbed" |
| C7 | `core/ranking/RollingRank.ts` | equal values count whole | KILLED: "matches a direct count" |
| C8 | same | expire `<=` → `<` | KILLED: "matches a direct count" |
| C9 | `core/series/SeriesBuilder.ts` | pause `>` → `>=` | KILLED: "matches a hand-calculated example" |
| C10 | same | `knownTs` without the 50 ms | KILLED: same |
| C11 | `core/series/toBps.ts` | ignore side | KILLED: SeriesBuilder, levelHistory, ReactionTracker |
| C12 | `core/bars/aftermath.ts` | lag limit + 1 s | SURVIVED |
| C13 | same | 5 min retention at 4 min | SURVIVED |
| C14 | same | revert share 0.6 | KILLED: "finds the first second when half of the effect was lost" |
| C15 | same | revert window 2 min | SURVIVED |
| C16 | `core/ranking/bins.ts` | `max(usd, 1)` → `max(usd, 10)` | SURVIVED |
| C17 | `core/levels/levelOf.ts` | drop `+ 1e-9` | KILLED: "puts an edge price into the upper bucket" |
| C18 | `core/levels/VisitDetector.ts` | step away 2 → 3 | KILLED: "counts a new visit only after price moved a step away" |
| C19 | `core/levels/ReactionTracker.ts` | held `>=` → `>` | SURVIVED |
| C20 | same | horizon `>=` → `>` | KILLED: "ends without a reaction at the horizon" |
| C21 | `core/levels/levelHistory.ts` | bars always read as rising | SURVIVED (core and service level tests) |
| C22 | `core/levels/align.ts` | `> 2 %` → `>=` | KILLED: "does not align markets more than 2% of price apart" |
| C23 | same | nearest rank `ceil` → `floor` | KILLED: "takes the nearest-rank percentile" |
| C24 | `core/params.ts` | short `<=` → `<` | KILLED: params, findHole, MarketRanker, levelsView |
| C25 | `core/levels/steps.ts` | tie `>=` → `>` | SURVIVED (near-equivalent: exact ratio ties) |
| E1 | `exchanges/sequential/passNew.ts` | any higher id is next | KILLED: OKX and Binance "marks a jump in ids" |
| E2 | same | repeats `<=` → `<` | KILLED: same, and restarts |
| E3 | `exchanges/sequential/loadHole.ts` | no throw on missing id | KILLED: "refuses data with missing trades" |
| E4 | same | archive even for short holes | SURVIVED |
| E5 | same | `id >= endId` → `>` | KILLED: four loadHole tests |
| E6 | `exchanges/RecentIds.ts` | snapshot with the last trade not connected | KILLED: snapshot tests |
| E7 | same | ignore a lost trade for `isNext` | KILLED: "marks the next trade after an older trade…" |
| E8 | `exchanges/HoleCursor.ts` | never throw when `before` is missing | HANG: loops forever, no test fails |
| E9 | same | ignore `isCut` | KILLED: "starts the history at a time from the latest trades only when they start earlier" |
| E10 | `exchanges/binance/rest.ts` | `m` side inverted | KILLED: "reads the same spot trade from REST and the archive" |
| E11 | `exchanges/binance/archive/parseAggTrades.ts` | keep microseconds | KILLED: same |
| E12 | `exchanges/okx/trades.ts` | contracts not converted | KILLED: all OKX trade tests |
| E13 | `exchanges/hyperliquid/trades.ts` | `B`/`A` inverted | KILLED: "reads trades with the aggressor side" |
| E14 | `exchanges/bybit/archive.ts` | 3 decimals padded instead of 4 | SURVIVED |
| E15 | `exchanges/hyperliquid/tickers.ts` | no `1000` prefix | KILLED: "offers listed perpetuals" |
| E16 | `exchanges/openSocket.ts` | silence 15 s → 30 s | KILLED: "reconnects after 15 s of silence" |
| R1 | `research/labels/Labeler.ts` | no warm-up | KILLED: both label tests |
| R2 | same | reversal at 70 % lost | KILLED: "labels pushed, then reverted" |
| R3 | `research/outcomes/OutcomeTracker.ts` | lag limit × 100 | KILLED: "skips a case with a hole in the data" |
| W1 | `web/features/status/helpers.ts` | keep empty gaps | KILLED: "cuts the gaps of the service to the period" |
| W2 | `web/features/levels/helpers.ts` | incomplete columns not listed | KILLED: "counts only aligned columns without long gaps…" |
| W3 | `web/lib/format.ts` | unknown shown as 0.0 | KILLED: "bps has no sign for zero and a dot for unknown" |
| W4 | `web/features/filters/constants.ts` | labels on by default | KILLED: "keeps valid saved filters" |
| W5 | `web/features/tape/helpers.ts` | add older rows | KILLED: "updates rows in place…" |
| W6 | `web/features/marks/helpers.ts` | no fees | KILLED: "averages only finished marks" |
