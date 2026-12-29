# Test matrix

Which rules of `docs/spec.md`, `docs/exchanges.md`, the module guides and `CLAUDE.md` are proven by tests, and how well. Updated by the test engineer; the mutation log at the end is the evidence for the verdicts.

Verdicts:
- **proven**: a test states the rule, has an independent oracle, and fails under a minimal mutation of it;
- **weak**: a test exists but survives a plausible mutation, mirrors the code, or checks only existence;
- **flaky risk**: depends on real time, a fixed port, races or leftovers;
- **missing**: no test.

Mutation ids (`C3`, `S5`...) refer to the log at the end. Paths are relative to the module. A row marked "mutations pending" has a test that states the rule with an independent oracle, but has not yet been through the mutation log.

| Module | Proven | Weak | Flaky risk | Missing |
|---|---|---|---|---|
| packages/core | 28 | 0 | 0 | 0 |
| packages/exchanges | 27 | 0 | 0 | 0 |
| packages/engine | 65 | 0 | 0 | 1 |
| apps/service | 22 | 0 | 0 | 0 |
| apps/web | 56 | 0 | 0 | 1 |
| apps/research | 7 | 0 | 0 | 0 |
| Root rules | 3 | 0 | 0 | 0 |
| browser-test | 26 | 0 | 0 | 0 |

Phase 1 (`stage-4`): 74 proven, 11 weak, 1 flaky risk and 11 missing, with 19 of 87 mutants surviving. On the integrated branch, the mutants that survived in phase 1 and one or more for every test added in phase 2 ran again: 70 mutants, 65 killed by the tests they target, 5 surviving: C25, DL5 and FD3 equivalent (see below), S31b and S32 open. A proven row can still have a narrower open part; those are listed under "Open items".

## packages/core

| Rule | Tests | Verdict |
|---|---|---|
| Series: same side, pauses ≤ 50 ms, known 50 ms after last trade | `series/SeriesBuilder.test.ts:14` | proven (C9, C10) |
| Effect in bps from price before to last price, signed by side | `series/SeriesBuilder.test.ts:14`, `levels/levels.test.ts:38` | proven (C11) |
| First trade starts a series only with a known price before it | `series/SeriesBuilder.test.ts:43` | proven |
| Percentile: equal values count half, window of the past 24 h | `ranking/RollingRank.test.ts:7` (seeded, direct count) | proven (C7, C8) |
| A value beyond the first or last bin counts in that bin (effects beyond ±100 bps) | `ranking/RollingRank.test.ts:24,41` | proven (C38–C40) |
| Size classes 0–90, 90–99, 99–100; efficiency ranked within the class | `ranking/SeriesRanker.test.ts:24,29,34` | proven (C5, C6) |
| Pushed: efficiency ≥ 80 and effect > 0 | `ranking/labelOf.test.ts:11,17` | proven (C1, C4) |
| Absorbed: efficiency ≤ 20 | `ranking/labelOf.test.ts:23` | proven (C2) |
| Labels only at size percentile ≥ 99 | `ranking/labelOf.test.ts:30` | proven (C3) |
| Class bounds and label thresholds are the given parameters, not the defaults | `ranking/SeriesRanker.test.ts:44`, `ranking/labelOf.test.ts:37` | proven (C41–C45) |
| `sizeBin`, `effectBin` (stored ranks depend on them) | `ranking/bins.test.ts:6,13,20,28`, `ranking/SeriesRanker.test.ts:60` | proven (C16, C46) |
| Retention at 10 s, 1 min, 5 min; unknown before its time | `bars/bars.test.ts:56,72` | proven (C13) |
| Retention unknown without a bar in the 10 s before | `bars/bars.test.ts:86` (exactly 10 s and 1 ms more) | proven (C12) |
| Reverted: lost ≥ 50 % of a positive effect, sell side from the high | `bars/bars.test.ts:64,99` | proven (C14) |
| Reverted only within 1 min | `bars/bars.test.ts:93` | proven (C15) |
| Bars and minute × level cells | `bars/bars.test.ts:20` | proven |
| Level bucket, edge price goes up | `levels/levels.test.ts:26` | proven (C17) |
| New visit only after a move of one step away | `levels/levels.test.ts:15` | proven (C18) |
| Held/broken: which X comes first, a move of exactly X counts; none at the horizon | `levels/levels.test.ts:38,50,74,110` | proven (C19, C20) |
| X never less than one step at the entry price, both directions; exactly one step counts whatever the rounding, also when X equals the step | `levels/levels.test.ts:132,156,176,191`, `levels/levelHistory.test.ts:44,56` | proven (C30–C37) |
| Unknown result after a data gap (parts never joined) | `levels/levelHistory.test.ts:66`, `levels/levels.test.ts:207` | proven |
| Order of high and low inside a 1 s bar (rising: open, low, high, close) | `levels/levelHistory.test.ts:29` | proven (C21) |
| Base step ≈ 0.02 % of price, 1/2/5 × 10ⁿ, tick allows | `levels/steps.test.ts:4,13` | proven (C25 equivalent, see below) |
| Alignment: median offset, shift rounded, no −0, > 2 % not aligned | `levels/align.test.ts:26-44` | proven (C22) |
| Confirmation: nearest-rank 80th percentile | `levels/align.test.ts:52` | proven (C23) |
| Short holes: total ≤ 5 min | `params.test.ts:4` | proven (C24) |
| Batch equals trade by trade; volume conserved (bars, cells, series) | `properties.test.ts:41,100,120,136,157` (seeds 1–3) | proven (C26–C29) |
| No lookahead: series, ranks, labels and aftermath at t ignore trades after t | `properties.test.ts:197` (seeds 1–3) | proven (LA1–LA4) |

## packages/exchanges

| Rule | Tests | Verdict |
|---|---|---|
| Consecutive ids: a jump is not next, repeats dropped (Binance, OKX) | `binance/BinanceExchange.test.ts:52`, `okx/OkxExchange.test.ts:119` | proven (E1, E2) |
| Restart continues after the stored trade (`after`) | `binance/...:66,76`, `okx/...:131`, `RecentIds.test.ts:303-351`, `bybit/BybitExchange.test.ts:226`, `hyperliquid/...:219` | proven (E2, E6) |
| `loadHole` gives every trade, from REST alone, or throws on a missing id | `sequential/loadHole.test.ts:40,46,55`, `binance/loadHole.test.ts:16`, `okx/OkxExchange.test.ts:160` | proven (E3, E5, SQ1–SQ4) |
| Same trade from stream and REST, on Binance from the archive too (size in coins, ms, aggressor) | `binance/rest.test.ts:5`, `binance/archive/archive.test.ts`, `okx/trades.test.ts:17`, `bybit/trades.test.ts:16` | proven (E10, E12, US12) |
| A recorded minute of trades sums to the exchange's own 1-minute candle | `binance/minute.test.ts:33,44`, `okx/minute.test.ts:47`, `bybit/minute.test.ts:18`, `hyperliquid/minute.test.ts:25` | proven (E22–E25) |
| A limit of the exchange is told from a failure by its type (`HistoryLimit`): Bybit trades beyond the latest 1000, Hyperliquid trades beyond the last 10, but not a list that is empty, ends before the hole does, or reaches back past its start without the trade there | `bybit/loadHole.test.ts:56,74,85,103,110`, `hyperliquid/HyperliquidExchange.test.ts:493-566` | proven (BY10–BY14, HL1–HL7, TH4) |
| Hyperliquid `B`/`A` aggressor side | `hyperliquid/HyperliquidExchange.test.ts:147` | proven (E13) |
| `kPEPE` is `1000PEPE` | `hyperliquid/tickers.test.ts:5` | proven (E15) |
| Unordered ids: snapshot past the last trade continues as next | `RecentIds.test.ts:119-181`, `bybit/...:183`, `hyperliquid/...:169` | proven (E6) |
| Late trade or snapshot trade never received: reported once via `onMissed` | `RecentIds.test.ts:73,181-294`, `bybit/...:196` | proven (E7) |
| Hole from a list of latest trades: ends by id, throws without the trade after it, or without the one before it when the oldest trade is older than that | `tradesOfHole.test.ts:18-51` | proven (E8, TH1–TH6) |
| Silence 15 s reconnects; pings; restart on handler error | `openSocket.test.ts:58-201` | proven (E16) |
| An outage is logged at its start with the reason and at its end with its length since the last message, sleep of the PC included; retries and a close on purpose are not | `openSocket.test.ts:229-343` | proven (OS1–OS12) |
| Retry codes (OKX 500xx, Bybit 10006/10429), 429 holds the limiter; 5 attempts 2/4/8/16 s apart | `fetchJson.test.ts:37,51,62,76,99`, `okx/rest.test.ts:76`, `bybit/tickers.test.ts:130` | proven (E17, DL5) |
| OKX REST paging by id | `okx/rest.test.ts:38,46` | proven (E20) |
| Archives: two at once, a broken file deleted, one that cannot be read from the disk kept | `archive/readArchive.test.ts:36,83,98,122` (promise reactions drained, no real waits) | proven (E18, E26–E28) |
| Archive download: stall restarts, 4 attempts, part file removed, checksum | `archive/downloadFile.test.ts:49-223` | proven (DL1–DL4, DL6, DL7) |
| Zip rows in batches that never cut a row; a zip of several files refused | `archive/unzipRows.test.ts:23,39` | proven (UZ1, UZ2) |
| A zip whose data lies past its end is damaged, not empty: reading fails and the archive goes; an empty file is a day without trades | `binance/archive/readArchiveDay.test.ts:44,60` | proven (UZ3–UZ5) |
| A file that does not unpack says why | `archive/unzipRows.test.ts:46` | proven (UP1) |
| No archive stays open after its reader stopped early or failed, or after it did not unpack | `archive/unpack.test.ts:73,82,93` (descriptors of a real file, counted by its inode) | proven (UP2) |
| An archive read in parts gives every byte in order | `archive/unpack.test.ts:60` | proven (UP4, UP5) |
| Hyperliquid: listed coins only, one socket, answer timeout restarts | `hyperliquid/HyperliquidExchange.test.ts:247-463` | proven (sampled) |
| Binance futures tell crypto from stocks, indices and commodities by the underlying (`isCrypto`), unknown where the exchange does not name it | `binance/tickers.test.ts:82` | proven (CT72) |
| A multiplier that Bybit puts after the name of the coin (`SHIB1000`) is put in front | `bybit/tickers.test.ts:67` | proven (CT71) |
| USD-M tickers quoted in dollars are offered with their turnover, the next quarter too | `binance/tickers.test.ts:9,57` | proven (CT73, CT74) |
| A price, turnover or tick size that is missing, empty or, for a price, 0 is unknown, not zero, and its ticker stays listed | `binance/tickers.test.ts:9,104`, `okx/tickers.test.ts:39`, `bybit/tickers.test.ts:90`, `hyperliquid/tickers.test.ts:51` | proven (CT89–CT91, CT93–CT95) |

## packages/engine

