# Test matrix

Which rules of `docs/spec.md`, `docs/exchanges.md`, the module guides and `CLAUDE.md` are proven by tests, and how well. Updated by the test engineer; the mutation log at the end is the evidence for the verdicts.

Verdicts:
- **proven**: a test states the rule, has an independent oracle, and fails under a minimal mutation of it;
- **weak**: a test exists but survives a plausible mutation, mirrors the code, or checks only existence;
- **flaky risk**: depends on real time, a fixed port, races or leftovers;
- **missing**: no test.

Mutation ids (`C3`, `S5`...) refer to the log at the end. Paths are relative to the module.

| Module | Proven | Weak | Flaky risk | Missing |
|---|---|---|---|---|
| packages/core | 14 | 6 | 0 | 4 |
| packages/exchanges | 17 | 2 | 0 | 0 |
| apps/service | 25 | 2 | 1 | 2 |
| apps/web | 12 | 0 | 0 | 3 |
| apps/research | 4 | 1 | 0 | 1 |
| Root rules | 2 | 0 | 0 | 1 |

Rows with a mixed verdict count by their main one; their weak part is in the gaps list. Mutations: 87 applied, 66 killed, 19 survived (C25 of them near-equivalent), 1 survived and 1 hung before the test fixes in this branch and are killed now (W12, E8).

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
| `HoleCursor`: ends by id, cut oldest ms, refuses foreign sources | `HoleCursor.test.ts:37-130` | proven (E8 after the fix in this branch, E9) |
| Silence 15 s reconnects; pings; restart on handler error | `openSocket.test.ts:49-202` | proven (E16) |
| Retry codes (OKX 500xx, Bybit 10006/10429), 429 holds the limiter | `fetchJson.test.ts:51,63`, `okx/rest.test.ts:75`, `bybit/tickers.test.ts:70` | proven; number of attempts weak (E17 survives) |
| OKX REST paging by id and by time | `okx/rest.test.ts:31-54` | proven (E20) |
| Archives: two at once, 9 days kept, broken file deleted | `archive/readArchive.test.ts` | proven (E18, E19); the real 10 ms wait at `:40` makes the "not yet" check vacuous on a slow machine |
| Hyperliquid: listed coins only, one socket, answer timeout restarts | `hyperliquid/HyperliquidExchange.test.ts:219-425` | proven (sampled) |

## apps/service