| Rule | Tests | Verdict |
|---|---|---|
| Volume conservation in levels (every trade counted) | `levels/levels.test.ts:14` | proven (hand sum of trades) |
| Batch equals trade by trade (breaks, restart) | `feed/Feed.test.ts:74,213`, `feed/Feed.textIds.test.ts:137` | proven (FD1, FD4; one pass as reference) |
| No loss when saving fails | `feed/Feed.test.ts:195,317`, `feed/Feed.recovery.test.ts:37` | proven |
| Warm-up 24 h: unranked 1 ms before, ranked at exactly 24 h | `feed/MarketRanker.test.ts:15,117,124,129`, `feed/Feed.test.ts:103,343` | proven (S3, S3b) |
| Tape keeps series ≥ 90th size percentile | `feed/MarketRanker.test.ts:55,64` (hand-counted window) | proven (S1) |
| Labels in the feed: size class and the 99th percentile | `feed/MarketRanker.test.ts:86,93,104` | proven (S3b, C3 through core) |
| Reversal only for pushed series; retention filled in as known (`settle`) | `feed/settle.test.ts:60,70` | proven (S2) |
| Short hole: tried at 0, 30, 90 s, then ranking goes on, no new warm-up | `feed/Feed.waiting.test.ts:31,138,165`, `feed/Feed.test.ts:158` | proven (S4, FH5–FH7) |
| Holes: none before the first segment, none over 1 h, exactly 1 h tried, given up 24 h after their end by the clock | `feed/findHole.test.ts:19,27,76`, `feed/Feed.test.ts:103,133`, `feed/Feed.lateFill.test.ts:103` | proven (FH1–FH4, S23) |
| Failure counting: connected, nothing stored, storing not failed | `feed/Feed.retries.test.ts:71,102,199` | proven (S6) |
| Retry slows 30 s doubling to 30 min and no further | `feed/Feed.waiting.test.ts:165`, `feed/Feed.retries.test.ts:132` | proven (S7, FH6, FH7) |
| A hole of over 5 min: ranking waits for 3 counted failures while connected, then a new warm-up; filled later, passed series keep their missing ranks | `feed/Feed.waiting.test.ts:52,98`, `feed/Feed.recovery.test.ts:119,141,181` | proven (S5, FH5, FH8, FH9) |
| A limit of the exchange makes its hole permanent at once: one attempt, one line without a stack, no error in the status, ranking goes on, other holes are tried; failures keep their stack | `feed/Feed.limits.test.ts:48,71,80`, `feed/Feed.logging.test.ts:68,89` | proven (LL1, LL2, LL4, LL7–LL9) |
| Cut late hole: waits 3 attempts, then new warm-up; filled late keeps ranks | `feed/Feed.textIds.test.ts:344-363` | proven |
| A short hole filled late is ranked against its full 24 h (`RANK_KEEP_MS`) | `feed/Feed.lateFill.test.ts:73` | proven (S31, S31c); its last 2 h open (S31b, S31d, S31e) |
| A run is cut once | `feed/Feed.textIds.test.ts:200`, `packages/exchanges/src/RecentIds.test.ts:226` | proven |
| A cut needs both trades inside the live segment, never at its first trade | `feed/Feed.textIds.test.ts:379,400` | proven (S8) |
| A cleaning that deletes the segment before a hole during its load ends the load quietly, nothing more of it is written | `feed/Feed.recovery.test.ts:274` (before the first batch, between two, at the end; the exchange goes on, ends or fails) | proven (GO1–GO4) |
| A cleaning changes nothing from the kept time on (bars, volumes, series, rank entries) and leaves nothing before it, also series beside which no bar or rank entry is left; the time is rounded down to a minute | `storage/cleanBefore.test.ts:58,162,195` | proven (CL1–CL5, CL29, CL30) |
| A cleaning stopped after any portion and started again ends as an uninterrupted one | `storage/cleanBefore.test.ts:77` (every portion of 36) | proven (CL6) |
| Segments before the kept time go, the one across it is cut, the last one is only shortened and then extended; other markets stay | `storage/cleanBefore.test.ts:104-151` | proven (CL7–CL11) |
| The rank entries of a stopped ticker go too, an hour in a portion, even when it has no other rows left; those from the time on and of other markets stay | `storage/cleanBefore.test.ts:173` (stopped after every portion of 4) | proven (CL25–CL28) |
| Bars kept between queries are not read again after a cleaning, but after a join of the first two segments | `levels/BarCache.test.ts:154,178` | proven (CL12–CL14) |
| 7 days and 1 hour by the clock are kept of recorded and stopped tickers; cleaned at the start and every hour, also after the clock is set back | `feed/Cleaner.test.ts:68,82,96,116`, `feed/Recorder.test.ts:513,529` | proven (CL15–CL18, CL31, CL32) |
| Live trades are let in between two portions and all stored | `feed/Cleaner.test.ts:128` | proven (CL19) |
| A cleaning that fails for a ticker is logged with its name, goes on with the next and is tried again an hour later; nothing after close | `feed/Cleaner.test.ts:164,324`, `feed/Recorder.test.ts:546` | proven (CL20–CL22) |
| A ticker silent for 8 days goes on in its cleaned segment, also after a restart: every trade once | `feed/Recorder.test.ts:451,486` | proven (CL8, CL23, CL24) |
| The time before the data is not a gap, but counts as missing volume; a period without any recording is told from one without trades | `storage/gapsOf.test.ts:90`, `levels/levelsView.test.ts:254,274,285` | proven (G1–G4) |
| Gaps: holes, offline spans after the last trade, never past now | `storage/gapsOf.test.ts:15`, `feed/Recorder.test.ts:289,309,355`, `levels/levelsView.test.ts:144-237` | proven (S10, S11) |
| Levels: unknown after a hole; visits near the end decided after it | `levels/levels.test.ts:36,75,94` | proven (S20, S21) |
| Summary: aligned sum, not aligned left out, incomplete adds but never confirms | `levels/levelsView.test.ts:70-194` | proven (S12, S13) |
| SQL level rule equals `levelOf` | `storage/Storage.test.ts:432` | proven (S14) |
| Common seconds, sampling at most 50 000 evenly by count | `storage/Storage.test.ts:475-534` | proven |
| Migrations; a failed step keeps the old version, a newer one is refused, a read-only database stays as it is | `storage/Storage.test.ts:7-362` | proven (S24, S35, S36) |
| Batch saved whole or not at all; save extends the given segment | `storage/Storage.test.ts:400,419` | proven |
| `close()` saves the rest, nothing after | `feed/Feed.test.ts:213,252` | proven (S9, FD1) |
| A restarted stream starts after the last stored trade | `feed/Recorder.test.ts:273,486` | proven (S26, CL24) |
| Bar cache equals a fresh read | `levels/BarCache.test.ts:41-254` | proven (sampled) |
| Marks enter 1 s later, exit after the horizon, each at the first price of its second; a price at most 10 s after the needed time counts, for the entry and the exit, else the move is unknown; the 10 s count from the needed time itself, not from the next whole second | `marks/listMarks.test.ts:5,34,50,68` | proven (S22, MK21, MK29–MK31, MK41, MK42, MK51) |
| Results of marks with three known moves are kept from exactly 27 h after the mark, and never calculated again, also when their prices are deleted or come later; all that are due or none; until then calculated at every look, so a hole filled before counts | `marks/keepResults.test.ts:30-98`, `marks/listMarks.test.ts:20` | proven (MK15–MK22, MK37, MK38, MK46) |
| A result with an unknown move stays open after 27 h, also through a cleaning with the clock 2 days ahead, and is kept as unknown by the first cleaning whose limit is at the mark or after it, before its prices go | `marks/keepResults.test.ts:50,98`, `feed/Cleaner.test.ts:283,300` | proven (MK43–MK45, MK47, MK49, MK50) |
| A cleaning keeps the results before it deletes the prices, by the clock at which it began; when that fails for a ticker, its prices stay, it is logged with its name, the next ticker is cleaned and it is tried again an hour later, not sooner; nothing after close | `feed/Cleaner.test.ts:190,242,269,324` | proven (MK23–MK26, MK32–MK36, MK39, MK40, MK48) |
| The marks of a version 4 database stay, their results not kept yet | `storage/Storage.test.ts:76` | proven (MK27) |
| Statistics of marks: mean after 10 bps, share above zero (zero is not, whatever the rounding), unknown moves not counted, unknown with nothing to count | `marks/marksView.test.ts:33,58` | proven (MK1–MK5, MK9) |
| All tickers: every mark once, also of a ticker not recorded, which does not count for the ticker shown | `marks/marksView.test.ts:40,51` | proven (MK6–MK8) |
| Timers and live trades get their turn while a hole is loaded, ranked and settled | `feed/Feed.test.ts:270` | proven (T1–T3) |
| `settle` reads bars from 11 s before the first series (`LEAD_MS`) | none | missing (S32 survives) |
| A converted ticker: every trade, live and of holes, has its price times the scale and its size divided by it, the dollars the same; a limit of the history passes unchanged | `feed/inUnit.test.ts:39-115`, `feed/Recorder.test.ts:386` | proven (CT1–CT6) |
| A ticker is recorded in one unit at a time, the old one stopped before the new one starts; a failed start stays stopped; the unit holds after a restart and is named in the log | `feed/Recorder.test.ts:95,140,386`, `feed/Feed.logging.test.ts:108` | proven (CT7–CT10, CT13) |
| A list of tickers is kept 10 min, but an empty one is asked for again | `feed/Recorder.test.ts:230` | proven (CT11, CT12) |
| A ticker in two units is stored apart, each with its id and base step | `storage/Storage.test.ts:280` | proven (CT14, CT15) |
| Migration 6 keeps every ticker of a version 5 database with its data, in the unit of its exchange; migration 7 stops the USD-M tickers outside Binance; no row of any table is lost | `storage/Storage.test.ts:87,128,167` | proven (CT16–CT20) |
| The chosen coins are replaced whole or not at all, a count of zero told from none | `storage/Storage.test.ts:255,270` | proven (CT22, CT24) |
| The rule: in at the upper limit, out after 72 h of counted time below the lower one (exactly the limit is not below), a break over 2 h or a clock set back counts nothing, one check at the limit ends the count, a coin Binance no longer lists has zero; only crypto, its tickers added up; kept over a restart | `coins/nextCoins.test.ts:17-109`, `coins/CoinChooser.test.ts:327` | proven (CT23, CT25–CT34, CT41, CT42) |
| Matching: a multiplier and a coin make the name; a ticker elsewhere starts only at a price at most 1.5 times from that of Binance's most traded one, never of a stock of its name, one recorded is not stopped by it, one of two units takes the ticker; one that its exchange counts in another unit from now on is stored apart | `coins/matchCoin.test.ts:5-46`, `coins/CoinChooser.test.ts:147,157,169,181,192,232,270,292,602,630` | proven (CT35–CT40, CT43–CT49, CT70, CT124, US54, US55) |
| Every chosen coin is recorded with all its tickers in the unit of Binance, other tickers stop, those of an exchange that is not connected stay; a delisted ticker stops and returns | `coins/CoinChooser.test.ts:117,307,479,583,618` | proven (CT63–CT65, CT67) |
| A check an hour, after a failure in 5 min; a list that fails or is empty changes nothing on its exchange, and the error is shown until a check succeeds; one at a time; a ticker that cannot start is named and the others start; live trades get in between, nothing after a close | `coins/CoinChooser.test.ts:363,395,412,442,495,528,548,563,696` | proven (CT50–CT62) |
| A failed check names the cause of a network error, by its code when the cause has no text | `coins/CoinChooser.test.ts:457` | proven (US51–US53) |
| The turnover of a stored coin is unknown before the first check after a start | `coins/CoinChooser.test.ts:652` | proven (CT68) |
| The coins tell the time of the last check in which nothing failed since the start of the service, none before; a failing exchange does not move it, and the count of the days goes on | `coins/CoinChooser.test.ts:673` | proven (CT69) |
| A ticker listed without a price is no delisted one: what is recorded goes on, nothing starts without a price or tick size of its own or a price of Binance, a chosen coin's one is an error and is checked again after 5 min, that of another coin is none, and no ticker of it starts; a list without any price changes nothing (through the real `toTickers` of all four exchanges) | `coins/CoinChooser.test.ts:791,852,868,884,910,930,944` | proven (CT103–CT109, CT111–CT121) |
| While the turnover of a chosen coin is not known whole and the known part is below the lower limit, its count neither grows nor ends and no turnover is shown; a known part at a limit decides | `coins/nextCoins.test.ts:122,140,156`, `coins/CoinChooser.test.ts:826` | proven (CT96–CT102, CT110) |
| No ticker moves to another unit of its coin on an unknown price, tick size or turnover; one that its exchange counts in another unit stops even without a price | `coins/CoinChooser.test.ts:959,992` | proven (CT122, CT123) |
| A ticker without a price is not offered; a list without any price is asked for again | `feed/Recorder.test.ts:254` | proven (CT124, CT126) |
| Migration 8 stops the spot and COIN-M tickers and changes no other value of any table; their prices age out, their marks stay with their results; nothing recorded gives empty lists | `storage/Storage.test.ts:194`, `feed/Cleaner.test.ts:199,210`, `feed/Recorder.test.ts:83` | proven (US1–US8, US35–US41, US47, US48, US50) |
| A new ticker is stored as USD-M, apart from a stopped spot one of the same symbol, which stays as it was; a stored spot or COIN-M ticker is named with its type, a USD-M one without; nothing above the storage sees the type | `storage/Storage.test.ts:280,318,332` | proven (US30–US33, US42–US46, US49) |

## apps/service