| Rule | Tests | Verdict |
|---|---|---|
| Volume conservation in levels (every trade counted) | `levels/levels.test.ts:14` | proven (hand sum of trades) |
| Batch equals trade by trade (late start, breaks, restart) | `feed/Feed.test.ts:75,147`, `feed/Feed.textIds.test.ts:136` | proven (one pass as reference) |
| No loss when saving fails | `feed/Feed.test.ts:129,237`, `feed/Feed.failures.test.ts:82` | proven |
| Warm-up 24 h: no ranks or labels | `feed/Feed.test.ts:182,259`, `feed/MarketRanker.test.ts:8` | proven (S3, 23 h instead of 24 h); the exact boundary is not checked |
| Tape keeps series ≥ 90th size percentile | none with an oracle (the reference uses the same code) | missing (S1 survives) |
| Reversal only for pushed series (`settle`) | none with an oracle | missing (S2 survives) |
| Short hole: tried at 0, 30, 90 s, then ranking goes on, no new warm-up | `feed/Feed.failures.test.ts:352,374,435,461,499`, `feed/Feed.test.ts:100` | proven (S4) |
| Long hole: permanent after 1 h, ≥ 5 failures and 24 h stored | `feed/Feed.failures.test.ts:132,165,390`, `feed/Feed.test.ts:259` | proven (S5) |
| Failure counting: connected, nothing stored, storing not failed | `feed/Feed.failures.test.ts:513-695` | proven (S6) |
| Retry slows 30 s doubling to 30 min | `feed/Feed.failures.test.ts:461,540,618` | doubling proven; the 30 min cap weak (S7 survives) |
| Cut late hole: waits 3 attempts, then new warm-up; filled late keeps ranks | `feed/Feed.textIds.test.ts:237-365` | proven |
| A run is cut once | `feed/Feed.textIds.test.ts:202`, `RecentIds.test.ts:205` | proven |
| A cut needs both trades inside the live segment, not at its start | `feed/Feed.textIds.test.ts:369` | weak (S8 survives: the first-trade case is not checked) |
| `findHole`: oldest first, short and late until 24 h stored | `feed/findHole.test.ts:10-89` | proven (S23) |
| Gaps: holes, offline spans after the last trade, never past now | `storage/gapsOf.test.ts`, `feed/Recorder.test.ts:152,172,219`, `levels/levelsView.test.ts:101-187` | proven (S10, S11) |
| Levels: unknown after a hole; visits near the end decided after it | `levels/levels.test.ts:30,56,69` | proven (S20, S21) |
| Summary: aligned sum, not aligned left out, incomplete adds but never confirms | `levels/levelsView.test.ts:52-143` | proven (S12, S13) |
| SQL level rule equals `levelOf` | `storage/Storage.test.ts:138` | proven (S14) |
| Common seconds, sampling at most 50 000 | `storage/Storage.test.ts:169-221` | proven |
| One writer: lock | `storage/Storage.test.ts:130` | proven (S15), but a failure is hidden by EPERM in the cleanup |
| Migrations, read-only workers, newer version refused | `storage/Storage.test.ts:19-95` | proven (S24, same EPERM masking) |
| Batch saved whole or not at all | `storage/Storage.test.ts:119` | proven |
| `close()` saves the rest, nothing after | `feed/Feed.test.ts:147,214` | proven (S9) |
| A restarted stream starts after the last stored trade | `feed/Recorder.test.ts:136` | proven (S26) |
| Bar cache equals a fresh read | `levels/BarCache.test.ts:31-181` | proven (sampled) |
| Workers: one job at a time, abandoned skipped, replaced when stopped | `levels/LevelReader.test.ts:88-220` | proven (S25) |
| Origin and Host guard; listen on 127.0.0.1 | `server/server.test.ts:57,97,212` | proven guard (S16, S17); listen address: missing |
| Layout file: unknown or broken gives none, atomic write | `layout/layout.test.ts:15,46`, `server/server.test.ts:195` | proven (S18, S19); temp dir now removed |
| Marks enter 1 s later, exit after the horizon | `marks/listMarks.test.ts:5` | proven (S22) |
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
| Market search: recorded first, at most 50 | `features/markets/helpers.test.ts:74` | proven (W9) |
| Stores notify only on a new value | `hooks/createStore.test.ts:4` | proven (W10) |
| Steps offered: shared by all shown columns | `features/filters/helpers.test.ts:55` | proven (W8) |
| Tape: new rows on top, limit, fixed period not extended | `features/tape/helpers.test.ts:8,20` | proven (W5) |
| Marks mean after fees | `features/marks/helpers.test.ts:4` | proven (W6) |
| Tiling: split, swap, remove, resize, hidden kept | `components/Tiling/helpers.test.ts` | proven (W7) |
| Default layout, hidden tape back in place, reopened levels above tapes | `features/layout/helpers.test.ts` | proven (W11, W13; W12 after the fix in this branch) |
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
| 4 | Size classes 0–90/90–99/99–100, efficiency within the class | Wrong efficiency | Unit, `SeriesRanker.test.ts`: hand-made series of known sizes, probes at rank 90 and 99 ranked against their class only; oracle: direct count per class |
| 5 | Tape keeps series ≥ 90th size percentile, smaller not stored | Missing or extra rows | Unit on `MarketRanker` after a full window: 100 entries of known sizes; oracle: hand rank |
| 6 | Reversal only for pushed series in `settle` | Reverted on absorbed rows | Scenario: `:memory:` storage, one absorbed and one pushed row, bars that revert; oracle: hand |
| 7 | Retention at 1 min and 5 min, and the 10 s lag bound | Wrong retention | Unit `aftermath` with flat bars at chosen seconds; oracle: hand bps |
| 8 | Reversal only within 1 min | Late reversals | Unit `aftermath`: a bar crossing the limit at 59 s and at 61 s |
| 9 | `sizeBin`, `effectBin` | Stored ranks shift | Unit: hand values ($1, $e, $1000; −100, 0, +0.005 bps) |
| 10 | Reaction exactly at X | Off-by-one in held/broken | Unit `ReactionTracker` with prices exact in binary (1024 and 1024 × 1.0025 for 25 bps) |
| 11 | Bar tick order (rising: low before high) | Wrong held/broken in history | Unit `levelHistory`: one bar whose order decides held vs broken |
| 12 | No lookahead in core: results for a prefix equal those of the whole stream | Lookahead | Property, seeded `random`: `SeriesBuilder` + `SeriesRanker` + `aftermath` on prefixes vs the whole |
| 13 | Batch equals trade by trade at core level | Divergence | Property, seeded: `Aggregator` and `SeriesBuilder` fed whole vs split at random points, plus a hand volume total |
| 14 | Warm-up boundary: unranked before exactly 24 h, ranked from it | Early or missing labels | Unit `MarketRanker` with `coveredFromTs`: entries at 24 h − 1 ms and 24 h |
| 15 | A cut is refused when the trade after it starts the live segment | Hole loaded twice, doubled volume | Scenario in `Feed.textIds.test.ts`: `cut(after, before)` with `before` the segment's first trade; oracle: segments unchanged |
| 16 | Bybit archive time: 4th decimal dropped, not padded to 3 | Trades in the wrong ms, duplicates at joins | Unit `bybit/archive`: `1797724801.0109` → `1797724801010` |
| 17 | Archive vs REST: holes under 30 min via REST | 30–90 MB downloads per short hole | Unit `sequential/loadHole` with fake sources counting `readDay` calls |
| 18 | Binance futures first id 1 proves the start | History refused | Unit `BinanceExchange` (usdm) with a fake fetch |
| 19 | Retry delay capped at 30 min | Holes tried too rarely | Scenario in `Feed.failures.test.ts`: 8 failures, next attempt at exactly 30 min |
| 20 | `fetchJson` gives up after 5 attempts | Endless or too few retries | Unit with fake timers: count calls |
| 21 | Server listens only on 127.0.0.1 | Exposed API | Scenario: `startServer`, read `server.address().address` |
| 22 | Server tests on fixed port 18377 with real 50 ms waits | Flaky across worktrees | Free port from the OS passed to the guard; wait on the request's close event |
| 23 | `Storage.test.ts` cleanup hides failures with EPERM | Failures masked, temp dirs left | Close every handle in `finally` before `rmSync` |
| 24 | Layout not written before the service answered; saved 0.5 s after a change | Saved layout overwritten | Extract a pure helper from `useLayout`; unit test with fake timers |
| 25 | Summary "≥" and the names of incomplete exchanges | Partial sums shown as full | Extract the text into `features/levels/helpers.ts`; unit test |
| 26 | Costs (5 bps per side) and the hour-of-day baseline in research | Wrong conclusions | Unit on `replay.ts` and the baseline with a hand example |
| 27 | Bootstrap interval | Wrong intervals | Unit with blocks whose interval is known (all equal; two values) |
| 28 | `core` without Node API, timers or clock | Rule drift | Test that scans `packages/core/src` for `node:` imports, `Date`, `setTimeout` |
| 29 | "Nothing yet" checks after real 10 ms waits (`readArchive.test.ts:40`, `bybit/BybitExchange.test.ts:224,235`) | Vacuous on a slow machine | Await the pending promise or flush microtasks explicitly |
| 30 | Minute volumes equal exchange candles | Data correctness | Recorded fixture of one minute of trades and its candle, per exchange |