| Rule | Tests | Verdict |
|---|---|---|
| One writer: lock, freed when the holder is killed | `storage/lockDatabase.test.ts:9,17` | proven (S15; handles closed before cleanup) |
| A database opened read-only is neither migrated nor written, and one that is refused is let go | `storage/openDatabase.test.ts:7,24` | proven (DB5, DB6) |
| Stop on a signal: final save, database closed, then unlock; once, on every signal, whatever step fails, workers not awaited; the exit code is 0 for a signal, else the one given | `handleStop.test.ts:39-87` | proven (S29, S30, ST1–ST7) |
| The interface listens only on 127.0.0.1 and is told the address of the service; no telemetry | `startInterface.test.ts:72` (a small script in place of Next, free port, waits on events) | proven (IF1, IF6, IF7) |
| The interface ends with the service, and the service with code 1 when the interface ends | `startInterface.test.ts:88,102,108`, `start.test.ts:32` | proven (IF2, IF3, IF8, IF9) |
| The address is printed once the interface listens, never when its port is taken | `startInterface.test.ts:88,96`, `start.test.ts:32` | proven (IF4, IF5, IF10); that Next runs the hook only after it listens checked by hand |
| The service of the whole terminal takes a free port and changes only from the pages of the interface | `start.test.ts:32` | proven (IF11) |
| A start is refused before it builds when the port or the database is in use, or the port is not one | `start.test.ts:53`, `freePort.test.ts:6,17` | proven (IF14–IF16) |
| The interface starts only when it is built; a failed build stops the service, which saves its data | `start.test.ts:67`, `startInterface.test.ts:65` | proven (IF17, IF18) |
| Closing the writer empties the WAL file while readers are open, waiting at most 1 s for them | `storage/openDatabase.test.ts:34,47` | proven (DB1–DB4; the limit as set on the connection, the wait itself is SQLite's) |
| Every printed line starts with the UTC time | `stampLines.test.ts:16,32` | proven (LT1–LT3); its use in `startService.ts` checked by hand |
| Workers: one job at a time, abandoned skipped, replaced when stopped | `levels/LevelReader.test.ts:95-251` | proven (S25) |
| Origin and Host guard (`createGuard` in `packages/contracts`) on the real port; listen only on 127.0.0.1 | `server/server.test.ts:102,331,336` (free port, waits on events) | proven (S16, S17, S27) |
| Nothing but the API is served; internal errors stay hidden | `server/server.test.ts:266` | proven (S34) |
| Live updates to every page, not to be compressed on the way (`no-transform`); a page holding > 8 MB is dropped | `server/server.test.ts:349`, `server/EventStream.test.ts:33` | proven (S28, S33) |
| GET, POST and DELETE of `/api/marks` answer with the marks and both statistics; a mark is made at the current time, not at the last trade | `server/server.test.ts:245` | proven (MK28) |
| Layout file: unknown or broken gives none, atomic write, named after the database | `layout/layout.test.ts:19,61,80`, `layout/layoutPathOf.test.ts:6`, `server/server.test.ts:276` | proven (S18, S19) |
| The limits: $100M, $50M and 3 days unless set; a value that is not a positive number or a lower limit above the upper one refuses the start, before the database is touched | `coinLimits.test.ts:4,12,33`, `startService.test.ts:23` | proven (CT75–CT78, CT82) |
| The service checks the coins from its first tick on and every hour, by the limits of the environment, and a stop ends a check that waits | `startService.coins.test.ts:106,134` (fake exchanges, a database in memory), `handleStop.test.ts:39` | proven (CT79–CT81, CT83) |
| `/api/coins` gives the chosen coins; no request starts or stops a ticker | `server/server.test.ts:224,241` | proven (CT88, US9, US10, US56–US59) |
| `/api/exchanges` names the connected exchanges; `/api/tickers` asks for one of them by name and refuses an unknown or missing one | `server/server.test.ts:120,218` | proven (US34) |
| Binance, OKX, Bybit and Hyperliquid are connected, each once and in this order, under the names of their connectors | `startService.coins.test.ts:84,94` | proven (US11, US60–US64) |

## apps/web

| Rule | Tests | Verdict |
|---|---|---|
| Unknown shown as unknown, not zero | `lib/format.test.ts:34` | proven (W3) |
| Labels off by default | `features/filters/helpers.test.ts:26` | proven (W4) |
| Gaps of the service cut to the period, short ones kept | `features/status/helpers.test.ts:10` | proven (W1) |
| Incomplete columns do not confirm; m counts complete aligned columns | `features/levels/helpers.test.ts:102` | proven (W2) |
| Summary shown as "≥" when partial, incomplete exchanges named | `features/levels/helpers.test.ts:289,295` | proven (W16) |
| A column says "Nothing recorded", "No trades" or since when it has data; "No trades" never while a part is missing; a lost connection comes before the start of the data, "Not aligned" only with levels | `features/levels/helpers.test.ts:157,175,188,205` | proven (G5, G6, G9–G11) |
| The status tells the start of the data from a gap, and only a gap is a warning | `features/status/helpers.test.ts:31` | proven (G7) |
| Columns on the reference scale; not aligned at own prices | `features/levels/helpers.test.ts:67,94` | proven |
| Ticker search: the recorded tickers by volume, also those the exchange does not list; a list of tickers or coins has at most 50 | `features/markets/helpers.test.ts:20,67` | proven (W9) |
| Stores notify only on a new value | `hooks/createStore.test.ts:4` | proven (W10) |
| Steps offered: shared by all shown columns | `features/filters/helpers.test.ts:138` | proven (W8) |
| Reaction sizes offered: at least one step, else "1 step"; the remembered size returns; no switching around the limit; an unknown price refuses no size | `features/filters/helpers.test.ts:159,169,178,191` | proven (W17–W26) |
| Tape: new rows on top, limit, fixed period not extended | `features/tape/helpers.test.ts:8,20` | proven (W5) |
| The share of correct marks is a whole percent, unknown shown as unknown (`share`) | `features/marks/helpers.test.ts:5` | proven (MK10, MK11) |
| The marks window is empty only when no ticker has a result and this one has no marks (`hasNothing`) | `features/marks/helpers.test.ts:10` | proven (MK12–MK14) |
| Tiling: split, swap, remove, resize, hidden kept | `components/Tiling/helpers.test.ts` | proven (W7) |
| Default layout, hidden tape back in place, reopened levels above tapes | `features/layout/helpers.test.ts:32-168` | proven (W11, W12, W13) |
| Layout not saved before the service answered; saved 0.5 s after a change, at once on hide (`createSaver`) | `features/layout/helpers.test.ts:227,235,248` | proven (W14) |
| The layout that came with the page is shown, but cannot be changed before the service has answered the page, which asks whatever its clock says (`layoutStateOf`, `layoutQuery`) | `features/layout/helpers.test.ts:181` | proven (W72–W74) |
| Only our own pages get the page, its files and the API; the API is passed on to the service with its parameters | `proxy.test.ts:22,32,37` | proven (W57–W59) |
| The interface tells the service that it listens, and ends when the service is gone, also a killed one | `instrumentation.test.ts:15` | proven (IF12, IF13) |
| The live stream opens again 3 s after an error answer, not when nothing shows it | `api/liveStream.test.ts:41,60` | proven (W60–W62) |
| Polling: a while after each answer, once for a period that ended, nothing while hidden and then what is due, old key aborted and forgotten, a retry after 5 s | `hooks/polling.test.ts:38,49,65,78,100,113` | proven (W63–W69) |
| Requests repeated in the browser until the service answers, made once on the server | `api/createQueryClient.test.ts:14,49` | proven (W70, W71) |
| New data is drawn together with the change that made it, not a frame later | `api/createQueryClient.test.ts:37` | proven (W87); the frame itself measured in Chrome |
| The page waits at most 2 s for the service | `api/client.test.ts:14` | proven (W88) |
| Levels of a period that ended while they were asked for are asked for once more; a failed first load of an ended period is tried again after 5 s (`levelsQuery`) | `features/levels/queries.test.ts:36,51` | proven (W82, W83) |
| The tape is read again after a new connection and after loading; its rows stay meanwhile, those of another tape do not (`seriesQuery`) | `features/tape/queries.test.ts:40` | proven (W84–W86) |
| Series that arrive while the stored rows are loading stay in the tape, if they belong to it; each request stops listening after its answer (`seriesQuery`) | `features/tape/queries.test.ts:64` | proven (W89–W92) |
| "Try again" does not act by itself while its button has the focus (`repeatUnless`) | `components/Failure/repeatUnless.test.ts:11` | proven (W75) |
| Windows drawn by the server stand where the browser puts them (`fluidBoxesOf`) | `components/Tiling/helpers.test.ts:237` | proven (W76) |
| The page opens with nothing recorded, without a coin | `features/filters/helpers.test.ts:63` | proven (W77) |
| A USD-M view saved with its type keeps its coin, recorded or not, its hidden columns and its chosen tickers | `features/filters/helpers.test.ts:92,131` | proven (US17–US20, US23, US26, US65–US67, US79) |
| A saved view of spot, COIN-M or an unknown type is forgotten whole; the other filters stay | `features/filters/helpers.test.ts:116` | proven (US13–US15, US70–US73) |
| A chosen spot or COIN-M ticker never takes the place of a USD-M one, whatever their order | `features/filters/helpers.test.ts:106` | proven (US16, US21, US22, US68, US69) |
| A view without a type is the present form, every invalid value replaced; the oldest form becomes the view of its market, or of the first recorded coin | `features/filters/helpers.test.ts:26,63,72` | proven (US22–US25, US74–US78) |
| A column for every connected exchange and every other with a recorded ticker; it shows the exchange's recorded tickers of the coin | `features/markets/helpers.test.ts:38,50,56` | proven (US27, US28) |
| Filters work when the browser stores nothing, blocked or full | `features/filters/savedFilters.test.ts:8,19,28` | proven (W80, W81) |
| Every visit of a level has a key of its own, also within one second, and newer ones change none (`visitKeys`) | `features/levels/helpers.test.ts:28` | proven (W78, W79) |
| Paused tape: held rows still, newer ones counted as waiting (`pausedView`) | `features/tape/helpers.test.ts:36-62` | proven (W15) |
| Tooltip: open while its element is entered, text follows, dismissed by a click or a key (`nextTip`) | `components/Tooltip/helpers.test.ts` | proven (W27–W30) |
| Choosing the same level of the same market again forgets it (`chosenAfter`) | `features/levels/helpers.test.ts` | proven (W31, W32) |
| Tape names the marked level at the market's own prices and why it is marked (`markedNote`) | `features/tape/helpers.test.ts` | proven (W33, W34) |
| A chosen level is gone with another step, reference or without its market, and stays while levels load (`standingChoice`) | `features/levels/helpers.test.ts` | proven (W35–W37) |
| The line of the chosen level follows the shift of its market (`lineOf`) | `features/levels/helpers.test.ts` | proven (W38, W39) |
| The levels grid scrolls to the price once for new levels and once for another range, waits for its line, never after the user acted (`nextScroll`) | `features/levels/helpers.test.ts` | proven (W40–W45) |
| Follow price: off by default and remembered; scrolls only when the line is out of the uncovered view, never under the user, at once when turned on, not without a line (`nextScroll`, `isOutOfView`, `scrollTo`) | `features/levels/helpers.test.ts`, `features/filters/helpers.test.ts` | proven (W46–W56) |
| The coin list offers only recorded coins: from the start of the name first, then by turnover, an unknown one last and without a number; each exchange counted once | `features/markets/helpers.test.ts:67` | proven (US80–US85) |
| A failed check is named with the time of the last complete one, with its date and time, or the start of the service | `features/markets/helpers.test.ts:104` | proven (US86, US87) |
| The text of a failed check names the first five errors and counts the others | `features/markets/helpers.test.ts:121` | proven (US88–US90) |
| The hints for a coin that is not recorded ask for no recording; without a column they say that every exchange is hidden | `features/markets/helpers.test.ts:151` | proven (US91, US92) |
| A converted ticker is marked with its scale (`unitNote`) | `lib/unitNote.test.ts:4` | proven (US97–US99) |
| The highlight of an open list belongs to an option, not to a row; the first row when that option is gone (`highlightedIndex`) | `components/SearchSelect/helpers.test.ts:6,12` | proven (US100, US101) |
| Tickers and coins are asked for every minute, an unchanged list stays the same object; the server keeps the markets until the page is written | `features/markets/queries.test.ts:54,72,111` | proven (US102–US107) |
| The tickers are asked for again as soon as the live status names other markets than the list, once for each change, not before the first message (`followLive`, `liveIdsOf`) | `features/markets/queries.test.ts:89`, `features/markets/helpers.test.ts:141`, `api/liveStream.test.ts:68`, once for each change: `browser-test/terminal.browser.ts:186` | proven (US96, US108–US112) |
| The coin list that offers nothing says that it is loading, that nothing is recorded, or that there is no such coin | `features/markets/helpers.test.ts:134` | proven (US93–US95) |
| `isField`, which keeps Escape and the U and D keys away from fields but not from checkboxes; `useLayout`, `usePause` and `useReaction` call the helpers above; `Terminal` drops a choice that no longer stands; the listeners of `Tooltip` (pointer, focus, keys, changed text); the focus of the levels grid (`useGridFocus`: outline and level pointed at only for focus moved by keys) and `useHighlight`; Escape (`useEscape`, taken by a drag in `Tiling`); `useScrollToPrice` and the events of `LevelsGrid` that feed `nextScroll` (pointer over the lines or the heads, a finger on the grid, focus by keys, the place of the line, the observer of the height); the list of `SearchSelect` (top layer, place, focus and keys; the highlight and the line below the options are checked in `browser-test`); the marks window: `MarksPanel`, `MarksSummary` and `useMarks`; that `ColumnPicker` shows the scale, `CoinPicker` the text of an empty list and `useFollowMarkets` calls `followLive` at each change of the live status | none: needs the DOM, and the web has no component tests by project rule | missing |

## apps/research

| Rule | Tests | Verdict |
|---|---|---|
| Labels at the moment known, warm-up 24 h | `labels/Labeler.test.ts:34,47` | proven (R1) |
| Reverted when half of the move is lost within 1 min | `labels/Labeler.test.ts:34` | proven (R2) |
| Past labels do not change when data is appended | `labels/Labeler.test.ts:56` | proven |
| Entry at first trade ≥ 1 s after known; hole skips the case | `outcomes/outcomes.test.ts:16,35` | proven (R3) |
| Block bootstrap: 2.5/97.5 % tails, blocks weighed by their cases | `stats/stats.test.ts:11,15,22,28` | proven (R6, R7) |
| Costs 5 bps per side plus slippage; baseline by UTC hour of day | `costs.test.ts:5,32,42,49` | proven (R4, R5) |
| Replay passes [from, end) in order, counts skipped ids, stops on a missing archive | `replay.test.ts:33,44,52` | proven (R8, R9) |

## Root rules

| Rule | Tests | Verdict |
|---|---|---|
| Guides name existing paths | `guides.test.ts:22` | proven |
| `core` has no package imports, Node API, DOM, timers, clock or unseeded randomness | `packages/core/src/purity.test.ts:48,85` (whole files, calls split over lines) | proven (P1–P8) |
| History and live go through the same core code | `feed/Feed.test.ts` (indirect), `properties.test.ts:136` | proven |

That `packages/engine` and `packages/exchanges` use nothing only Node has is checked by `pnpm check` (`tsconfig.browser.json` and the rules `tapelog/browser`), not by a test: a file with such uses, written by hand, was refused.

## browser-test

The main scenario in Chromium, run by `pnpm test:browser` and not by `pnpm test`: the real start of the service, its database and API, the built interface with its proxy and guard, with a fake exchange behind the `Exchange` interface. Each test has a terminal and a database of its own. The numbers are counted by hand from nine trades listed in the test. Trades are placed relative to now, as the periods of the screen end now; no expected value depends on the time of the run except the times shown, which are counted from the same start.

| Rule | Tests | Verdict |
|---|---|---|
| The page opens with its windows and shows the ticker, the tape and the levels of the recorded trades, with visits held and broken | `terminal.browser.ts:83` | proven (B1–B3, B21) |
| The coin list offers only the recorded coins, with their turnover | `terminal.browser.ts:160,169` | proven (US113, US114) |
| A coin that is not recorded is said to be so in the windows, and no button starts or stops a recording | `terminal.browser.ts:215` | proven (US115–US117) |
| In place of a saved spot view the first recorded coin opens with its levels, and there is no choice of the market type | `terminal.browser.ts:338` | proven (US29) |
| A failed check is a warning sign with its text in the tooltip, and moves no filter, however long the text | `terminal.browser.ts:351,448` | proven (US118, US121) |
| The sign of a failed check moves no filter at any width from 1100 to 1220 px, where the last filters begin to fit the first line, nor at 1600 px | `terminal.browser.ts:448` (every 4 px) | proven (US119, US120) |
| The text of a failed check stands below the coins of the open list, which a click on the sign opens; it describes the field, wraps, is never chosen, and moves no filter | `terminal.browser.ts:377` | proven (US122–US126) |
| New data that turns the coin list round leaves the highlight on its coin, which Enter chooses; when the coin leaves the list, the first one is highlighted and chosen | `terminal.browser.ts:286,326` | proven (US127–US129) |
| The levels, the status and the marks say with one text that a coin is recorded only on hidden exchanges, or that every exchange is hidden | `terminal.browser.ts:231` | proven (US133, US134) |
| New data never scrolls the open coin list, neither by the highlight nor by the scroll anchoring of the browser; an arrow key does | `terminal.browser.ts:296` | proven (US130–US132) |
| In a narrow title of a tape the ticker gives way: the exchange, the sign of a gap, `×1000` and the field for the smallest size stay whole at 1366 and 1536 px, and a tooltip has the whole name. One exception, not tested: a converted ticker of Hyperliquid cuts the name of the exchange at 1366 px, with a wide system font also at 1536 | `terminal.browser.ts:600` | proven (US135–US137) |
| `×1000` stands in the title of the tape, outside the name of the window, and in the status, with its tooltip | `terminal.browser.ts:428` | proven (US138–US142) |
| A long price does not touch the name of its ticker | `terminal.browser.ts:492` | proven (US143, US144) |
| The service checks the coins by itself at the start | `terminal/main.ts` (every test waits for the turnover of BTC, at most 20 s) | proven (US145, US146) |
| A clicked level lists its visits with their results and its largest series, and the tape names it as the chosen one | `terminal.browser.ts:113` | proven (B22, B28) |
| A live trade reaches the tape, the price and, at the next refresh, the levels without a reload | `terminal.browser.ts:129` | proven (B4, B5, B18, B19) |
| The minimum size changes the rows of the tape and stays after a reload | `terminal.browser.ts:145` | proven (B6, B7) |
| A window is a region named after its title | `terminal.browser.ts:506` | proven (B29) |
| A close button names the window it closes | `terminal.browser.ts:512` | proven (B30) |
| A splitter names the windows on both its sides and says how it lies | `terminal.browser.ts:519` | proven (B31) |
| A marked row of the tape says why it is marked, not only by its colour | `terminal.browser.ts:543` | proven (B32) |
| A window dropped at an edge splits the place of the other; windows moved, resized and closed keep their places after a reload | `terminal.browser.ts:560` | proven (B8–B12, B20) |
| Lost trades show as a gap: its time in the status and on the warning of the tape, "≥" volumes, an exchange that confirms nothing, no price carried across it | `terminal.browser.ts:662` | proven (B13, B15, B23, B24) |
| An unknown price is a dot; times are local | `terminal.browser.ts:83,662` | proven (B14, B25) |
| No errors in the browser, of hydration neither, and the page and its changes pass the guard | every test (`fixtures.ts`) | proven (B12, B16, B17) |
| The terminal stops without an error, also one that is only logged | every test (`terminal/startTerminal.ts`) | proven (B26, B27) |

The first version of the test of a narrow title let US135 pass: it looked at the box of the exchange, not at the text cut inside it. The first version of the test that counts the requests for the tickers failed once in a full run: under load it also counted the request of the page before the reload. It now leaves that page first, and passed 12 times in a row with twice the workers.

A review found that the first version of these tests let B18–B24 pass, and that times in UTC and an error at the stop would have passed too, so the rows on levels, drops and gaps said more than was proven. B1–B28 ran again after it; B29–B32 ran on `accessible-names`.

Ten runs of the whole suite in a row, each with its build, all passed, without retries.

## Gaps of phase 1

All closed except the parts named in "Open items".

| # | Rule | Closed by |
|---|---|---|
| 1–3 | Pushed ≥ 80 and effect > 0, absorbed ≤ 20, labels from the 99th percentile | `labelOf.test.ts` (C1–C4) |
| 4 | Size classes, efficiency within the class | `SeriesRanker.test.ts`, `MarketRanker.test.ts:86` (C5) |
| 5 | Tape from the 90th size percentile | `MarketRanker.test.ts:55,64` (S1) |
| 6 | Reversal only for pushed series in `settle` | `settle.test.ts:60` (S2) |
| 7–8 | Retention at 1 and 5 min, 10 s lag bound, reversal within 1 min | `bars.test.ts:72,86,93` (C12, C13, C15) |
| 9 | `sizeBin`, `effectBin` | `bins.test.ts` (C16) |
| 10–11 | Reaction at exactly X; high and low order in a bar | `levels.test.ts:110`, `levelHistory.test.ts:29` (C19, C21) |
| 12–13 | No lookahead and batch equals trade by trade in core | `properties.test.ts` (LA1–LA4, C26–C29) |
| 14 | Warm-up boundary | `MarketRanker.test.ts:117` (S3b) |
| 15 | No cut at the first trade of the live segment | `Feed.textIds.test.ts` (S8) |
| 16–18 | Bybit 4th decimal; short holes via REST; futures first id 1 | tests deleted on 2026-12-27 with their rules, which concerned archives |
| 19–20 | Retry cap 30 min; 5 attempts in `fetchJson` | `Feed.retries.test.ts`, `fetchJson.test.ts:99` (S7, E17) |
| 21–23 | Listen on 127.0.0.1; server tests on a fixed port; EPERM masking in `Storage.test.ts` | `server.test.ts:373` (S27); free port and events (b13e886); handles closed first (cbe285d) |
| 24–25 | Layout saving rule; "≥" summary | `createSaver`, `summaryVolume` helpers (W14, W16); the hook wiring stays open |
| 26–27 | Research costs, baseline, bootstrap | `costs.test.ts`, `stats.test.ts` (R4–R7) |
| 28 | `core` purity as a test | `purity.test.ts` (P1–P8) |
| 29 | "Nothing yet" after real 10 ms waits | promise reactions drained (baac31d) |
| 30 | Minute volumes equal exchange candles | `*/minute.test.ts` (E22–E25) |

## Open items

- **Pushed and absorbed thresholds in the feed:** `MarketRanker` calls core `labelOf`; the 80/20 boundaries are proven only by the core tests, the feed tests check the size class and the 99th percentile.
- **`useLayout` and `usePause` wiring** of `createSaver`, `layoutStateOf` (the unlock by `isFetchedAfterMount`) and `pausedView` needs the DOM; no component tests by project rule. The browser test covers saving the layout and reading it back (B8, B9), not the pause nor a change made before the unlock.
- **Sides of non-Binance candles:** OKX, Bybit and Hyperliquid candles have no volume bought, so the minute tests check volume, prices and (Hyperliquid) the count, not the aggressor side; sides are proven by the parser tests (E10, E13) only.
- **`LEAD_MS` in `settle.ts`** (11 s of bars before the first series): S32 (1 s) survives every service test.
- **`RANK_KEEP_MS` margins:** removing the 24 h window or the retry time fails `Feed.lateFill.test.ts` (S31, S31c); removing the extra hour, the length of the longest hole or both does not (S31b, S31d, S31e). The extra hour is a margin. That the series of a hole of 1 h filled almost 24 h after its end have their whole 24 h is not proven: it needs a test that fills such a hole.
- **`useReaction` wiring** (first known price, no levels asked before the first status, no redraw on a price tick) needs the DOM: looked at in headless Chrome only.
- **Marks window wiring** (`MarksPanel`, `MarksSummary`, `useMarks`: which statistics stand in which row, the hint of an empty window, the view replaced after a change, a button reached with the keys kept clear of the sticky titles) needs the DOM: looked at in headless Chromium only. `own` and `all` swapped in `MarksSummary` would pass the types and every test.
- **Feed reference tests** compare with one pass of the same core code: right for "batch equals trade by trade", blind to a wrong rule shared by both (FD3 survives them; the rules have their own tests now).

## Equivalent mutants

| Id | Why it is equivalent |
|---|---|
| C25 | `steps.ts` tie `>=` → `>` differs only when `step / target` equals `target / best` exactly; for neighbouring steps of 1/2/5 × 10ⁿ that needs a target of √2, √10 or √50 times a power of ten, which a price × 0.0002 in floating point does not reach exactly. |
| FD3 | `Ingest` dropping trades over 4.9 coins changes the feed and its one-pass reference alike; not a mutant the reference tests can see (target of the core and level volume tests instead). |
| DL5 | `retry` sleeping 4 × longer is invisible to `downloadFile.test.ts`, which checks only end states; it is killed by `fetchJson.test.ts:37,99`. |
| UP3 | `unpack` without `cancel()` when its reader stops early: every part closes its file itself and no more parts are asked for, so only memory is freed later. |

## Load and determinism

Tests near their limit in a full parallel run (durations from the vitest JSON reporter) were made robust in ee9b2d8 without weakening them: a 10 000-trade head for the core lookahead property (LA1–LA4 still killed), 40 000 lines for `unzipRows` (UZ1), 2 s fake-time steps and 5 ms polls in `downloadFile` (DL1–DL4), and the Feed one-pass reference built in `beforeAll` (FD1, FD2, FD4). The core lookahead property still reached 39 % of the 5 s default in shuffled runs and got an explicit 15 s limit (fd841da). In the shuffled and serial runs, every other test stayed under 30 % of its limit.

Integrated suite, 78 files, 569 tests, one run at a time: `--sequence.shuffle` with seeds 1001, 2002 and 3003, and serially with `--pool=forks --maxWorkers=1 --no-file-parallelism` (no files overlapped): all passed, none skipped, no result changed.

## Mutation log

Each mutation was applied alone, the named tests run, and the file restored. Phase 1 ids ran on `stage-4`; the ones that survived there and all new ids ran again on `test-audit`. IF1–IF18, ST6, ST7, S33, S34 and W57–W92 ran on `next`, on Windows. B ids ran on `browser-test`, on Windows, each with a new build of the interface. DB, DL (but DL5), E18, E19, E26–E28, S15, S24, S35, S36, T, UP and UZ ids ran on `engine-interfaces`, on Windows, after the move to `packages/engine`. C38–C46 ran on `ranking-edge-tests`, on Windows. CL, FH, G and GO ids, BY10–BY13, SQ1, SQ3, SQ4, LL1, LL2, LL6, LL8, LL9, S31, S31b–S31e, E3, E5, S4 and S5 ran on `keep-seven-days`, on Windows. MK ids ran on `mark-results`, on Windows. Result: the first killing test, or SURVIVED. CT ids ran on `coins-by-turnover` and US ids on `usdm-only`, on Windows.

| Id | Mutation | Result |
|---|---|---|
| C1 | `labelOf`: `efficiency >= pushedMin` → `>` | KILLED: "labels pushed from efficiency 80 with a positive effect" |
| C2 | `labelOf`: `efficiency <= absorbedMax` → `<` | KILLED: "labels absorbed up to efficiency 20…" |
| C3 | `labelOf`: label from size rank 90 | KILLED: "labels only series at or above the 99th size percentile" |
| C4 | `labelOf`: `effectBps > 0` → `>= 0` | KILLED: "does not label pushed without a positive effect" |
| C5 | `SeriesRanker`: `sizeRank >= bound` → `>` | KILLED: "puts size rank 90 into the middle class…" |
| C6 | `SeriesRanker`: efficiency always from class 0 | KILLED: Labeler "labels a large series without a move as absorbed" |
| C7 | `RollingRank`: equal values count whole | KILLED: "matches a direct count" |
| C8 | `RollingRank`: expire `<=` → `<` | KILLED: "matches a direct count" |
| C9 | `SeriesBuilder`: pause `>` → `>=` | KILLED: "matches a hand-calculated example" |
| C10 | `SeriesBuilder`: `knownTs` without the 50 ms | KILLED: same |
| C11 | `toBps`: ignore side | KILLED: SeriesBuilder, levelHistory, ReactionTracker |
| C12 | `aftermath`: lag limit + 1 s | KILLED: "knows retention from a bar that started exactly 10 s before…" |
| C13 | `aftermath`: 5 min retention at 4 min | KILLED: "measures retention at 10 s, 1 min and 5 min…" |
| C14 | `aftermath`: revert share 0.6 | KILLED: "finds the first second when half of the effect was lost" |
| C15 | `aftermath`: revert window 2 min | KILLED: "finds a reversal in the bar that ends at 1 min…" |
| C16 | `bins`: `max(usd, 1)` → `max(usd, 10)` | KILLED: "puts sizes into bins of 1% of ln(USD) from $1" |
| C17 | `levelOf`: drop `+ 1e-9` | KILLED: "puts an edge price into the upper bucket" |
| C18 | `VisitDetector`: step away 2 → 3 | KILLED: "counts a new visit only after price moved a step away" |
| C19 | `ReactionTracker`: held `>=` → `>` | KILLED: "ends a reaction at a move of exactly X…" |
| C20 | `ReactionTracker`: horizon `>=` → `>` | KILLED: "ends without a reaction at the horizon" |
| C21 | `levelHistory`: bars always read as rising | KILLED: "reads the low first in a rising bar…" |
| C22 | `align`: `> 2 %` → `>=` | KILLED: "does not align markets more than 2% of price apart" |
| C23 | `align`: nearest rank `ceil` → `floor` | KILLED: "takes the nearest-rank percentile" |
| C24 | `params`: short `<=` → `<` | KILLED: params, findHole, MarketRanker, levelsView |
| C25 | `steps`: tie `>=` → `>` | SURVIVED: equivalent |
| C26 | `Aggregator.drain` keeps old bars | KILLED: "bars and cells drained in parts and merged equal one drain" |
| C27 | `Aggregator.drain` keeps old cells | KILLED: same |
| C28 | `Aggregator`: buy volume from sells | KILLED: "cells keep every trade and its volume, by aggressor side" |
| C29 | `SeriesBuilder`: trade count not increased | KILLED: "series keep every trade after the first and its volume" |
| C30 | `ReactionTracker`: X not limited by the step | KILLED: "never reacts to less than one step at the entry price", levelHistory |
| C31 | `ReactionTracker`: X without the rounding allowance | KILLED: "counts a move of exactly one step whatever the rounding" |
| C32 | `ReactionTracker`: always one step, X ignored | KILLED: "never reacts to less than one step…" (X = 200 bps) and five others |
| C33 | `ReactionTracker`: one step at the price of the visit | KILLED: "takes the step at the price of the entry, not of the visit…" |
| C34 | `levelHistory`: step not passed on | KILLED: "does not count a move inside the level as a reaction" |
| C35 | `ReactionTracker`: quiet range of twice X | KILLED: "never reacts to less than one step…" and others |
| C36 | `ReactionTracker`: rounding allowance on the step only, not on a chosen X equal to it (the code of a03cab1) | KILLED: "counts a move of exactly X when X equals the step", levelHistory "ends a reaction at exactly one step…" |
| C37 | `ReactionTracker`: quiet range wider than X by 3 millionths of it | KILLED: "counts a move of exactly X when X equals the step" and others |
| C38 | `RollingRank`: no upper limit of the bin | KILLED: "counts values above the last bin in the last bin" |
| C39 | `RollingRank`: no lower limit of the bin | KILLED: "counts values below the first bin in the first bin" never ends; stopped by a 40 s limit from outside |
| C40 | `RollingRank`: lower limit at bin 1 | KILLED: the same test and "matches a direct count" |
| C41 | `SeriesRanker`: classes split by the default bounds | KILLED: "splits classes by the bounds it is given" |
| C42 | `SeriesRanker`: as many classes as the default bounds make | KILLED: same |
| C43 | `labelOf`: the default `pushedMin` | KILLED: "takes its limits from the parameters it is given" |
| C44 | `labelOf`: the default `absorbedMax` | KILLED: same |
| C45 | `labelOf`: the default `labelMinSizeRank` | KILLED: same |
| C46 | `bins`: `SIZE_BINS` 2000, and 2399 | KILLED: "tells sizes apart up to e^24 dollars" |
| LA1 | `aftermath`: retention before its time | KILLED: "series, ranks, labels and aftermath at t ignore trades after t" |
| LA2 | `aftermath`: reversal window not cut at now | KILLED: same |
| LA3 | `aftermath`: bar of the second still open used | KILLED: same |
| LA4 | `SeriesBuilder`: `knownTs` at the last trade | KILLED: same |
| P1–P5 | `Date()`, `new Date`, `crypto.`, `Date\n.now()`, split `import(` added to `time.ts` | KILLED: "core code imports only its own files…" (all survived the old line check) |
| P6 | purity: `new Date(ts)` not exempt | KILLED: "lets … new Date(ts) … pass" |
| P7 | purity: comments not blanked | KILLED: "lets // Date.now() … pass" |
| P8 | purity: `new Date` needs parentheses | KILLED: "finds the violation in new Date;" |
| E1 | `passNew`: any higher id is next | KILLED: OKX and Binance "marks a jump in ids" |
| E2 | `passNew`: repeats `<=` → `<` | KILLED: same, and restarts |
| E3 | `loadHole`: no throw on missing id | KILLED: "throws when an id is missing" |
| E5 | `loadHole`: `id >= endId` → `>` | KILLED: "asks REST for every trade of a hole across midnight" and three others |
| E6 | `RecentIds`: snapshot with the last trade not connected | KILLED: snapshot tests |
| E7 | `RecentIds`: ignore a lost trade for `isNext` | KILLED: "marks the next trade after an older trade…" |
| E8 | `tradesOfHole`: never throw when `before` is missing | KILLED: "throws without the trade after the hole" |
| E10 | `binance/rest`: `m` side inverted | KILLED: "reads the same trade from REST and the archive" |
| E12 | `okx/trades`: contracts not converted | KILLED: all OKX trade tests |
| E13 | `hyperliquid/trades`: `B`/`A` inverted | KILLED: "reads trades with the aggressor side" |
| E15 | `hyperliquid/tickers`: no `1000` prefix | KILLED: "offers listed perpetuals" |
| E16 | `openSocket`: silence 15 s → 30 s | KILLED: "reconnects after 15 s of silence" |
| OS1 | `openSocket`: every failed attempt logged | KILLED: "logs an outage once when it starts and once when it ends…" |
| OS2 | `openSocket`: loss not logged | KILLED: same |
| OS3 | `openSocket`: recovery not logged | KILLED: same |
| OS4 | `openSocket`: outage never ends | KILLED: same |
| OS5 | `openSocket`: length counted from the last error | KILLED: "logs a refused subscription again only when its error changes" |
| OS6 | `openSocket`: a new error during an outage hidden | KILLED: same |
| OS7 | `openSocket`: failure of the first connection silent | KILLED: "logs that the first connection fails, once, and when it succeeds" |
| OS8 | `openSocket`: a close on purpose logged | KILLED: "logs nothing when it is closed on purpose" |
| OS9 | `openSocket`: close code left out | KILLED: "logs an outage once…" |
| OS10 | `openSocket`: silence reported as a close | KILLED: "logs a connection lost by silence" |
| OS11 | `openSocket`: length counted from noticing the loss | KILLED: "counts an outage from the last message…", "counts the hours the PC slept…" |
| OS12 | `openSocket`: length counted from the first message of the connection | KILLED: "counts an outage from the last message…" |
| E17 | `fetchJson`: 4 attempts | KILLED: "makes 5 attempts by default, 2, 4, 8 and 16 s apart…" |
| E18 | `readArchive`: 3 archives at once | KILLED: "downloads or reads at most two archives at once" |
| E20 | `okx/rest`: `after` one id too far | KILLED: two OKX REST tests and the minute candle test |
| E22 | `binance/rest`: side inverted | KILLED: Binance minute "gives the volume, the volume bought…" |
| E23 | `okx/trades`: size in contracts | KILLED: OKX minute candle test |
| E24 | `bybit/trades`: REST size × 1.0001 | KILLED: Bybit minute candle test |
| E25 | `hyperliquid/trades`: size × 1.0001 | KILLED: Hyperliquid minute candle test |
| E26 | `readArchive`: a file that cannot be read taken for a broken one | KILLED: "keeps an archive that cannot be read from the disk" |
| E27 | `readArchive`: an error of the system taken for a broken file | KILLED: "keeps an archive that fails to read because of the file system" |
| E28 | `readArchive`: a broken file kept | KILLED: "deletes an archive that fails to read, so that the next attempt downloads it again" |
| BY10 | `BybitExchange`: an empty list of the latest trades is a limit | KILLED: "takes a list of the latest trades that is empty…" |
| BY11 | `BybitExchange`: a list that ends before the hole does is a limit | KILLED: "takes a list of the latest trades that ends before the hole does…" |
| BY12 | `BybitExchange`: a hole that the latest trades do not reach is a plain error | KILLED: "throws a `HistoryLimit` for one they do not reach…" |
| BY13 | `BybitExchange`: the latest trades given before the limit | KILLED: same |
| BY14 | `BybitExchange`: a list that ends 1 ms before the hole does is accepted | survived until the list of the test ended 1 ms before, then KILLED: "takes a list of the latest trades that ends before the hole does…" |
| SQ1 | `loadHole`: ends quietly when REST gives nothing more | KILLED: "throws when the last trades of the hole are missing…" |
| SQ2 | `loadHole`: starts one id too late | KILLED: "asks REST for every trade of a hole across midnight" and four others |
| SQ3 | `BinanceExchange.loadHole`: asks for an archive as well | KILLED: "fills a hole of 1 h across midnight from REST, without a request for an archive" |
| SQ4 | `OkxExchange.loadHole`: asks for an archive as well | KILLED: "fills a hole of 1 h across 16:00 UTC, where an archive day ends, from REST alone" |
| TH1 | `tradesOfHole`: a list without the trade before the hole taken from its start | KILLED: "gives undefined when the list begins in the millisecond before the hole or later" and eight others |
| TH2 | `tradesOfHole`: the end found by time, not by id | KILLED: "gives the rest of the millisecond at both ends by id" and five others |
| TH3 | `tradesOfHole`: the start found by time, not by id | KILLED: same and four others |
| TH4 | `tradesOfHole`: never throw without the trade before the hole | KILLED: "throws without the trade before the hole when the list reaches back past its time", and "takes a list that reaches back past the start of the hole without its trade…" of Bybit and Hyperliquid |
| TH5 | `tradesOfHole`: throw also when the oldest trade has the millisecond of the missing one | KILLED: "gives undefined when the list begins in the millisecond before the hole or later" |
| TH6 | `tradesOfHole`: always throw without the trade before the hole | KILLED: same and five others |
| HL1 | `HyperliquidExchange`: a list without the trade after the hole is a limit too | KILLED: "gives a limit only for trades it no longer has…" |
| HL2 | `HyperliquidExchange`: no history is a plain error | KILLED: same |
| HL3 | `HyperliquidExchange`: a list that ends before the hole does is a limit | KILLED: "takes an empty list, or one that ends before the hole does, for a wrong answer" |
| HL4 | `HyperliquidExchange`: an empty list is a limit | KILLED: same |
| HL5 | `HyperliquidExchange`: a list that ends with the trade after the hole is wrong | KILLED: five loadHole tests |
| HL6 | `HyperliquidExchange`: a list of fewer than 10 trades is wrong | KILLED: "gives the limit for a quiet coin whose only trade is the one after the hole" |
| HL7 | `HyperliquidExchange`: the latest trades given before the limit | survived until the test looked at the first step of the load, then KILLED: "says that there is no history when the latest trades do not reach the hole" |
| UZ1 | `unzipRows`: chunks not cut at a line end | KILLED: "gives the rows of a large file in batches that never cut a row" |
| UZ2 | `unzipRows`: several files accepted | KILLED: "refuses a zip with more than one file" |
| UZ3 | `unzipRows`: the end of the data not checked | KILLED: "fails on a kept archive damaged so that its data starts past its end…" |
| UZ4 | `unzipRows`: only the start of the data checked | KILLED: "fails on a kept archive damaged so that its data starts at its end…" |
| UZ5 | `unzipRows`: an empty file unpacked too | KILLED: "takes an archive with an empty file for a day without trades, and keeps it" |
| UP1 | `unpack`: the error without its reason | KILLED: "says why a zip does not unpack" |
| UP2 | `unpack`: `Blob.stream()` instead of parts (the code of da253ef) | KILLED: "leaves no file open when its reader stops early" and the two after it |
| UP3 | `unpack`: no `cancel()` | SURVIVED: equivalent |
| UP4 | `unpack`: a byte left out between parts | KILLED: "gives the unpacked bytes in order" |
| UP5 | `unpack`: the last part left out | KILLED: "gives the rows of a large file in batches that never cut a row" |
| DL1 | `downloadFile`: 3 attempts | KILLED: "tries again after a server error, then gives up" |
| DL2 | `downloadFile`: data does not reset the stall timer | KILLED: "waits for a slow download as long as data keeps coming" |
| DL3 | `downloadFile`: abort reason dropped | KILLED: "gives up a download that keeps stalling, with the reason" |
| DL4 | `downloadFile`: part file kept | KILLED: "checks the checksum of a streamed body" |
| DL5 | `retry`: sleeps × 4 | SURVIVED `downloadFile.test.ts` (equivalent there); KILLED: `fetchJson` "tries again… waiting longer each time" |
| DL6 | `downloadFile`: checksum not compared | KILLED: "refuses a file whose checksum differs" |
| DL7 | `downloadFile`: a stall does not end the body | KILLED: "starts again when nothing arrives for a while" |
| S1 | `MarketRanker`: tape from the 80th percentile | KILLED: "does not keep a series of size bin 159, at the 80-th percentile" |
| S2 | `settle`: reversal for every label | KILLED: "records a reversal only for a pushed series" |
| S3 | `MarketRanker`: warm-up 23 h | KILLED: "keeps a large series without ranks 1 ms before 24 h…", "asks for nothing before the first trade of a new ticker" |
| S3b | `MarketRanker`: warm-up `<` → `<=` | KILLED: "keeps a large series without ranks 1 ms before 24 h…" and the tape tests |
| S4 | `Feed`: short hole passed after 2 failures | KILLED: "waits for a short hole for attempts at 0, 30 and 90 s…" |
| S5 | `Feed`: a hole passed after 4 failures | KILLED: "waits for a short hole for attempts at 0, 30 and 90 s…" |
| S6 | `Feed`: failure counted after some trades were stored | KILLED: "does not count a failure to store, nor one after some trades were stored" |
| S7 | `Feed`: retry cap 60 min | KILLED: "tries a hole that keeps failing 30 s after its first failure, doubling up to 30 min and no longer" |
| S8 | `Feed`: cut allowed at the first trade of the segment | KILLED: "does not cut before the first trade of the live segment…" |
| S9 | `Feed`: `close()` without the final commit | KILLED: "continues the stored segment after a restart whose first trade is next" |
| S10 | `gapsOf`: offline spans before the last trade | KILLED: gapsOf, Recorder, levelsView |
| S11 | `gapsOf`: gaps reach past now | KILLED: gapsOf, levelsView |
| S12 | `levelsView`: incomplete columns confirm | KILLED: "does not let a market with a gap over 5 min in the period confirm" |
| S13 | `levelsView`: unaligned columns summed | KILLED: "keeps markets that cannot be aligned out of the summary" |
| S14 | `SeriesStore`: SQL level without `+ 1e-9` | KILLED: "finds series exactly on the edge of a level" |
| S15 | `lockDatabase`: no exclusive lock | KILLED: "lets only one process use a database" |
| S16 | `createGuard`: changes without Origin | KILLED: "lets in only its own pages" |
| S17 | `createGuard`: any Host | KILLED: same |
| S18 | `parseLayout`: size 0 accepted | KILLED: "accepts only layouts of the known shape" |
| S19 | `parseLayout`: any version | KILLED: layout and server tests |
| S20 | `levelRows`: visits after the period counted | KILLED: "decides visits near the end of a past period…" |
| S21 | `levelDetail`: no `unknown` after a hole | KILLED: "does not judge visits by prices after a hole" |
| S22 | `listMarks`: entry without the 1 s delay | KILLED: "a mark enters one second later…" |
| S23 | `findHole`: retry until > 24 h | KILLED: two findHole tests |
| S24 | `Database`: newer versions accepted | KILLED: "refuses a database of a newer version" |
| S25 | `LevelReader`: abandoned queries run | KILLED: "sends a worker one job at a time and skips the queries abandoned…" |
| S26 | `Recorder`: stream without `after` | KILLED: "starts a stream after the last stored trade of its market" |
| S27 | `startServer`: listen on every address | KILLED: "listens only on 127.0.0.1" |
| S28 | `EventStream`: drop over 16 MB | KILLED: "drops a page that stopped reading once it holds more than 8 MB…" |
| S29 | `handleStop`: recorder not closed | KILLED: "saves the last trades, stops the readers, closes the database, unlocks it and exits" |
| S30 | `handleStop`: second signal stops again | KILLED: "does nothing on a second signal while stopping" |
| ST1 | `handleStop`: database not closed | KILLED: "saves the last trades, stops the readers, closes the database, unlocks it and exits" |
| ST2 | `handleStop`: database closed before the final save | KILLED: same |
| ST3 | `handleStop`: level workers not told to stop | KILLED: same |
| ST4 | `handleStop`: a failing step ends the stop | KILLED: "logs a step that fails and still does the others" |
| ST5 | `handleStop`: a failing step not logged | KILLED: same |
| ST6 | `handleStop`: always exits with 0 | KILLED: "exits with the code given when it is not stopped by a signal" |
| ST7 | `handleStop`: the name of the signal taken for the code | KILLED: "stops on Ctrl+C, a kill, Ctrl+Break and a closed console window" |
| IF1 | `startInterface`: listen on 0.0.0.0 | KILLED: "starts the interface on 127.0.0.1 only…" |
| IF2 | `startInterface`: the interface not killed at the exit | KILLED: "ends the interface itself…" ("ends the interface with the service" alone survives on Windows, which ends the children of a process that is gone) |
| IF3 | `startInterface`: `onExit` never called | KILLED: "tells when the interface listens, and when it ends" |
| IF4 | `startInterface`: `onReady` never called | KILLED: "tells when the interface listens, and when it ends" |
| IF5 | `startInterface`: ready at the start | KILLED: "does not take an interface that ends at once…" |
| IF6 | `startInterface`: address of the service not given | KILLED: "starts the interface on 127.0.0.1 only…" |
| IF7 | `startInterface`: telemetry left on | KILLED: "starts the interface on 127.0.0.1 only…" |
| IF8 | `start`: no `stop(1)` when the interface ends | KILLED: "gives the address once the interface listens, and stops the service…" |
| IF9 | `start`: stops with the code of the interface | KILLED: "gives the address once the interface listens, and stops the service…" |
| IF10 | `start`: address printed before the interface listens | KILLED: "gives the address once the interface listens, and stops the service…" |
| IF11 | `start`: the service on a fixed port | KILLED: "gives the address once the interface listens, and stops the service…" |
| IF12 | `instrumentation`: no exit on `disconnect` | KILLED: "tells the service that it runs, and ends when the service is gone" |
| IF13 | `instrumentation`: `ready` not sent | KILLED: "tells the service that it runs, and ends when the service is gone" |
| IF14 | `start`: builds before the service has the database | KILLED: "does not build over the files of a terminal that has the port or the database" |
| IF15 | `freePort`: the port not tried | KILLED: "refuses a port that is in use, and leaves a free one free" |
| IF16 | `freePort`: 0 accepted | KILLED: "refuses '0' as a port" |
| IF17 | `buildInterface`: the exit code ignored | KILLED: "waits for the build of the interface, and fails when it does" |
| IF18 | `start`: the service goes on without a built interface | KILLED: "starts the interface only when it is built, and saves the data when it cannot be" |
| DB1 | `openDatabase`: no checkpoint | KILLED: "empties the WAL file when the writer closes…" |
| DB2 | `openDatabase`: checkpoint without truncating | KILLED: same |
| DB3 | `openDatabase`: `busy_timeout` left at 5 s | KILLED: "waits at most 1 s for readers when it empties the WAL file…" |
| DB4 | `openDatabase`: `busy_timeout` set after the checkpoint | KILLED: same |
| DB5 | `openDatabase`: a refused database kept open | KILLED: "lets go of a database that it refuses" |
| DB6 | `openDatabase`: read-only opened for writing | KILLED: "opens a database read-only without changing its schema" |
| LT1 | `stampLines`: only the first line of a write | KILLED: "starts every line with the UTC time…" |
| LT2 | `stampLines`: every write, also inside a line | KILLED: "puts one time on a line written in parts, bytes too" |
| LT3 | `stampLines`: local time | KILLED: both |
| S31 | `Feed`: ranks kept 24 h less | KILLED: "ranks the series of a short hole filled late… against the 24 h before them" |
| S31b | `Feed`: `RANK_KEEP_MS` without its extra hour | SURVIVED: open item |
| S31c | `Feed`: `RANK_KEEP_MS` without the retry time | KILLED: same as S31 |
| S31d | `Feed`: `RANK_KEEP_MS` without `FILL_MAX_MS` | SURVIVED: open item |
| S31e | `Feed`: `RANK_KEEP_MS` without both hours | SURVIVED: open item |
| S32 | `settle`: `LEAD_MS` 11 s → 1 s | SURVIVED: open item |
| S33 | `EventStream`: without `no-transform` | KILLED: "sends every live update to every open page…" |
| S34 | `startServer`: an unknown path answered with 200 | KILLED: "hides internal errors, and serves nothing but the API" |
| S35 | `Database`: a read-only database migrated | KILLED: "leaves the schema of a read-only database as it is" |
| S36 | `Database`: a failed step not rolled back | KILLED: "leaves a database at its old version when a step of an upgrade fails" |
| FD1 | `Feed.close()` without the final save | KILLED: "continues the stored segment after a restart whose first trade is next" |
| FD3 | `Ingest`: trades over 4.9 coins dropped | SURVIVED `Feed.test.ts`: equivalent for a one-pass reference |
| FD4 | `Feed.push`: a break only before the first trade | KILLED: "gives the same data as one pass when the stream breaks" |
| T1 | `HoleLoader`: no pause between the parts of a hole | KILLED: "lets timers and live trades in while a hole is loaded, ranked and settled" |
| T2 | `Feed`: no pause while ranking | KILLED: "lets timers and live trades in while a hole is loaded, ranked and settled" |
| T3 | `Feed`: no pause while settling | KILLED: "lets timers and live trades in while a hole is loaded, ranked and settled" |
| LL1 | `HoleLoader`: a hole that met a limit tried again | KILLED: "a hole that meets a limit of the exchange is permanent at once" |
| LL2 | `Feed`: a limit logged also as a failure, with its stack | KILLED: "logs a limit of the exchange without a stack…" |
| LL4 | `Feed`: the line has a time that changes | KILLED: "a hole that meets a limit of the exchange is permanent at once" |
| LL6 | `Feed`: a failure of a later hole passed over beside a limit | SURVIVED: the next flush tries that hole again and logs it |
| LL7 | `Feed`: only the symbol in the log | KILLED: "logs a limit of the exchange without a stack…" |
| LL8 | `HoleLoader`: a limit ends the attempts for the other holes | KILLED: "another hole after it is still tried" |
| LL9 | `Feed`: a limit not logged | KILLED: "a hole that meets a limit of the exchange is permanent at once" |
| CL1 | `cleanBefore`: a portion always deletes a whole hour | KILLED: "rounds the time down to a whole minute" |
| CL2 | `cleanBefore`: only one portion | KILLED: "keeps everything after the time as it was" |
| CL3 | `cleanBefore`: series forgotten; `BarStore`: cells forgotten | KILLED: "keeps everything after the time as it was" |
| CL4 | `cleanBefore`: the time not rounded | KILLED: "rounds the time down to a whole minute" |
| CL5 | `BarStore.deleteRange`: the end included | KILLED: "rounds the time down to a whole minute" |
| CL6 | `cleanBefore`: rows deleted only when the segments changed | KILLED: "ends the same when it was stopped after any portion" |
| CL7 | `cutBefore`: a segment that ends at the time deleted | KILLED: "keeps a segment that ends at the time itself…" |
| CL8 | `cutBefore`: the last segment deleted too | KILLED: "never deletes the last segment", both "a ticker silent for 8 days…" |
| CL9 | `cutBefore`: the last segment starts after its own end | KILLED: "never deletes the last segment" |
| CL10 | `cutBefore`: the segment across the time keeps its start | KILLED: "cuts the segment that spans the time and deletes those before it" |
| CL11 | `deleteRange` of bars, of series: every market | KILLED: "leaves the other markets alone" |
| CL12 | `BarCache`: a moved first start reads again | KILLED: "does not read again after old data was deleted…" |
| CL13 | `BarCache`: removed segments read again | KILLED: "does not read again after old data was deleted…" |
| CL14 | `BarCache`: a first segment that starts earlier counts as cut | KILLED: "reads again when the first two segments are joined" |
| CL15 | `Cleaner`: 7 days, or 1 min less than 7 days and 1 hour | KILLED: "deletes what is older than 7 days and 1 hour, for recorded and stopped tickers" |
| CL16 | `Cleaner`: only recorded tickers | KILLED: "deletes what is older than 7 days and 1 hour, for recorded and stopped tickers" |
| CL17 | `Cleaner`: at every call, or 1 ms after the hour | KILLED: "cleans at the start and then once an hour" |
| CL18 | `Recorder`: never cleans | KILLED: "cleans a ticker whose exchange is not connected, and shows its new start" |
| CL19 | `Cleaner`: no pause between portions | KILLED: "lets live trades in between two portions" |
| CL20 | `Cleaner`: a failure ends the cleaning, has no name, or is tried again at once | KILLED: "goes on with the next ticker when one fails, and tries again an hour later" |
| CL21 | `Cleaner`: goes on, or starts, after close | KILLED: "stops after close" (a start survived until the test closed the storage) |
| CL22 | `Recorder.close`: the cleaner not closed | KILLED: "does not touch the storage after it is closed in the middle of a cleaning" |
| CL23 | `Recorder`: the feed not told of a cut | KILLED: "a ticker silent for 8 days continues its segment" |
| CL24 | `Recorder`: stream without `after` | KILLED: "a ticker silent for 8 days goes on after its last trade when it is recorded again" |
| CL25 | `cleanBefore`: rank entries not deleted | KILLED: "keeps everything after the time as it was", "leaves the other markets alone", "deletes the rank entries of a stopped ticker…"; when they still count in the first row the cleaning never ends |
| CL26 | `cleanBefore`: rank entries not counted in the first row left | KILLED: "deletes the rank entries of a stopped ticker…" |
| CL27 | `cleanBefore`: rank entries deleted to 1 ms more, to 1 ms less, or all in the first portion | KILLED: "deletes the rank entries of a stopped ticker…" (1 ms less never ends) |
| CL28 | `RankStore`: `deleteBefore` or `firstTs` of every market | KILLED: "leaves the other markets alone", "deletes the rank entries of a stopped ticker…" (`firstTs` never ends) |
| CL29 | `cleanBefore`: series not counted in the first row left | survived until a test with series alone, then KILLED: "deletes series beside which no bar or rank entry is left…" |
| CL30 | `SeriesStore.deleteRange`: a series known at the end itself deleted | survived until a test with a series at that time, then KILLED: the same |
| CL31 | `Cleaner`: not due until a clock set back has caught up | KILLED: "goes on cleaning when the clock is set back by an hour or more" |
| CL32 | `Cleaner`: due after any step back, or only after one of more than an hour | KILLED: same |
| FH1 | `findHole`: a hole before the first segment | KILLED: "gives the same data as one pass when the stream breaks" |
| FH2 | `findHole`: exactly 1 h not tried, 1 h and 1 ms tried | KILLED: "finds a hole of exactly 1 h, but none of 1 ms more" |
| FH3 | `findHole`: holes of up to 2 h tried | KILLED: "a break of more than 1 h is a gap at once" |
| FH4 | `findHole`: given up 1 ms early or late, or 24 h after its start | KILLED: "gives up a hole 24 h after its end by the clock" |
| FH5 | `isShortHole`: every hole short, none short | KILLED: "ranks across a hole of 40 min after 3 failed attempts…", "waits for a short hole for attempts at 0, 30 and 90 s…" |
| FH6 | `Feed`: the first retry after 60 s | KILLED: "waits for a short hole for attempts at 0, 30 and 90 s…" |
| FH7 | `Feed`: the delay not doubled | KILLED: "tries a hole that keeps failing 30 s after its first failure…" |
| FH8 | `Feed`: a hole that ranking passed not tried again | KILLED: "ranks across a hole of 40 min after 3 failed attempts…" |
| FH9 | `warmupFrom`: goes on across every hole | KILLED: "a break of more than 1 h is a gap at once" |
| GO1 | `HoleLoader`: a batch after the cleaning written | KILLED: "writes nothing more of the hole when the exchange gives the rest…" |
| GO2 | `HoleLoader`: the rest written at the end | KILLED: "writes nothing more of the hole when the exchange ends…" |
| GO3 | `HoleLoader`: a failure after the cleaning counts | KILLED: "writes nothing more of the hole when the exchange fails…" |
| GO4 | `HoleLoader`: a failure after the cleaning counts when no batch came | KILLED: the same with 0 of 3 batches |
| G1 | `gapsOf`: the time before the data is a gap | KILLED: "holes in the period" |
| G2 | `unrecordedIn`: nothing when nothing is stored | KILLED: "unrecorded: nothing stored" |
| G3 | `levelsView`: the time before the data not missing | KILLED: "counts data that begins 5 min and 1 ms after the period…" |
| G4 | `levelsView`: always recorded | KILLED: "tells a period without any recording from one without trades" |
| G5 | `columnNote`: "Nothing recorded" left out | KILLED: "says in one line why the levels of a column are missing or partial" |
| G6 | `columnNote`: "No trades" while a part is missing | KILLED: "does not say that there were no trades while a part of the period is missing" |
| G7 | `statusNotes`: the start of the data is a warning | KILLED: "tells the start of the data from a gap…" |
| G9 | `columnNote`: "Not aligned" without levels | KILLED: "does not say that there were no trades while a part of the period is missing" |
| G10 | `columnNote`: the start of the data before a lost connection | KILLED: "says that the exchange is disconnected before it says since when there is data" |
| G11 | `columnNote`: a lost connection before "No trades" or "Nothing recorded" | KILLED: same |
| W1 | `status/helpers`: keep empty gaps | KILLED: "cuts the gaps of the service to the period" |
| W2 | `levels/helpers`: incomplete columns not listed | KILLED: "counts only aligned columns without long gaps…" |
| W3 | `format`: unknown shown as 0.0 | KILLED: "bps has no sign for zero and a dot for unknown" |
| W4 | `filters/constants`: labels on by default | KILLED: "keeps valid saved filters" |
| W5 | `tape/helpers`: add older rows | KILLED: "updates rows in place…" |
| W6 | `marks/helpers`: no fees | KILLED: "averages only finished marks"; the mean moved to the engine since, see MK1 |
| W7 | `Tiling/helpers`: splitter without the lower limit | KILLED: "moves a splitter within the limits of its two windows" |
| W8 | `filters/helpers`: steps of any market | KILLED: "offers the steps all shown markets have" |
| W9 | `markets/helpers`: 51 options | KILLED: "offers the tickers that contain the text by their volume… at most 50", "offers the recorded coins… at most 50" |
| W10 | `createStore`: notify unchanged values | KILLED: "tells its listeners about new values only" |
| W11 | `layout/helpers`: reopened levels above shown tapes only | KILLED: "puts reopened levels above hidden tapes too" |
| W12 | `layout/helpers`: new tape never right of the one before | KILLED (after f7a7ee1): "puts a new tape beside the tapes in the order of the columns" |
| W13 | `layout/helpers`: closed windows reopened | KILLED: three arrange tests |
| W14 | `createSaver`: changes accepted before the service answered | KILLED: "refuses a change before the service has answered and never sends it" |
| W15 | `pausedView`: same-ms rows not counted | KILLED: "counts a new series known in the same millisecond as the newest held row" |
| W16 | `summaryVolume`: no "≥" | KILLED: "shows a partial summary volume as at least the sum…" |
| W17 | `reactionOptions`: every size offered | KILLED: "offers only the reaction sizes of at least one step" |
| W18 | `smallestReaction`: a size equal to the step refused | KILLED: same |
| W19 | `smallestReaction`: no margin for returning | KILLED: "does not switch the size back and forth…" |
| W20 | `smallestReaction`: margin always | KILLED: "offers only the reaction sizes of at least one step" |
| W21 | `reactionOptions`: 80 bps instead of "1 step" | KILLED: same |
| W22 | `reactionOf`: always the smallest size | KILLED: "uses the smallest size offered while the remembered one is too small…" |
| W23 | `reactionOptions`: every size offered before the first status | KILLED: same |
| W24 | `smallestReaction`: an unknown price kept as "every size too small" (the behaviour of a03cab1) | KILLED: "offers one step while no price is known, and then every size that fits without a margin" |
| W25 | `smallestReaction`: an unknown price forgets the last limit | KILLED: same |
| W26 | `reactionOptions`: the remembered size while no price is known | KILLED: same |
| W27 | `nextTip`: a new text starts the delay again | KILLED: "stays open and follows the text while its element is entered" |
| W28 | `nextTip`: entering the same element starts over | KILLED: "stays dismissed until another element is entered" |
| W29 | `nextTip`: any leave closes | KILLED: "is closed only by what opened it" |
| W30 | `nextTip`: the next element always waits | KILLED: "shows the next element at once while open…" |
| W31 | `chosenAfter`: market not compared | KILLED: "forgets the chosen level when the same level of the same market is chosen again…" |
| W32 | `chosenAfter`: never forgets | KILLED: same |
| W33 | `markedNote`: no shift | KILLED: "names the marked level at the prices of the market…" |
| W34 | `markedNote`: chosen and pointed at swapped | KILLED: same |
| W35 | `standingChoice`: step not compared | KILLED: "is gone with another step: level 952 of 50 is 47600–47650" |
| W36 | `standingChoice`: reference not compared | KILLED: "is gone with another reference, also at the same step" |
| W37 | `standingChoice`: market not looked for | KILLED: "is gone when its market is not shown or has no levels" |
| W38 | `lineOf`: always the line at the time of the choice | KILLED: "moves to another line when the shift of its market changes…" |
| W39 | `lineOf`: the market's own level while the levels load | KILLED: same |
| W40 | `nextScroll`: loading does not make a scroll due (the old defect) | KILLED: "comes again when new levels have loaded, not on the old ones" |
| W41 | `nextScroll`: range not compared | KILLED: "comes once for another range of the same levels" |
| W42 | `nextScroll`: does not wait for the line | KILLED: "waits for the line of the price" |
| W43 | `nextScroll`: the user ignored | KILLED: "is given up when the user acts before the line comes…" |
| W44 | `nextScroll`: given up also while the levels load | KILLED: "is not given up when the user acts while the levels load" |
| W45 | `nextScroll`: scrolls whenever the price has a line | KILLED: "comes once for the levels, whatever the price does later" |
| W46 | `nextScroll`: following does not look at the view | KILLED: "comes each time the line is out of view…" |
| W47 | `nextScroll`: following scrolls also with the line in view | KILLED: same |
| W48 | `nextScroll`: a line out of view is followed with the option off | KILLED: "does not come when following is off…" |
| W49 | `nextScroll`: following moves the table under the user | KILLED: "waits while the user is at the lines…" |
| W50 | `nextScroll`: the scroll for new levels comes under the user while following | KILLED: "does not come under the user for new levels or another range either" |
| W51 | `nextScroll`: turning it on waits for the user to leave | KILLED: "comes at once when turned on, even under the user…" |
| W52 | `nextScroll`: following scrolls without a line of the price | KILLED: "does nothing while the price has no line…" |
| W53 | `isOutOfView`: a line under the heads counts as in view | KILLED: "finds a line out of view…" |
| W54 | `scrollTo`: under the heads of a low window | KILLED: "brings a line to the middle…" |
| W55 | `filters/constants`: following on by default | KILLED: "remembers that the levels follow the price…" |
| W56 | `parseFilters`: the saved option dropped | KILLED: same |
| W57 | `proxy`: no guard | KILLED: "refuses … to other hosts and other sites" |
| W58 | `proxy`: parameters dropped | KILLED: "passes requests for the API on to the service, with their parameters" |
| W59 | `proxy`: every path passed on | KILLED: "draws the page itself" |
| W60 | `liveStream`: never opened again | KILLED: "connects again after an error answer…" |
| W61 | `liveStream`: opened again also while the browser does it | KILLED: "connects again after an error answer…" |
| W62 | `liveStream`: opened again after the last listener left | KILLED: "does not connect again when nothing shows live data any more" |
| W63 | `polling`: repeated for ever | KILLED: "asks again a while after each answer, and no more once there is nothing to wait for" |
| W64 | `polling`: first request also in a hidden tab | KILLED: "does not ask for a new key in a hidden tab before it is shown" |
| W65 | `polling`: nothing asked when the tab is shown | KILLED: "asks nothing while the tab is hidden, and what is due when it is shown" |
| W66 | `polling`: asks when shown although not due | KILLED: "asks nothing while the tab is hidden, and what is due when it is shown" |
| W67 | `polling`: answers of old keys kept | KILLED: "aborts the request of the old key and drops its answer" |
| W68 | `polling`: retry after 6 s | KILLED: "tries again after 5 s what is asked for only once" |
| W69 | `polling`: retry always after 5 s | KILLED: "keeps the last answer and tells the error until a retry succeeds" |
| W70 | `createQueryClient`: `retry: 1` | KILLED: "asks in the browser until the service answers, however often it fails" |
| W71 | `createQueryClient`: repeated on the server too | KILLED: "asks once on the server, so that the page does not wait" |
| W72 | `layoutStateOf`: ready with the layout of the page (as `isSuccess`) | KILLED: "shows the layout that came with the page, but is not ready before the service has answered" |
| W73 | `layoutQuery`: without `refetchOnMount: 'always'`, so not asked for with the clock of the browser behind the server | KILLED: "shows the layout that came with the page, but is not ready before the service has answered" |
| W74 | `layoutStateOf`: a failure not told | KILLED: "shows the layout that came with the page, but is not ready before the service has answered" |
| W75 | `repeatUnless`: acts while held | KILLED: "does not act while held, and goes on at the next turn once let go" |
| W76 | `fluidBoxesOf`: a gap too little | KILLED: "places windows by shares of an area not measured yet as it does in a measured one" |
| W77 | `parseFilters`: a market expected (the old defect) | KILLED: "has no coin while nothing is recorded, and then takes the first one recorded" |
| W78 | `visitKeys`: the time alone (the old defect) | KILLED: "gives visits of the same second keys of their own, which newer visits do not change" |
| W79 | `visitKeys`: counted from the newest | KILLED: "gives visits of the same second keys of their own, which newer visits do not change" |
| W80 | `saveFilters`: a refused write throws (the old defect) | KILLED: "goes on when the storage is full" |
| W81 | `readFilters`: a refused read throws (the old defect) | KILLED: "goes on when the browser blocks the storage, which throws at its name already" |
| W82 | `levelsQuery`: `askedAt` taken when the answer arrives | KILLED: "asks again when the period ended between a request and its answer, and then no more" |
| W83 | `levelsQuery`: an ended period taken for a running one before its first answer (the old defect) | KILLED: "tries again after 5 s when the levels of a period that has ended do not load" |
| W84 | `seriesQuery`: connections left out of the key | KILLED: "reads the tape again after a new connection and after loading, keeping its rows meanwhile" |
| W85 | `seriesQuery`: loading left out of the key | KILLED: "reads the tape again after a new connection and after loading, keeping its rows meanwhile" |
| W86 | `seriesQuery`: rows of another tape shown while loading | KILLED: "reads the tape again after a new connection and after loading, keeping its rows meanwhile" |
| W87 | `createQueryClient`: new data told in a later task (the default) | KILLED: "tells of changed data before the screen is drawn, not in a later task" |
| W88 | `request`: the server waits 5 s | KILLED: "gives up on the server after 2 s without an answer, so that the page still opens" |
| W89 | `seriesQuery`: series that arrive before the answer dropped | KILLED: "keeps the series that arrive while the stored rows are loading, then stops listening" |
| W90 | `followTape`: minimum size ignored | KILLED: "keeps the series that arrive while the stored rows are loading, then stops listening" |
| W91 | `followTape`: other markets let in | KILLED: "keeps the series that arrive while the stored rows are loading, then stops listening" |
| W92 | `seriesQuery`: the listener left after the answer | KILLED: "keeps the series that arrive while the stored rows are loading, then stops listening" |
| R1 | `Labeler`: no warm-up | KILLED: both label tests |
| R2 | `Labeler`: reversal at 70 % lost | KILLED: "labels pushed, then reverted" |
| R3 | `OutcomeTracker`: lag limit × 100 | KILLED: "skips a case with a hole in the data" |
| R4 | `costs`: fee 4 bps | KILLED: "charges the fee and the slippage on entry and on exit" |
| R5 | `hourlyDrift`: hours counted from `fromTs` | KILLED: "groups moves by the UTC hour also when the data does not start at midnight" |
| R6 | `blockBootstrap`: each block weighs 1 | KILLED: "gives a zero-width interval…", "weighs each block by its cases…" |
| R7 | `blockBootstrap`: lower tail at 5 % | KILLED: "spans about two standard errors…" |
| R8 | `replay`: missing archive treated as empty | KILLED: "stops with the day and ticker when an archive is missing…" |
| R9 | `replay`: skipped ids counted from the first trade | KILLED: "passes every trade of the days…", "counts the ids skipped…" |
| B1 | `TapeRow`: the price before the series | KILLED: "shows the recorded ticker with its tape and levels" |
| B2 | `VolumeBar`: sells left out | KILLED: "shows the recorded ticker with its tape and levels" |
| B3 | `Ingest.push`: finished series dropped | KILLED: "shows the recorded ticker with its tape and levels" |
| B4 | `startService`: live updates without series | KILLED: "adds a live trade to the tape" |
| B5 | `useTape`: live series not added | KILLED: "adds a live trade to the tape" |
| B6 | `useFilters`: filters not saved | KILLED: "keeps the smallest size of the tape after a reload" |
| B7 | `seriesQuery`: minimum size not sent | KILLED: "keeps the smallest size of the tape after a reload" |
| B8 | `LayoutFile.write`: writes nothing | KILLED: "keeps windows moved, resized and closed after a reload" |
| B9 | `useLayout`: a closed window not remembered as closed | KILLED: "keeps windows moved, resized and closed after a reload" |
| B10 | `Tiling`: a drop ignored | KILLED: "keeps windows moved, resized and closed after a reload" |
| B11 | `Tiling`: a resize ignored | KILLED: "keeps windows moved, resized and closed after a reload" |
| B12 | `startService`: the origin of the interface not allowed | KILLED: "keeps windows moved, resized and closed after a reload" |
| B13 | `gapsOf`: no gaps | KILLED: "shows the gap as a gap" |
| B14 | `bps`: unknown as `0.0` | KILLED: "shows the gap as a gap" |
| B15 | `summaryVolume`: no "≥" | KILLED: "shows the gap as a gap" |
| B16 | `App`: the terminal drawn on the server too, an error of hydration | KILLED: every browser test |
| B17 | `proxy`: guard of another port | KILLED: every browser test |
| B18 | `Ingest.push`: bars and levels no longer counted once ranking has started | KILLED: "adds a live trade to the tape" |
| B19 | `levelsQuery`: asked for only once | KILLED: "adds a live trade to the tape" |
| B20 | `moveWindow`: always swaps | KILLED: "keeps windows moved, resized and closed after a reload" |
| B21 | `levelRows`: held and broken not counted | KILLED: "shows the recorded ticker with its tape and levels" |
| B22 | `LevelsGrid`: a click does nothing | KILLED: "lists the visits and series of a level that is clicked, and marks it in the tape" |
| B23 | `StatusMark`: the gap not named | KILLED: "shows the gap as a gap" |
| B24 | `Feed`: the price before a gap carried across it | KILLED: "shows the gap as a gap" |
| B25 | `time`: hours in UTC | KILLED: "shows the recorded ticker with its tape and levels" |
| B26 | `handleStop`: closing the storage fails | KILLED: every browser test |
| B27 | `handleStop`: ends with code 3 | KILLED: every browser test |
| B28 | `TapeWindow`: the chosen level taken for one pointed at | KILLED: "lists the visits and series of a level that is clicked, and marks it in the tape" |
| B29 | `TileFrame`: a window without its name | KILLED: "names every window after its title for a screen reader" |
| B30 | `TileFrame`: the close button without the name of its window | KILLED: "names every close button after the window it closes" |
| B31 | `Tiling`: orientation of the splitters swapped | KILLED: "names every splitter after the windows it resizes" |
| B32 | `TapeRow`: every mark read as the chosen level | KILLED: "says which rows of the tape are marked, not only by their colour" |
| MK1 | `marksView`: fees not subtracted | KILLED: "gives the mean after fees and the share of correct marks for each horizon" |
| MK2 | `marksView`: a move of exactly the fees is correct | KILLED: "gives the mean after fees and the share of correct marks for each horizon" |
| MK3 | `marksView`: no margin for rounding | KILLED: "does not take a move of exactly the fees for a correct one because of rounding" |
| MK4 | `marksView`: an unknown move counts as zero | KILLED: "gives the mean after fees and the share of correct marks for each horizon" |
| MK5 | `marksView`: zero instead of unknown with nothing to count | KILLED: "gives the mean after fees and the share of correct marks for each horizon" |
| MK6 | `marksView`: all tickers are only the one shown | KILLED: "counts the marks of a ticker that is not recorded under all tickers only" |
| MK7 | `marksView`: the ticker shown gets the marks of all | KILLED: "counts the marks of a ticker that is not recorded under all tickers only" |
| MK8 | `marksView`: the ticker shown counted twice in all | KILLED: "gives the mean after fees and the share of correct marks for each horizon" |
| MK9 | `params`: `MARK_FEES_BPS` 5 | KILLED: "gives the mean after fees and the share of correct marks for each horizon" |
| MK10 | `share`: rounded down | KILLED: "writes a share as a whole percent…" |
| MK11 | `share`: unknown as 0% | KILLED: "writes a share as a whole percent…" |
| MK12 | `hasNothing`: only the marks of this ticker looked at | KILLED: "has nothing to show only when this ticker has no marks and no ticker has a result" |
| MK13 | `hasNothing`: only the results of all looked at | KILLED: "has nothing to show only when this ticker has no marks and no ticker has a result" |
| MK14 | `hasNothing`: one horizon without results is enough | KILLED: "has nothing to show only when this ticker has no marks and no ticker has a result" |
| MK15 | `MarkStore.unkept`: exactly 27 h not included | KILLED: "keeps a result 27 h after its mark, not a ms earlier" |
| MK16 | `keepResults`: after 26 h | KILLED: "keeps a result 27 h after its mark, not a ms earlier" |
| MK17 | `keepResults`: after 28 h | KILLED: "keeps a result 27 h after its mark, not a ms earlier" |
| MK18 | `MarkStore.unkept`: marks of every market | KILLED: "leaves the marks of other markets alone" |
| MK19 | `MarkStore.unkept`: kept marks given again | KILLED: "keeps an unknown move only when its prices may be deleted…" |
| MK20 | `listMarks`: kept moves ignored | KILLED: "gives kept moves as they are" |
| MK21 | `movesOf`: zero without a price | KILLED: "a mark enters one second later and exits after the horizon" |
| MK22 | `keepResults`: no transaction | KILLED: "keeps all results that are due or none" |
| MK23 | `Cleaner`: results not kept | KILLED: "keeps the results of marks before it deletes their prices" |
| MK24 | `Cleaner`: results kept after the deletion | KILLED: "keeps the results of marks before it deletes their prices" |
| MK25 | `Cleaner`: the clock read again for each ticker | KILLED: "counts the age of a mark to the time at which the cleaning began" |
| MK26 | `Cleaner`: a ticker begun after close | KILLED: "stops after close" |
| MK27 | `migrations`: step 5 empties the table of marks | KILLED: "keeps the marks of a version 4 database, their results not kept yet" |
| MK28 | `routes`: DELETE of `/api/marks` answers with the plain list of marks | KILLED: "adds a mark at the current time, not at the last trade, and deletes it" |
| MK29 | `listMarks`: a price exactly 10 s late is too late | KILLED: "takes a price up to 10 s after the needed time: an exit 10 s late counts" |
| MK30 | `listMarks`: 11 s late still counts | KILLED: "takes a price up to 10 s after the needed time: an entry 11 s late does not" |
| MK31 | `listMarks`: no limit for the exit | KILLED: "takes a price up to 10 s after the needed time: an exit 11 s late does not" |
| MK32 | `Cleaner`: prices deleted although keeping the results failed | KILLED: "deletes no prices of a ticker whose results cannot be kept…" |
| MK33 | `Cleaner`: such a failure ends the whole cleaning | KILLED: "deletes no prices of a ticker whose results cannot be kept…" |
| MK34 | `Cleaner`: such a failure is tried again at once, or only two hours later | KILLED: "deletes no prices of a ticker whose results cannot be kept…" |
| MK35 | `Cleaner`: results kept only of recorded tickers | KILLED: "keeps the results of marks before it deletes their prices" |
| MK36 | `Cleaner`: logged without the name of the ticker | KILLED: "deletes no prices of a ticker whose results cannot be kept…" |
| MK37 | `MarkStore.unkept`: marks of any age | KILLED: "keeps a result 27 h after its mark, not a ms earlier" |
| MK38 | `listMarks`: unknown until kept | KILLED: "calculates a result at every look until it is kept…" |
| MK39 | `Recorder`: the cleaning is not started | KILLED: "cleans a ticker whose exchange is not connected, and shows its new start" |
| MK40 | `Cleaner`: the marks are deleted with the prices | KILLED: "keeps the results of marks before it deletes their prices" |
| MK41 | `movesOf`: exit at the last price of the second | KILLED: "enters and exits at the first price of a second, not at its last, highest or lowest" |
| MK42 | `movesOf`: entry at the last price of the second | KILLED: "enters and exits at the first price of a second, not at its last, highest or lowest" |
| MK43 | `keepResults`: unknown moves kept at 27 h, the rule before the review | KILLED: "does not keep a result as unknown while the clock is ahead" |
| MK44 | `keepResults`: a mark exactly at the limit still open, or one 1 ms after it kept | KILLED: "keeps an unknown move only when its prices may be deleted…" |
| MK45 | `keepResults`: unknown moves never kept | KILLED: "keeps an unknown move only when its prices may be deleted…" |
| MK46 | `keepResults`: known moves wait for the limit too | KILLED: "keeps a result 27 h after its mark, not a ms earlier" |
| MK47 | `keepResults`: one known move is enough | KILLED: "keeps an unknown move only when its prices may be deleted…" |
| MK48 | `Cleaner`: the clock read again for the limit of each ticker | KILLED: "counts the age of a mark to the time at which the cleaning began" |
| MK49 | `Cleaner`: results kept to a limit 1 h before that of the deletion | KILLED: "keeps an unknown move with the first cleaning that may delete its prices, before they go" |
| MK50 | `Cleaner`: results kept to the time of the cleaning as the limit | KILLED: "keeps an unknown move with the first cleaning that may delete its prices, before they go" |
| MK51 | `movesOf`: the 10 s counted from the next whole second | KILLED: "counts the 10 s from the needed time within a second: 10.5 s does not"; survived before this test |
| CT1 | `inUnit`: sizes not divided | KILLED: "gives live trades in the unit, the rest of them unchanged" |
| CT2 | `inUnit`: every trade passed as next | KILLED: "gives live trades in the unit, the rest of them unchanged" |
| CT3 | `inUnit`: trades of a hole not converted | KILLED: "gives the trades of a hole in the unit, in the same batches" |
| CT4 | `inUnit`: price not rounded | KILLED: "rounds away the errors of the conversion" |
| CT5 | `inUnit`: the last stored trade not passed on | KILLED: "passes everything but the trades as it is" |
| CT6 | `Recorder`: a market recorded without its unit | KILLED: "records a ticker in the unit of another exchange, also after a restart" |
| CT7 | `Recorder`: the ticker in the other unit goes on | KILLED: "records a ticker in one unit at a time, the old one stopped before the new one starts" |
| CT8 | `Recorder`: the same symbol of other venues stops too | KILLED: "records a ticker in one unit at a time, the old one stopped before the new one starts" |
| CT9 | `Recorder`: stopped only in the storage | KILLED: "records a ticker in one unit at a time, the old one stopped before the new one starts" |
| CT10 | `Recorder`: a ticker whose start failed stays recorded | KILLED: "leaves a ticker stopped when its start fails, so that the others start again" |
| CT11 | `Recorder`: an empty list kept | KILLED: "keeps a list of tickers for 10 min, but asks again after an empty one" |
| CT12 | `Recorder`: a list kept 1 ms longer | KILLED: "keeps a list of tickers for 10 min, but asks again after an empty one" |
| CT13 | `Feed`: the unit left out of the log | KILLED: "names the unit of a converted ticker in the log" |
| CT14 | `MarketStore`: the base step follows the price | KILLED: "keeps a ticker in two units apart, each with its id and base step" |
| CT15 | `migrations`: step 6 keeps a ticker unique without its scale | KILLED: "keeps the tickers of a version 5 database with their data, each in the unit of its exchange" |
| CT16 | `migrations`: step 6 gives new ids | KILLED: "keeps the tickers of a version 5 database with their data, each in the unit of its exchange" |
| CT17 | `migrations`: step 6 records stopped tickers again | KILLED: "keeps every row of a version 5 database, those of tickers that the upgrade stops too"; survived before this test |
| CT18 | `migrations`: step 7 deletes the series of stopped tickers | KILLED: "keeps every row of a version 5 database, those of tickers that the upgrade stops too" |
| CT19 | `migrations`: step 7 stops nothing | KILLED: "leaves only the USD-M tickers of Binance recorded in a database of version 6, and keeps all data" |
| CT20 | `migrations`: step 7 stops USD-M of Binance too | KILLED: "leaves only the USD-M tickers of Binance recorded in a database of version 6, and keeps all data" |
| CT22 | `CoinStore`: old coins stay stored | KILLED: "replaces the chosen coins, and tells a count of zero from none" |
| CT23 | `CoinStore`: the count not stored | KILLED: "stops a coin on all exchanges after 72 h below the lower limit, also over a restart" |
| CT24 | `CoinStore`: deleted outside the transaction | KILLED: "keeps the chosen coins when they cannot be replaced" |
| CT25 | `nextCoins`: only the last ticker of a coin counts | KILLED: "adds up the turnover of the crypto tickers of a coin" |
| CT26 | `nextCoins`: an unknown underlying counts as crypto | KILLED: "adds up the turnover of the crypto tickers of a coin" |
| CT27 | `nextCoins`: a coin that is not listed is not below | KILLED: "takes a coin without a turnover as below the lower limit" |
| CT28 | `nextCoins`: in only above $100M | KILLED: "takes in a coin from the upper limit on" |
| CT29 | `nextCoins`: exactly $50M is below | KILLED: "counts nothing for a chosen coin that is not below the lower limit" |
| CT30 | `nextCoins`: out only after more than 72 h | KILLED: "drops a coin after 72 h of hourly checks below the lower limit" |
| CT31 | `nextCoins`: a check at the limit keeps the count | KILLED: "starts the count again after one check at the lower limit" |
| CT32 | `nextCoins`: a break of exactly 2 h does not count | KILLED: "counts a break between checks only up to 2 h" |
| CT33 | `nextCoins`: a longer break counts whole | KILLED: "counts a break between checks only up to 2 h" |
| CT34 | `nextCoins`: a clock set back takes from the count | KILLED: "counts nothing when the clock was set back" |
| CT35 | `matchCoin`: `1M` not read as a multiplier | KILLED: "reads 1MBABYDOGE as 1000000 of BABYDOGE" |
| CT36 | `matchCoin`: the scale the wrong way round | KILLED: "converts to 1000PEPE the prices of PEPE by 1000" |
| CT37 | `matchCoin`: a ratio of exactly 1.5 refused | KILLED: "compares the prices 150 and 100" |
| CT38 | `matchCoin`: the ratio not rounded | KILLED: "compares the prices 2.1 and 1.4"; survived the pairs used before, whose ratio is exactly 1.5 in floating point too |
| CT39 | `matchCoin`: only a higher price compared | KILLED: "compares the prices 59.1 and 113.27" |
| CT40 | `CoinChooser`: stocks of the same name recorded with the coin | KILLED: "does not take a stock of Binance for the chosen coin of the same name" |
| CT41 | `CoinChooser`: the turnover of a coin no longer listed is unknown | KILLED: "starts no ticker of a coin whose price Binance no longer gives, and keeps the recorded ones" |
| CT42 | `CoinChooser`: the stored count ignored after a start | KILLED: "stops a coin on all exchanges after 72 h below the lower limit, also over a restart" |
| CT43 | `CoinChooser`: the price compared in the unit of its exchange | KILLED: "records a ticker in another unit of the coin in that of Binance" |
| CT44 | `CoinChooser`: the least traded ticker gives the price | KILLED: "compares the price of a new ticker with that of the most traded one on Binance" |
| CT45 | `CoinChooser`: a refused ticker logged at every check | KILLED: "compares the price of a new ticker with that of the most traded one on Binance" |
| CT46 | `CoinChooser`: a refused ticker never compared again | KILLED: "compares the price of a new ticker with that of the most traded one on Binance" |
| CT47 | `CoinChooser`: a recorded ticker stopped by its price | KILLED: "does not stop a ticker of a coin chosen before by its price, also after a restart" |
| CT48 | `CoinChooser`: the ticker goes to the less traded of two units | KILLED: "gives a ticker to the more traded of two units of one coin, and those of Binance to their own" |
| CT49 | `CoinChooser`: a recorded ticker found by its symbol without its scale | KILLED: "stores a ticker apart when its exchange begins to count it in another unit"; survived before this test |
| CT50 | `CoinChooser`: an empty list taken for no tickers | KILLED: "leaves an exchange as it is while its list fails, and brings the others up to date" |
| CT51 | `CoinChooser`: no coin listed when the list of Binance fails | KILLED: "changes nothing anywhere while the list of Binance fails" |
| CT52 | `CoinChooser`: a list of Binance without crypto taken as it is | KILLED: "changes nothing anywhere while the list of Binance has no crypto" |
| CT53 | `CoinChooser`: the error gone when the next check begins | KILLED: "shows the error of a check until another one has succeeded, not only begun"; survived before this test |
| CT54 | `CoinChooser`: a list that failed taken for no tickers | KILLED: "leaves an exchange as it is while its list fails, and brings the others up to date" |
| CT55 | `CoinChooser`: the exchanges after one that failed left out | KILLED: "leaves an exchange as it is while its list fails, and brings the others up to date" |
| CT56 | `CoinChooser`: a check at every tick | KILLED: "checks again an hour after a check that succeeded, not before" |
| CT57 | `CoinChooser`: a failed check repeated after 1 h | KILLED: "names a ticker that cannot start, starts the others, and tries it again after 5 min" |
| CT58 | `CoinChooser`: a failed check repeated after 4 min | KILLED: "changes nothing anywhere while the list of Binance fails" |
| CT59 | `CoinChooser`: the coins stored after a close | KILLED: "changes nothing after a close while the list of Binance is awaited" |
| CT60 | `CoinChooser`: the next ticker started after a close | KILLED: "lets live trades in between two starts, and starts nothing after a close there" |
| CT61 | `CoinChooser`: two checks at once | KILLED: "does one check at a time" (never ends, stopped by the limit of 5 s) |
| CT62 | `CoinChooser`: a ticker that cannot start ends the check | KILLED: "names a ticker that cannot start, starts the others, and tries it again after 5 min" |
| CT63 | `CoinChooser`: tickers that are not wanted go on | KILLED: "stops recorded tickers of other coins, but not those of an exchange that is not connected" |
| CT64 | `CoinChooser`: missing tickers not started | KILLED: "records all tickers of a crypto coin that reaches the upper limit on Binance" |
| CT65 | `CoinChooser`: tickers of an exchange that lists none of the wanted ones go on | KILLED: "stops a ticker that is no longer listed, and goes on with it when it is back" |
| CT67 | `CoinChooser`: coins that are not chosen recorded elsewhere | KILLED: "stops a coin on all exchanges after 72 h below the lower limit, also over a restart" |
| CT68 | `CoinChooser`: zero before the first check | KILLED: "shows the stored coins without a turnover before the first check after a start" |
| CT69 | `CoinChooser`: a check with a failure counts as complete | KILLED: "tells the time of the last check in which nothing failed, since the start of the service" |
| CT70 | `hyperliquid/tickers`: `kPEPE` keeps its name | KILLED: "offers listed perpetuals, the most traded first" |
| CT71 | `bybit/tickers`: `SHIB1000` keeps its name | KILLED: "puts a multiplier that follows the name of the coin in front of it" |
| CT72 | `binance/tickers`: everything is crypto | KILLED: "tells crypto from stocks by the underlying, when the exchange names it" |
| CT73 | `binance/tickers`: the next quarter of USD-M left out | KILLED: "offers quarterly futures settled in dollars, the next quarter too" |
| CT74 | `binance/tickers`: other quotes than dollars offered | KILLED: "keeps trading dollar tickers, the most traded first" |
| CT75 | `coinLimits`: 2 days by default | KILLED: "takes $100M, $50M and 3 days when nothing is set" |
| CT76 | `coinLimits`: zero accepted | KILLED: "refuses a value of TAPELOG_COIN_OUT_USD that is not a positive number" |
| CT77 | `coinLimits`: an equal lower limit refused | KILLED: "refuses a lower limit above the upper one, but not an equal one" |
| CT78 | `coinLimits`: a lower limit above accepted | KILLED: "refuses a lower limit above the upper one, but not an equal one" |
| CT79 | `startService`: the timer runs no check | KILLED: "checks the coins at the start and every hour, by the limits of the environment" |
| CT80 | `startService`: the stop does not reach the check | KILLED: "starts and writes nothing when it is stopped while a check waits for Binance" |
| CT81 | `startService`: the check gets the default limits | KILLED: "checks the coins at the start and every hour, by the limits of the environment" |
| CT82 | `startService`: limits read after the database is locked | KILLED: "refuses a wrong turnover limit before it touches a database" |
| CT83 | `handleStop`: the check closed after the recorder | KILLED: "saves the last trades, stops the readers, closes the database, unlocks it and exits" |
| CT88 | `routes`: the errors left out of `/api/coins` | KILLED: "gives the chosen coins" |
| CT89 | the four `tickers`: a ticker that is missing in the prices left out | KILLED: "keeps trading dollar tickers, the most traded first, one without a price too", "lists a live swap…", "lists a trading perpetual…", "lists a perpetual without a price…" |
| CT90 | `binance/tickers`: a price of 0 taken as a price | KILLED: "tells what is missing from an answer apart from zero" |
| CT91 | the four `tickers`: a missing or empty turnover is 0 | KILLED: as CT89, for Binance "tells what is missing from an answer apart from zero" |
| CT93 | `binance`, `okx`, `bybit/tickers`: a missing tick size is 0 | KILLED: the tests of CT91 |
| CT94 | `readNumber`: an empty text is 0 | KILLED: "tells what is missing from an answer apart from zero" |
| CT95 | `readPositive`: 0 is a price | KILLED: "goes on with a ticker of which OKX gives a price of 0", so for each exchange |
| CT96 | `nextCoins`: a turnover not known whole counts as below | KILLED: "neither counts nor ends the time of a coin that may be below the lower limit or not" |
| CT97 | `nextCoins`: it ends the count | KILLED: "neither counts nor ends the time of a coin that may be below the lower limit or not" |
| CT98 | `nextCoins`: the coin leaves with it | KILLED: "neither counts nor ends the time of a coin that may be below the lower limit or not" |
| CT99 | `nextCoins`: it moves the time of the check on | KILLED: "neither counts nor ends the time of a coin that may be below the lower limit or not" |
| CT100 | `turnoverOf`: an unknown turnover not noted | KILLED: "tells a coin whose turnover is not known whole, and never takes what is missing for zero" |
| CT101 | `nextCoins`: a known part at $50M does not end the count, or only one above it | KILLED: "decides by the known part of a turnover when that reaches a limit" |
| CT102 | `nextCoins`: a coin comes in with an unknown turnover, or not by a known part of $100M | KILLED: "decides by the known part of a turnover when that reaches a limit" |
| CT103 | `CoinChooser`: a ticker without a price dropped from the list | KILLED: "goes on with a ticker of which Binance gives no row" and the others of its table |
| CT104 | `CoinChooser`: a list without any price taken as it is | KILLED: "takes a list without any price for a failure of the exchange" |
| CT105 | `CoinChooser`: a recorded ticker of a coin not decided stops | KILLED: "goes on with a recorded ticker while it is unknown whether its coin is to be chosen" |
| CT106 | `CoinChooser`: a ticker without a price starts | KILLED: "does not start a ticker without a price, and starts it once it has one" |
| CT107 | `CoinChooser`: a ticker without a tick size starts | KILLED: "neither starts a ticker without a tick size nor stops a recorded one, and names it" |
| CT108 | `CoinChooser`: a ticker starts elsewhere without a price on Binance | KILLED: "starts nothing elsewhere of a coin whose price Binance does not give, until it does" |
| CT109 | `CoinChooser`: a ticker gone from the list goes on while its coin is chosen | KILLED: "goes on with a ticker of which Binance gives no row" and the others of its table |
| CT110 | `CoinChooser`: the known part shown as the turnover | KILLED: "keeps the count of a coin of which Binance gives an empty turnover, and shows no turnover" |
| CT111 | `CoinChooser`: a ticker of Binance starts with an unknown turnover although its coin is not chosen | KILLED: "neither starts nor names tickers without a price or turnover of a coin that is not chosen" |
| CT112 | `CoinChooser`: nothing missing on Binance named | KILLED: "goes on with a ticker of which Binance gives no row" and the others of its table |
| CT113 | `CoinChooser`: a missing turnover of Binance not named | KILLED: "keeps the count of a coin of which Binance gives an empty turnover, and shows no turnover" |
| CT114 | `CoinChooser`: a missing turnover named on every exchange | KILLED: "does not start a ticker without a price, and starts it once it has one" |
| CT115 | `CoinChooser`: nothing missing on another exchange named, or no missing price | KILLED: "goes on with a ticker of which OKX gives no row" and the others of its table |
| CT116 | `CoinChooser`: a missing tick size not named | KILLED: "neither starts a ticker without a tick size nor stops a recorded one, and names it" |
| CT117 | `CoinChooser`: what is missing logged, but no error of the check | KILLED: "starts nothing elsewhere of a coin whose price Binance does not give, until it does" |
| CT118 | `CoinChooser`: the check after 5 min uses the list of before | KILLED: "goes on with a ticker of which Binance gives no row" and the others of its table |
| CT119 | `CoinChooser`: the check comes only after 6 min; after 4 min | KILLED: "goes on with a ticker of which Binance gives no row" and the others of its table; "changes nothing anywhere while the list of Binance fails" |
| CT120 | `CoinChooser`: every crypto ticker of Binance named, or every one of another exchange | KILLED: "neither starts nor names tickers without a price or turnover of a coin that is not chosen" |
| CT121 | `CoinChooser`: a recorded ticker of a coin not decided named | KILLED: "goes on with a recorded ticker while it is unknown whether its coin is to be chosen" |
| CT122 | `CoinChooser`: a ticker moves to another unit without its price, its tick size, the price on Binance or the whole turnover (four mutants) | KILLED: "moves no ticker to another unit of its coin on a turnover or price that is unknown" |
| CT123 | `CoinChooser`: the old unit kept when the exchange counts in another one | KILLED: "stops a ticker that its exchange counts in another unit from now on, also without a price" |
| CT124 | `CoinChooser`: the reference price taken from all tickers of Binance, stocks too | KILLED: "compares prices with the coin of Binance, not with a stock of its name that turns over more" |
| CT124 | `Recorder`: a ticker without a price offered, or one without a turnover | KILLED: "does not offer a ticker without a price, and asks again after a list with none" |
| CT126 | `Recorder`: a list without any price kept | KILLED: "does not offer a ticker without a price, and asks again after a list with none" |
| US1 | `migrations`: step 8 stops nothing | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US2 | `migrations`: step 8 stops only spot | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US3 | `migrations`: step 8 stops only COIN-M | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US4 | `migrations`: step 8 stops every ticker | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US5 | `migrations`: step 8 stops USD-M tickers with the symbol of a spot one too | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US6 | `migrations`: step 8 deletes the marks of spot and COIN-M | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US7 | `migrations`: step 8 deletes their bars | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US8 | `Cleaner`: only recorded tickers cleaned | KILLED: "keeps the mark of a stopped ticker with its result when its prices go" and others |
| US9 | `routes`: `POST /api/markets` answered | KILLED: "neither starts nor stops a ticker, and goes on after a page of an old version asks for it" |
| US10 | `routes`: `DELETE /api/markets` answered | KILLED: "neither starts nor stops a ticker, and goes on after a page of an old version asks for it" |
| US11 | `startService`: Bybit not connected | KILLED: "connects the four exchanges, Binance first" |
| US12 | `parseAggTrades`: `True` read as a buy | KILLED: "reads the aggressor side in either spelling of true" |
| US13 | `withoutType`: every type taken for USD-M | KILLED: "forgets a saved view of another market type whole…" |
| US14 | `withoutType`: only spot forgotten | KILLED: "forgets a saved view of another market type whole…" |
| US15 | `withoutType`: the hidden columns of a spot view kept | KILLED: "forgets a saved view of another market type whole…" |
| US16 | `withoutType`: chosen tickers of every type carried over | KILLED: "never lets a chosen spot or COIN-M ticker take the place…" |
| US17 | `withoutType`: the keys of the chosen tickers left as saved | KILLED: "keeps the coin, the hidden columns and the tickers of a USD-M view…" |
| US18 | `withoutType`: no chosen ticker carried over | KILLED: "keeps the coin, the hidden columns and the tickers of a USD-M view…" |
| US19 | `withoutType`: the hidden columns of a USD-M view dropped | KILLED: "keeps the coin, the hidden columns and the tickers of a USD-M view…" |
| US20 | `parseFilters`: a coin that is not recorded exchanged for the first one | KILLED: "keeps the coin, the hidden columns and the tickers of a USD-M view…" |
| US21 | `withoutType`: a coin with a colon in its name dropped | KILLED: "never lets a chosen spot or COIN-M ticker take the place…" |
| US22 | `parseView`: ids of chosen tickers not checked | KILLED: "keeps valid saved filters and replaces the rest", "never lets a chosen spot or COIN-M ticker take the place…" |
| US23 | `parseView`: an empty coin kept | KILLED: "keeps the coin, the hidden columns and the tickers of a USD-M view…" |
| US24 | `parseView`: a view without a type forgotten | KILLED: "keeps valid saved filters and replaces the rest" |
| US25 | `fromOldFilters`: its ticker not chosen | KILLED: "converts filters saved for one market…" |
| US26 | `chosenKey`: without the exchange | KILLED: "keys the chosen ticker by exchange and coin" |
| US27 | `exchangesOf`: exchanges that are not connected left out | KILLED: "lists the connected exchanges and then the others with recorded tickers" |
| US28 | `recordedOf`: tickers of every coin | KILLED: "lists the recorded tickers of a coin on an exchange" |
| US29 | `apps/web` as it was with the market type | KILLED: "opens the first recorded coin in place of a saved spot view…" (browser) |
| US30 | `MarketStore.nameOf`: no ticker named with its type | KILLED: "names a stored spot or COIN-M ticker with its type…" |
| US31 | `MarketStore.nameOf`: USD-M named with its type too | KILLED: "keeps a ticker in two units apart…" |
| US32 | `MarketStore.add`: a new ticker stored as spot | KILLED: "stores a new ticker apart from a stopped spot one of the same symbol…" |
| US33 | `MarketStore.list`: the type given out | KILLED: "stores a new ticker apart from a stopped spot one of the same symbol…" |
| US34 | `readExchange`: a missing exchange taken for the first one | KILLED: "answers requests and explains bad ones" |
| US35 | `migrations`: step 8 stops only COIN-M | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US36 | `migrations`: step 8 stops only spot | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US37 | `migrations`: step 8 stops every ticker of Binance | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US38 | `migrations`: step 8 stops USD-M tickers with the symbol of a spot one | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US39 | `migrations`: step 8 deletes the marks of the stopped tickers | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US40 | `migrations`: step 8 forgets the contract size of the stopped tickers | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US41 | `migrations`: step 8 deletes the chosen coins | KILLED: "stops the spot and COIN-M tickers of a version 7 database, and changes nothing else" |
| US42 | `MarketStore`: a new ticker is stored as spot | KILLED: "stores a new ticker apart from stopped spot and COIN-M ones of the same symbol…" |
| US43 | `MarketStore`: a new ticker is stored as COIN-M | KILLED: "stores a new ticker apart from stopped spot and COIN-M ones of the same symbol…" |
| US44 | `MarketStore`: no ticker is named with its type | KILLED: "names a stored spot or COIN-M ticker with its type…" |
| US45 | `MarketStore`: only a spot ticker is named with its type | KILLED: "keeps the mark of a … ticker stopped by the upgrade with its result, and names it with its type…" |
| US46 | `MarketStore`: a USD-M ticker is named with its type too | KILLED: "names a stored spot or COIN-M ticker with its type…" |
| US47 | `MarketStore`: only stored USD-M tickers are cleaned | KILLED: "keeps the mark of a … ticker stopped by the upgrade with its result…" |
| US48 | `Cleaner`: the results are not kept | KILLED: "keeps the mark of a … ticker stopped by the upgrade with its result…" |
| US49 | `Cleaner`: the line of a failed cleaning does not name the ticker | KILLED: "keeps the mark of a … ticker stopped by the upgrade with its result, and names it with its type…" |
| US50 | `Cleaner`: the results are kept after the prices are gone | KILLED: "keeps the mark of a … ticker stopped by the upgrade with its result…" |
| US51 | `CoinChooser`: the cause is left out | KILLED: "names the cause of a network error by…" |
| US52 | `CoinChooser`: the code is not looked at | KILLED: "names the cause of a network error by…" |
| US53 | `CoinChooser`: an unknown cause is named | KILLED: "names the cause of a network error by…" |
| US54 | `CoinChooser`: the reference is that of the most traded ticker, stocks too | KILLED: "compares prices with the coin of Binance, not with a stock…" |
| US55 | `CoinChooser`: the price of a stock is taken when the coin has none | KILLED: "takes no price of a stock for that of a coin of its name…" |
| US56 | `routes`: a request to start is answered | KILLED: "neither starts nor stops a ticker, and goes on after a page of an old version asks for it" |
| US57 | `routes`: a request to stop is answered | KILLED: "neither starts nor stops a ticker, and goes on after a page of an old version asks for it" |
| US58 | `routes`: the chosen coins can be changed by a request | KILLED: "neither starts nor stops a ticker, and goes on after a page of an old version asks for it" |
| US59 | `startServer`: the service stops answering after an unknown request | KILLED: "neither starts nor stops a ticker, and goes on after a page of an old version asks for it" |
| US60 | `startService`: OKX after Bybit | KILLED: "connects the four exchanges, Binance first" |
| US61 | `startService`: Hyperliquid is not connected | KILLED: "connects the four exchanges, Binance first" |
| US62 | `Recorder`: an exchange is named twice | KILLED: "connects the four exchanges, Binance first" |
| US63 | `OkxExchange`: the connector of OKX has another name | KILLED: "knows the exchanges by the names of their real connectors" |
| US64 | `BinanceExchange`: the connector of Binance is named with the type | KILLED: "knows the exchanges by the names of their real connectors" |
| US65 | `filters/helpers`: the coin of a USD-M view is dropped | KILLED: "keeps the coin, the hidden columns and the tickers of a USD-M view…" |
| US66 | `filters/helpers`: the hidden columns of a USD-M view are dropped | KILLED: "keeps the coin, the hidden columns and the tickers of a USD-M view…" |
| US67 | `filters/helpers`: the chosen tickers are left with their old keys | KILLED: "keeps the coin, the hidden columns and the tickers of a USD-M view…" |
| US68 | `filters/helpers`: a ticker of every type is carried over | KILLED: "never lets a chosen spot or COIN-M ticker take the place…" |
| US69 | `filters/helpers`: a chosen COIN-M ticker is carried over | KILLED: "never lets a chosen spot or COIN-M ticker take the place…" |
| US70 | `filters/helpers`: every type is taken for USD-M | KILLED: "forgets a saved view of another market type whole…" |
| US71 | `filters/helpers`: only a spot view is forgotten | KILLED: "forgets a saved view of another market type whole…" |
| US72 | `filters/helpers`: the hidden columns of a spot view are kept | KILLED: "forgets a saved view of another market type whole…" |
| US73 | `filters/helpers`: the other filters are forgotten with the view | KILLED: "forgets a saved view of another market type whole…" |
| US74 | `filters/helpers`: a view without a type is forgotten | KILLED: "keeps valid saved filters and replaces the rest" |
| US75 | `filters/helpers`: a coin that is no text is kept | KILLED: "keeps valid saved filters and replaces the rest" |
| US76 | `filters/helpers`: ids of chosen tickers are not checked | KILLED: "keeps valid saved filters and replaces the rest" |
| US77 | `filters/helpers`: the oldest form opens the first coin | KILLED: "converts filters saved for one market…" |
| US78 | `filters/helpers`: a market that is not recorded leaves no coin | KILLED: "converts filters saved for one market…" |
| US79 | `filters/helpers`: a coin that is not recorded is exchanged for the first one | KILLED: "keeps the coin, the hidden columns and the tickers of a USD-M view…" |
| US80 | `markets/helpers`: chosen coins that are not recorded are offered | KILLED: "offers the recorded coins: from the start of the name first…" |
| US81 | `markets/helpers`: the start of the name does not count | KILLED: "offers the recorded coins: from the start of the name first…" |
| US82 | `markets/helpers`: an unknown turnover is taken for zero in the order | KILLED: "offers the recorded coins: from the start of the name first…" |
| US83 | `markets/helpers`: the least traded first | KILLED: "offers the recorded coins: from the start of the name first…" |
| US84 | `markets/helpers`: an unknown turnover is shown as zero | KILLED: "offers the recorded coins: from the start of the name first…" |
| US85 | `markets/helpers`: tickers are counted in place of exchanges | KILLED: "offers the recorded coins: from the start of the name first…" |
| US86 | `markets/helpers`: always since the start of the service | KILLED: "says what failed in the last check of the coins…" |
| US87 | `markets/helpers`: the time without the date | KILLED: "says what failed in the last check of the coins…" |
| US88 | `markets/helpers`: four errors are named | KILLED: "names the first five errors of a check and counts the others" |
| US89 | `markets/helpers`: six errors are named | KILLED: "names the first five errors of a check and counts the others" |
| US90 | `markets/helpers`: the sixth error is lost silently | KILLED: "names the first five errors of a check and counts the others" |
| US91 | `markets/helpers`: the hint asks to record the coin | KILLED: "says why nothing shows a coin…" |
| US92 | `markets/helpers`: nothing is said of hidden exchanges | KILLED: "says why nothing shows a coin…" |
| US93 | `markets/helpers`: the list does not say that it is loading | KILLED: "tells why no recorded coin is offered" |
| US94 | `markets/helpers`: nothing recorded is told as no such coin | KILLED: "tells why no recorded coin is offered" |
| US95 | `markets/helpers`: no such coin is told as nothing recorded | KILLED: "tells why no recorded coin is offered" |
| US96 | `markets/helpers`: no message is taken for no markets | KILLED: "names the markets of the live status as one value, whatever their order" |
| US97 | `unitNote`: a ticker that is not converted is marked | KILLED: "marks a column whose prices are converted…" |
| US98 | `unitNote`: only larger units are marked | KILLED: "marks a column whose prices are converted…" |
| US99 | `unitNote`: the scale is not named | KILLED: "marks a column whose prices are converted…" |
| US100 | `highlightedIndex`: the highlight goes to no row when its option is gone | KILLED: `highlightedIndex` tests |
| US101 | `highlightedIndex`: always the first row | KILLED: `highlightedIndex` tests |
| US102 | `queries`: the tickers are asked for every 30 s | KILLED: "asks for the tickers and the coins every minute…" |
| US103 | `queries`: the tickers are asked for once | KILLED: "asks for the tickers and the coins every minute…" |
| US104 | `queries`: the coins are asked for every 2 min | KILLED: "asks for the tickers and the coins every minute…" |
| US105 | `queries`: every answer is a new list of tickers | KILLED: "asks for the tickers and the coins every minute…" |
| US106 | `queries`: every answer is a new list of coins | KILLED: "asks for the tickers and the coins every minute…" |
| US107 | `queries`: the server drops the markets at once | KILLED: "keeps the markets on the server until the page is written" |
| US108 | `queries`: nothing is asked when the live status differs | KILLED: "asks at once when the live status names other markets than the list" |
| US109 | `queries`: a live status without markets is taken for none | KILLED: "asks at once when the live status names other markets than the list" |
| US110 | `queries`: asked before the first message of the stream | KILLED: "asks at once when the live status names other markets than the list" |
| US111 | `useMarkets`: every message of the stream asks | KILLED: "asks for the tickers once…" (browser) |
| US112 | `useMarkets`: a change of the live status is not followed | KILLED: "asks for the tickers once…" (browser) |
| US113 | `markets/helpers`: chosen coins that are not recorded are offered | KILLED: "does not offer a coin that is chosen but not recorded" (browser) |
| US114 | `CoinPicker`: the turnover is not given to the list | KILLED: "offers only the recorded coins, with their turnover" (browser) |
| US115 | `Terminal`: the marks do not say why they are empty | KILLED: "says that a coin is not recorded…" (browser) |
| US116 | `ColumnPicker`: a button starts a recording | KILLED: "says that a coin is not recorded…" (browser) |
| US117 | `ColumnPicker`: a button stops the recording of a recorded coin | KILLED: "says that a coin is not recorded…" (browser) |
| US118 | `WarningMark`: the tooltip does not say what failed | KILLED: "keeps every filter in reach…" (browser) |
| US119 | `SearchSelect.module.css`: the sign takes a place in the line | KILLED: "keeps the filters in their places…" (browser) |
| US120 | `SearchSelect.module.css`: the field gets wider with the sign on a wide screen | KILLED: "keeps the filters in their places…" (browser) |
| US121 | `CoinPicker`: a text too long for the tooltip goes on in the line | KILLED: "keeps the filters in their places…" (browser) |
| US122 | `SearchSelect.module.css`: the text stands above the coins | KILLED: "tells in the coin list what failed in the check…" (browser) |
| US123 | `SearchSelect.module.css`: a long text does not wrap | KILLED: "tells in the coin list what failed in the check…" (browser) |
| US124 | `SearchSelect`: a click on the sign does not open the list | KILLED: "tells in the coin list what failed in the check…" (browser) |
| US125 | `SearchSelect`: the text does not describe the field | KILLED: "tells in the coin list what failed in the check…" (browser) |
| US126 | `SearchSelect`: the text is one more option of the list | KILLED: "tells in the coin list what failed in the check…" (browser) |
| US127 | `SearchSelect`: the first row that nobody moved to is not remembered | KILLED: "chooses the highlighted coin after new data…" (browser) |
| US128 | `SearchSelect`: Enter chooses the first row | KILLED: "chooses the highlighted coin after new data…" (browser) |
| US129 | `highlightedIndex`: no coin is highlighted when the highlighted one leaves | KILLED: "highlights the first coin when the highlighted one leaves…" (browser) |
| US130 | `SearchSelect`: the list follows the highlight to its new row | KILLED: "leaves the scrolled coin list where it is…" (browser) |
| US131 | `SearchSelect`: an arrow key does not scroll to the highlight | KILLED: "leaves the scrolled coin list where it is…" (browser) |
| US132 | `SearchSelect.module.css`: the browser scrolls after a moved row | KILLED: "leaves the scrolled coin list where it is…" (browser) |
| US133 | `StatusPanel`: the status has a text of its own | KILLED: "says in every window that the coin or all columns are hidden" (browser) |
| US134 | `Terminal`: hidden columns are not told from a coin that is not shown | KILLED: "says in every window that the coin or all columns are hidden" (browser) |
| US135 | `TapeHead.module.css`: the exchange gives way with the ticker | KILLED: "keeps the exchange and the field for the smallest size whole…" (browser) |
| US136 | `TapeHead.module.css`: the name does not give way | KILLED: "keeps the exchange and the field for the smallest size whole…" (browser) |
| US137 | `TapeHead`: the tooltip has the ticker alone | KILLED: "keeps the exchange and the field for the smallest size whole…" (browser) |
| US138 | `TapeHead`: the title has no scale | KILLED: "marks a converted ticker in the title…" (browser) |
| US139 | `TapeHead`: the scale is a part of the name of the window | KILLED: "marks a converted ticker in the title…" (browser) |
| US140 | `TapeHead`: the scale in the title has no tooltip | KILLED: "marks a converted ticker in the title…" (browser) |
| US141 | `Ticker`: the status has no scale | KILLED: "marks a converted ticker in the title…" (browser) |
| US142 | `Ticker`: the tooltip in the status is only the scale | KILLED: "marks a converted ticker in the title…" (browser) |
| US143 | `Ticker.module.css`: the price has a fixed width | KILLED: "keeps a long price apart…" (browser) |
| US144 | `Ticker.module.css`: no room between the price and the name | KILLED: "keeps a long price apart…" (browser) |
| US145 | `startService`: the service never checks the coins | KILLED: every browser test: "The service did not check the coins by itself" (browser) |
| US146 | `CoinChooser`: the first check comes an hour after the start | KILLED: every browser test: "The service did not check the coins by itself" (browser) |