## Findings

- **Spec and code disagree:** the spec says the reaction size X is at least one step, but the interface offers 10–80 bps for every step and `levelRows` uses X as given. On BTC at $90 000 the largest step ($200) is 22 bps, so X = 10 or 20 bps is smaller than a step. Not encoded in a test until decided.
- **E8:** with `HoleCursor` no longer throwing when the trade after the hole is missing, `HoleCursor.test.ts` looped forever instead of failing. Fixed in this branch: `fill` stops after 5 sources.
- **Storage.test.ts:** when an assertion fails, `rmSync` of the temp dir throws EPERM on the still-open database and the report shows that instead of the assertion (S15, S24).
- **Temp leftovers:** 8 `tapelog-*` and 15 `tapelog-layout-*` folders in the system temp dir came from earlier runs; `layout.test.ts` now removes its own.
- **Feed reference tests** (`Feed.test.ts:75,100`, `Feed.textIds.test.ts:136`) compare with one pass of the same core code: right for "batch equals trade by trade", but they cannot catch a wrong rule in that code (S1, S2 survive). They also allow 1 % of series and 3 rows to differ, as explained in their comments.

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
| E8 | `exchanges/HoleCursor.ts` | never throw when `before` is missing | HANG before the fix; KILLED after it: "refuses a list of the latest trades without the trade after the hole" |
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
| S1 | `service/feed/MarketRanker.ts` | tape from the 80th percentile | SURVIVED |
| S2 | `service/feed/settle.ts` | reversal for every label | SURVIVED |
| S3 | `service/feed/MarketRanker.ts` | warm-up 23 h | KILLED: "fills the holes it can and ranks again 24 h after one it cannot fill" |
| S4 | `service/feed/Feed.ts` | short hole passed after 2 failures | KILLED: "waits for a short hole for attempts at 0, 30 and 90 s…" and 3 more |
| S5 | same | give up after 4 failures | KILLED: "counts an attempt once even when settling fails after loading" |
| S6 | same | count a failure after some trades were stored | KILLED: "does not count a failure to store, nor one after some trades were stored" |
| S7 | same | retry cap 60 min | SURVIVED |
| S8 | same | cut allowed at the first trade of the segment | SURVIVED |
| S9 | same | `close()` without the final commit | KILLED: "continues the stored segment after a restart whose first trade is next" |
| S10 | `service/storage/gapsOf.ts` | offline spans before the last trade | KILLED: gapsOf, Recorder, levelsView |
| S11 | same | gaps reach past now | KILLED: gapsOf, levelsView |
| S12 | `service/levels/levelsView.ts` | incomplete columns confirm | KILLED: "does not let a market with a gap over 5 min in the period confirm" |
| S13 | same | unaligned columns summed | KILLED: "keeps markets that cannot be aligned out of the summary" |
| S14 | `service/storage/SeriesStore.ts` | SQL level without `+ 1e-9` | KILLED: "finds series exactly on the edge of a level" |
| S15 | `service/storage/lockDatabase.ts` | no exclusive lock | KILLED: "lets only one process use a database" (reported as EPERM) |
| S16 | `service/server/createGuard.ts` | changes without Origin | KILLED: "lets in only its own pages", "keeps the layout of the windows" |
| S17 | same | any Host | KILLED: "lets in only its own pages" |
| S18 | `service/layout/parseLayout.ts` | size 0 accepted | KILLED: "accepts only layouts of the known shape" |
| S19 | same | any version | KILLED: layout and server tests |
| S20 | `service/levels/levelRows.ts` | visits after the period counted | KILLED: "decides visits near the end of a past period…" |
| S21 | `service/levels/levelDetail.ts` | no `unknown` after a hole | KILLED: "does not judge visits by prices after a hole" |
| S22 | `service/marks/listMarks.ts` | entry without the 1 s delay | KILLED: "a mark enters one second later…" |
| S23 | `service/feed/findHole.ts` | retry until > 24 h | KILLED: two findHole tests |
| S24 | `service/storage/Database.ts` | newer versions accepted | KILLED: "refuses a database of a newer version" (reported as EPERM) |
| S25 | `service/levels/LevelReader.ts` | abandoned queries run | KILLED: "sends a worker one job at a time and skips the queries abandoned…" |
| S26 | `service/feed/Recorder.ts` | stream without `after` | KILLED: "starts a stream after the last stored trade of its market" |
| E17 | `exchanges/fetchJson.ts` | 4 attempts | SURVIVED |
| E18 | `exchanges/archive/readArchive.ts` | 3 archives at once | KILLED: "downloads or reads at most two archives at once" |
| E19 | same | 8 days kept | KILLED: "deletes archives of days before the 9 days…" |
| E20 | `exchanges/okx/rest.ts` | `after` one id too far | KILLED: four OKX REST tests |
| W7 | `web/components/Tiling/helpers.ts` | splitter without the lower limit | KILLED: "moves a splitter within the limits of its two windows" |
| W8 | `web/features/filters/helpers.ts` | steps of any market | KILLED: "offers the steps all shown markets have" |
| W9 | `web/features/markets/helpers.ts` | 51 options | KILLED: "finds coins… at most 50" |
| W10 | `web/hooks/createStore.ts` | notify unchanged values | KILLED: "tells its listeners about new values only" |
| W11 | `web/features/layout/helpers.ts` | reopened levels above shown tapes only | KILLED: "puts reopened levels above hidden tapes too" |
| W12 | same | new tape never right of the one before | SURVIVED, KILLED after the fix: "puts a new tape beside the tapes in the order of the columns" |
| W13 | same | closed windows reopened | KILLED: three arrange tests |
