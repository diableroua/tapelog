# Tapelog specification

**Stages 1 to 4 are done, stage 5 is in progress**, see Stages. Until a step of stage 5 is done, the sections before Recording on the server describe the terminal as it works today, on the local service. The results of stage 1 are in `docs/hypotheses.md`.

## Goal

Quickly see which market orders move the price, which get absorbed, and what happened at these prices before.
The terminal shows facts about aggression and its result, not signals. Later it becomes a platform for testing statistical algorithms and strategies.
Labels describe the past. A label is called a signal only after it passes a test on history.
Labels, signals and alerts are optional tools that the user turns on separately. New ones are added only on request, after their results are tracked; alerts are deferred.

**Out of scope:** charts, indicators, order book and limit orders. Accounts and a server database come with stage 6.

**Order of work:** first the frame: receiving, storing and showing trades as a tape and a level table (stage 5). Analytics (stage 7) and trading (stage 8) are separate stages after it.

## Terms

The numbers are starting values. Tune them only on the training period.

| Term | Definition |
|---|---|
| Trade | An execution from the exchange: time, price, size in coin and USD, aggressor side |
| Series | Trades of one exchange, ticker and side with pauses of at most 50 ms. Known 50 ms after its last trade (at 200 ms, separate orders merged into series up to 20 s long). This is an approximation: exchanges do not reveal the exact size of the original order |
| Size | Series total in USD and its percentile among series of the past 24 h |
| Effect | Move from the last price before the series to its last price, in bps, signed by side |
| Efficiency | Percentile of the effect (0–100) among series of the same size class over the past 24 h. Classes: size percentiles 0–90, 90–99, 99–100 |
| Retention | Move from the price before the series to the price 10 s, 1 min and 5 min after the series became known |

The first 24 h of trades of a ticker are warm-up and get no percentiles or labels. The same applies to the 24 h after a hole longer than 5 min that cannot be filled. A **short hole** does not restart the warm-up: ranking goes on across it, and it stays visible as missing data. The limit of 5 min is a parameter in the code. A hole is short when it and the other holes in the 24 h that end where it ends add up to at most 5 min, each counted from the last trade before it to the first trade after it. Series that look large among those known so far are still shown.

### Labels

Only for series at or above the 99th size percentile.

| Label | Condition | Known |
|---|---|---|
| Pushed | Efficiency ≥ 80 and effect > 0 | Immediately |
| Absorbed | Efficiency ≤ 20 | Immediately |
| Reverted | Was pushed, then lost ≥ 50% of the effect within 1 min | When it reverts |

Other participants also move the price after a series, so we say "what happened after", not "what the order caused".

In the terminal, retention and reversal come from 1-second bars, so they are accurate to one second. They stay unknown when there was no trade in the 10 s before the needed moment, which is common for quiet tickers.
The tape shows series at or above the 90th size percentile. Level volume includes every trade.

### Levels

- **Level:** a price bucket. The base step is about 0.02% of price, rounded to 1, 2 or 5 times a power of ten that the tick size allows (BTC: $10). It is fixed when a ticker is first recorded, because stored levels are counted in it. The interface can use a larger step.
- **Visit:** price entered the bucket. A new visit counts only after price has moved at least one step away.
- **Reaction:** which comes first from the entry price: X in the direction of travel (**broken**) or X against it (**held**). X is never less than one step at the entry price: a chosen size smaller than that counts as exactly one step, in the terminal and in the research, because a smaller move can stay inside the bucket. If neither happens within the horizon (5, 15 or 60 min): **no reaction**. Prices after a data gap never decide a visit made before it: its result is **unknown**.
- **Alignment:** markets of one coin on several exchanges trade at slightly different prices. The first market on the screen that has levels is the reference. Another market's offset is the median of its 1-second close minus the reference close over common seconds of the period (a long period takes every n-th second of the market with fewer seconds, at most 50 000, so a quiet market keeps all its common seconds). Its shift is the offset in whole steps, rounded; its level minus the shift is the reference level at the same price. Without common seconds, or with an offset over 2% of the reference price, the market is not aligned: it keeps its column but stays out of the summary.
- **Summary:** volume of all aligned markets added up by reference level. Its price is the reference price of that level. After a market's last stored trade, a time without a connection to its exchange is a data gap, from that trade or from the disconnection to the reconnection or to now; a connected market may just be quiet. So the downtime before a restart is a gap until trades arrive, and a reconnection of a few seconds is a short gap. Gaps never reach past now. The time before a market's first stored trade was **not recorded**: it is no gap, but its volume is missing too. A market whose data gaps and time not recorded add up to more than 5 min within the period is **incomplete**: its volume is still added, and the summary says that the sum is partial and names the incomplete exchanges. Shorter gaps are still shown in the column, but do not make the market incomplete.
- **Confirmation:** a market confirms a level when its volume there is at or above the 80th percentile of its own level volumes in the period (nearest rank: the smallest volume with at least 80% of the levels at or below it). An incomplete market never confirms, and the count "n/m" includes only the aligned markets that are not incomplete.

The bounds are symmetric, so a random walk gives about 50% held. Always show the visit count next to the share.

Level history is descriptive: on two months of data it did not predict the next reaction (hypothesis 2 in `docs/hypotheses.md`). The interface must not present levels or labels as signals.

## Screen

One coin. A column per exchange. The screen is made of windows (see Windows): the level table, a tape per column, filters, status, level detail and marks.

- **Market:** a coin. The list offers only recorded coins, the most traded on Binance first, each with its turnover there and the number of exchanges that record it; one whose turnover is not known comes last, without a number. When new data reorders the open list, the same coin stays highlighted; when it leaves the list, the first one is. New data never scrolls the list; an arrow key, a new text or an opening scrolls it to the highlighted coin. Each column shows the coin's ticker on its exchange; where an exchange records several (BTCUSDT and BTCUSDC), the user picks one. A column whose exchange counts the coin in another unit than Binance says so (`×1000`), and so do the title of its tape and the status. Columns can be hidden. Only tickers quoted in dollars or dollar stablecoins are offered. Tickers carry the unit of Binance, see Recording on the server.
- **Recording:** tickers are started and stopped by the server alone, see Recording on the server. A column whose exchange does not record the coin says `Not recorded`. The tickers and coins on the screen follow the server within a minute, the tickers as soon as the live updates name others. When the coin shown leaves the recording, its windows stay and say that it is not recorded. When every exchange is hidden, the levels, the status and the marks say so. A failed check of the coins shows a warning sign at the right end of the coin field, which moves no filter; its tooltip tells what failed (the first five errors and how many more) and since when no check was complete: the date and time of the last one in which nothing failed, or the start of the service. The same text stands in the open coin list below the coins, where it cannot be chosen, and a click on the sign opens the list. A network error is named with its cause. Stored data stays until it is older than 7 days, and a ticker started again fills the time it was not recorded only when that is at most 1 h. When nothing is recorded yet, no coin is chosen and the levels window says to choose one.
- **Filters:** period (1h, 4h, 24h, 7d, custom), price step, range around the current price, minimum size (any number, in thousands of dollars; an empty field says that the top 10% are shown; a number being typed is never changed by new data), reaction size and horizon, labels. The steps offered are those all shown columns share (else those of the first); a column without the chosen step shows no levels. The step is remembered for the first ticker shown, the minimum size for each ticker. Reaction sizes are 10, 20, 40 and 80 bps; only those of at least one step at the current price of the first shown ticker that has one are offered, or "1 step" when the step is larger than all of them or no price has been known yet. While the remembered size is not offered, the closest larger one is used and shown; the remembered one returns with a finer step. A size that became too small as the price fell is offered again when it exceeds the step by 1%. The current price only limits the choice: at an earlier, lower price one step can still exceed the size shown, and then one step counts.
- **Labels** are off by default. Until the user turns them on, the tape and level rows show none.
- The tape stands still while the pointer is over it and shows how many new rows are waiting.
- **Tape row:** time, side, size, effect, efficiency, retention, label. Retention fills in as it becomes known.
- **Level row:** price, buys, sells, delta, trade count, visits, held/broken, largest series, last visit, comparison of the two halves of the period. Click to choose the level and list its large series and visits; a click on the same level of the same market, Escape or closing the detail lets it go. Escape works wherever the focus is, except where it has its own use: in a text field or a select, with an open menu or list, or while a window or splitter is dragged. The choice is also gone for good when the period, the step or the reference market changes, or its market is no longer shown.
- **Summary:** volume of the aligned columns by reference level, and how many of them confirm it (see Levels). The reference is the first column with levels. A column that is not aligned (no common seconds, or an offset over 2% of the price) stays at its own prices, says so in its header, and stays out of the summary. When an aligned column is incomplete (gaps and time not recorded over 5 min in total in the period), every summary volume is shown as "≥" and the summary names the incomplete exchanges. Confirmation is shown as "n/m": m counts the aligned columns that are not incomplete. Period and step are shared; visits and reactions are counted on each market's own prices; the range around the current price is taken on the reference price and aligned levels.
- **Marks:** the U and D keys record that the user expects a move up or down, for the first ticker shown. The terminal shows the move after 5, 15 and 60 min, entering 1 s later. For each of the three times it shows the mean move in the expected direction after 10 bps of fees, the share of correct marks (above zero after fees, zero itself is not correct) and how many marks are counted: for the ticker, and for all tickers together, also those no longer recorded. Marks stay, and so do their results: at first a result is calculated from the prices at every look, as a hole around it can still be filled. From 27 h after the mark the hourly cleaning keeps it once all three moves are known, and it never changes again. A move without a price within 10 s of the needed time is unknown and is not counted. A result with an unknown move stays open longer, so that a clock that is ahead for a while does not fix it: only the cleaning that may delete its prices, 7 days and 1 hour after the mark, keeps it, as unknown and before it deletes any price. With nothing to count the mean and the share are unknown, not zero. A deleted mark leaves the statistics. This measures whether the user's own reading has an edge.
- Data gaps and the state of every connection are visible. The status line and the levels find gaps by the same rule (see Summary), every gap counted, however short.
- **Not recorded:** the time before the stored data of a ticker is told from a gap. The status says "Data from 27.12 14:05" when the period begins earlier: a note, not a warning. A level column says it too when the data begins inside the period and the column is incomplete, with "volume is partial". It says "Nothing recorded in this period" when the time not recorded and the gaps cover the whole period, and "No trades in this period" only when there are none, no gap, and the column is not incomplete; otherwise it says what is missing. A lost connection is named before the start of the data, and "Not aligned" only when the column has levels.
- **Windows** tile the screen without overlapping. A window is dragged by its title bar onto another and dropped at that window's edge, which splits its place, or in its middle, which swaps the two; a preview shows where it lands. Splitters between windows resize them. A window closes with its × and opens again from the Windows menu, which also resets the layout to the default: filters on top, levels over a row of tapes, status, level detail and marks on the right.
  - **Levels:** one window with the summary on the left and a column per exchange, each with its header (ticker, offset). Rows are aligned by price and scroll together. They scroll to the current price by themselves once after a change that loads new levels and once after another range, unless the user has started to use the table before the price has a row. **Follow price**, a checkbox beside "Go to price", off by default and remembered with the filters, ties the scroll to the price: when the row of the price leaves the part of the table not covered by the heads, the table scrolls to bring it to the middle, and not before. Turning it on scrolls at once if the row is out of view. While it is on, the table never moves under the user: it waits while the pointer is over the rows, a finger is on the table or the keys have brought the focus into them, and catches up once the user has left. The heads do not count, as they do not move. While the price has no row, nothing happens.
  - **Tape:** one window per column, titled with the exchange, ticker (and `×1000`, see Market) and connection, a warning sign when the market has gaps in the period, is filling one or has an error (details on hover), and the minimum size of the column. In a narrow title the ticker is shortened before anything else; a tooltip on the name has it whole. With four tapes a window of 1366 px still cuts the name of the exchange for a converted ticker of Hyperliquid (with a wide system font one of 1536 px too), and narrower windows do so for other tickers too. It belongs to the exchange, not the ticker, so it keeps its place when the coin changes. A hidden column's tape window goes away and comes back in the same place; a column without a place in the layout gets one beside the other tapes, in column order.
  - **Status:** price, connection, loading and gaps of every market shown. **Level detail** opens when a level is clicked, even if it was closed; closing it forgets the level. The U and D keys add marks while the marks window is open.
  - **Highlights:** each state looks different. In the levels the line under the pointer is grey, the chosen level is blue with a bar on the left, the cell focused with the keys has an outline, and the price of the level where the price is now is shown as a light tag. Focus left by a click is not shown, whatever keys are pressed later, until the arrow keys move it. The tapes mark with a bar the series at the level pointed at (with the pointer or the keys), grey, else at the chosen one, blue; the line above the tape names that level at the market's own prices and says which of the two it is. The largest 1% of series have their size in bold.
  - **Tooltips** stay open while the pointer or the keyboard focus is on their element, and follow its text when it changes. They close on a click or a key.
- The layout (window tree, split ratios, closed windows) is configuration kept by the service beside the database, in a file named after it (`data/tapelog.layout.json`), saved half a second after a change. A missing, broken or unknown layout gives the default. The page arrives with the saved layout, or with the default when the service did not answer; it cannot be changed until the browser has the latest one, so a saved layout is never written over; a failed save is shown at the top. Filters stay in the browser.

## Architecture

```
exchanges → packages/exchanges → feed → SQLite → level queries → local API → apps/web → browser
                                 └───── packages/engine ─────┘
                                 └──────────── apps/service ─────────────┘
packages/engine uses packages/core for every calculation, and nothing that only Node has
```

- TypeScript, pnpm workspaces, Vitest. SQLite through the built-in `node:sqlite`. The interface is Next.js (App Router) with React Query.
- Only the service connects to exchanges. It and the interface listen only on `127.0.0.1` and check `Host` and `Origin`.
- **Running:** `pnpm start` starts the service, builds the interface and starts it as a second process; it refuses before it builds when the port or the database is in use, as a build replaces the files a running terminal serves. The browser sees one address, `http://127.0.0.1:8377` (`TAPELOG_PORT`), the interface, which passes `/api/` on to the service on a free port. The service is the parent: a stop saves its data and ends both, and when the interface ends by itself, for example as its port is taken, the service stops too.
- **Server rendering:** the page arrives with the windows in their saved places, the tickers and the names of the exchanges. Trades, levels and prices are asked for by the browser only. When the service does not answer, the page opens and says that it is connecting.
- Storage works on an open SQLite connection, which the service gives it.
- **Stored:** 1-second OHLC bars, a "minute × base step" summary, large series with labels, gap intervals, marks with their results. Raw trades are not stored in the database. Rows older than 7 days and 1 hour, by the clock, are deleted at the start and then every hour, for recorded and stopped tickers. Marks are never deleted by this: the results of marks are kept first, known ones from 27 h after the mark, those with an unknown move when their prices may be deleted (see Marks under Screen), and when that fails for a ticker, its prices are not deleted; it is logged and tried again an hour later.
- **Loading:** the live stream starts at once, and nothing from before the first trade of a ticker is loaded. Only holes of at most 1 h are filled, through REST, as far as each exchange allows (see Exchanges below). The length of a hole is counted from the last trade before it to the first after it. While a hole is tried at first, live series after it have no efficiency or label.
- **Quiet and new tickers:** a ticker starts with its first live trade, and its warm-up too. There is no hole before that trade: the time before it is not recorded, see Screen.
- **Holes that cannot be filled** do not stop the others from loading. A hole of more than 1 h is a gap from the start: no attempts and no error. A hole of at most 1 h is tried at once, 30 and 90 s later and then less and less often, at least every 30 min, until 24 h after its end by the clock; then it is permanent. Every hole still to be filled is tried at each attempt. Failures are counted for each hole on its own: only when nothing of the hole was stored and the connection lasted through the attempt (a failure to store is shown but not counted); reconnections and new holes do not reset the counts of other holes. Attempts follow the hole with the fewest failures that ranking still waits for: 30 s after its first failure, doubling up to 30 min. Errors outside the holes, such as in ranking, and failures to store a hole slow attempts down the same way. Ranking waits for a hole until loading it has failed 3 times, then it goes on: across a short hole without a new warm-up, after a longer one with it. While series wait for a hole that is not short, its error is shown; afterwards it only shows as a gap.
- **Expected limits** of an exchange (see Exchanges below) are not failures: when it does not offer the trades of a hole by its own rules, the hole is permanent at once. The log gives it one line with its length and the limit, the status shows only the gap, and ranking goes on. After a restart the hole is tried once more. Bybit and Hyperliquid have such limits; on Binance and OKX trades that are missing are a failure.
- **Short holes** (see Terms) hold ranking back only until loading that hole has failed 3 times: a new hole is tried at once and then 30 and 90 s later, even when attempts had slowed down for older holes, so about 1.5 min. These times are when its attempts are due: holes are filled one at a time in time order, so a short hole behind a longer one that is loading stays a gap until that load ends. Then ranking goes on across the hole, which is still tried again until 24 h after its end. A short hole that is tried again is not shown as an error, only as a gap. Filled late, its own series are ranked against the 24 h before them; the series after it keep the ranks they got when they became known, and later series are ranked with its trades, as after a restart. The same applies to a longer hole filled late: series ranked meanwhile, in the new warm-up, keep their missing ranks. A longer hole of at most 1 h cut into data whose series are ranked already (see Gaps) is late at once: live series after it wait for ranks while its first 3 attempts fail, unless the terminal restarts meanwhile (then the cut gets one more attempt before ranking goes on), then they are ranked with a new warm-up from the cut, so they get no ranks or labels for 24 h. It is still tried until 24 h after its end; filled within the first 3 attempts, the series after it are ranked as if it had never been missing, filled later, series ranked meanwhile keep their missing ranks and only later ones are ranked across it. A late hole that is tried again is not shown as an error, only as a gap.
- **Faults:** when live trades cannot be saved, the service goes on, shows the error, and the unsaved time becomes a hole that is loaded again where the exchange allows it. A malformed request gets an error and does not stop the service. A lost and a restored connection are logged, and log lines carry the time. A normal stop closes the database.
- **One writer:** a database is locked by the process that records into it; a second one refuses to start.
- **Gaps:** the connector tells which trades may be missing and loads them. Binance and OKX number trades one by one, so a jump in ids shows a gap; Bybit and Hyperliquid ids are not ordered, so only a reconnection or a list of latest trades shows one. After a disconnect or restart the missing trades load the same way. When a list of latest trades shows later that the stream skipped some, or a trade comes late on the same connection, the stored data is cut there and they load as a hole; the live series that spanned the cut stays stored without them. Volume at the joins is exact; one series at a join can be cut or lost.
- **Exchanges:** what each one allows decides which holes can be filled.
  - **Binance:** REST gives 1000 trades a request and reaches back 2 days, so a hole of up to 1 h is filled whole.
  - **OKX:** REST gives 100 trades a request, about 750 a second, and reaches back about 88 days, so a hole of up to 1 h is filled whole.
  - **Bybit:** REST gives only the latest 1000 trades (20–60 s of BTC). Every connection starts with them, so a short reconnection or restart loses nothing. A hole that they do not reach back over meets a limit, so it is permanent at once. A list that is empty or ends before the hole does is late, not a limit: the hole is tried again. The same goes, on Hyperliquid too, for a list that reaches back past the time of the last trade before the hole but lacks that trade: such an answer is wrong.
  - **Hyperliquid:** no history, only what the terminal records. A subscription sends the last 30 trades and REST the last 10, so only a reconnection or restart of a few seconds (BTC) is bridged; a longer hole stays missing, and a long one restarts the warm-up. A new ticker gets no ranks or labels for its first 24 h. All recorded tickers share one WebSocket connection.
- Updates reach the interface through server-sent events. Level queries run in worker threads, the markets of a view in parallel; each worker keeps the bars of its markets between queries.

## Recording on the server

The target of stage 5. It replaces the engine in the browser, see `docs/decisions.md`.

- **Market:** only futures quoted in dollars or dollar stablecoins (USD-M and the same perpetuals of the other exchanges), so a market is named by its exchange and ticker alone. Spot and COIN-M are not recorded. The upgrade stops their tickers and deletes nothing: their prices age out as those of any stopped ticker, and their marks stay. A view of spot or COIN-M saved in the browser is forgotten: the first recorded coin opens, and the other filters stay.
- **Who records:** our server, around the clock. The browser only shows. Trades of a ticker are received and calculated once, however many people look at it.
- **Which coins:** Binance leads. They are chosen by their turnover on Binance USD-M over the last 24 h, checked every hour.
  - A coin comes in when it reaches $100M there. All its Binance USD-M tickers quoted in dollars count together. The turnover of a coin is counted by its name on Binance, so two units of one crypto coin there would count apart; there were none on 2026-12-28.
  - On OKX, Bybit and Hyperliquid every ticker of a chosen coin is recorded, whatever its turnover. A coin that Binance USD-M does not have is not recorded.
  - Only crypto is chosen by turnover. Stocks, indices and commodities, which Binance USD-M also trades, are recorded only when the administrator adds them.
  - A coin with another unit elsewhere (`1000PEPE` on Binance, `PEPE` on OKX) is the same coin. The unit of Binance leads: prices and sizes of the others are converted to it, see `docs/designs/2026-12-28-coins-by-turnover.md`.
  - The same name can be another asset. So a ticker of another exchange starts only when its price, in the unit of Binance, is at most 1.5 times higher or lower than that of Binance's most traded ticker of the coin. One that is recorded already is not stopped by its price.
  - A coin leaves, on all exchanges, after three days in a row below $50M on Binance USD-M. Exactly $50M is not below. The count begins with the first check below; the time between two successful checks counts when they are at most 2 h apart, a longer break counts as nothing and does not end the count; one check at $50M or more ends it. The count is stored, so a restart changes nothing. A coin that Binance no longer lists has a turnover of zero.
  - A ticker that its exchange no longer lists stops, and starts again when it is back.
  - A ticker that is listed, but without its price or turnover in this answer, is not delisted: the number is unknown, never zero. A recorded one goes on; one without a price does not start, and nothing of a coin starts elsewhere while Binance gives no price of it. While the turnover of a chosen coin is not known whole and the known part is below $50M, its count neither grows nor ends; at $50M or more it ends. A coin comes in only by turnover that is known. For a chosen coin such an answer is an error of the check, for another coin it is not.
  - A list of tickers that cannot be read, is empty or has no prices changes nothing on that exchange, and nothing anywhere when it is Binance's. A check in which anything failed is repeated after 5 min.
  - Only the administrator adds a coin that the rule does not choose, on a page of its own in the terminal. There is no limit on their number. Users choose among the recorded coins.
  - The administrator can switch off any coin that is recorded, for example the heaviest ones to spare the server, and switch it on again at any time. While it is off it is recorded on no exchange, whatever it turns over. Switching it off deletes its stored data.
  - The administrator can clear the stored data of a coin, recorded or not. A recorded one goes on from an empty start, without losing the trades that come during the clearing.
  - Neither touches marks: they are the user's own history. What is known of their results is kept first.
  - Both ask for a confirmation that names the coin, its exchanges, since when there is data and about how much, and says that it cannot be restored. Afterwards the coin has a new warm-up of 24 h.
  - A coin that leaves by its turnover is not cleared: its data stays until it is 7 days old, as it may come back.
  - The limits are settings of the server: `TAPELOG_COIN_IN_USD` (100000000), `TAPELOG_COIN_OUT_USD` (50000000) and `TAPELOG_COIN_OUT_DAYS` (3). A value that is not a positive number, or a lower limit above the upper one, refuses the start.
  - No ticker is chosen by hand on the screen or through the API. At the upgrade the ones chosen by hand on the other exchanges stop, and start again with the first check that can read the lists of Binance and of their exchange, when their coin is chosen and their price is near; those on Binance fall under the rule at the first check.
- **What is kept:** the last 7 days, in the form of today (see Stored under Architecture). Older rows are deleted by the server itself.
- **No loading of history:** a ticker starts empty and fills from the moment its recording starts. The time before is shown as not recorded, never as zero or as "no trades".
- **Short breaks** (a reconnection, a restart) of up to 1 h are still filled from REST where the exchange allows it. What cannot be filled stays a visible gap. Daily archives are used only by the research.
- **The screen** offers the recorded coins, with their turnover.
  - **Tape:** time, side, size, number of trades, effect.
  - **Levels:** price, buys, sells, delta, trade count, last visit, and the summary across exchanges.
  - Efficiency, retention, labels, held and broken leave the screen until stage 7. Their code stays. The size percentile stays too, as it decides which series are kept.
  - Marks stay on the screen, with their results and statistics.

**Expected size,** on 2026-12-27, a quiet Sunday (on Monday, 2026-12-28, 25 crypto coins with 104 tickers passed the limit, and 21 stocks, indices and commodities with 72 more, which are not chosen):

- 21 coins, 82 tickers: 32 on Binance, 16 on OKX, 20 on Bybit, 14 on Hyperliquid. Another 19 coins stood between $50M and $100M.
- About 5 to 7 GB for a week, estimated from five recorded tickers and the turnover that the exchanges report. The upper figure assumes twice the activity.
- One minute of their live streams, with 6 more tickers of OKX that the terminal does not offer: 400 trades per second, 1,700 in the busiest second, 80 KB/s. Receiving and parsing took a twentieth of one core of a desktop computer; calculating and storing are not in it.
- Hours of strong moves are not measured. The service has been proven on 100 tickers for 10 min, see step 2.

**Goal for the server:** ideally 1 GB of memory and 25 GB of disk, shared with what already runs there; at most 2 GB and 50 GB. If the measured run needs more, the turnover limits for coins are raised before a larger server is taken.

**Steps,** each merged on its own:

1. **Done.** Keep 7 days: delete older rows, stop loading history, fill only short breaks, show the time before the recording as not recorded. This also ends "No trades in this period" for a period without any data. Trial on 2026-12-27, on a copy of a real database of 573 MB with five tickers: a cleaning took 0.5 to 2.6 s in portions of usually less than 80 ms (in about half of the runs a few of the 480 took 100 to 250 ms, with the disk of a laptop in use), the kept days stayed the same, and the file did not grow over three more days. Live, nine tickers with a stop of 2 min: Binance and OKX filled it, BTC on Bybit and Hyperliquid kept a gap, and whole recorded minutes matched the exchanges' candles.
2. In two parts: first the choice by turnover (**done**, `docs/designs/2026-12-28-coins-by-turnover.md`), then the page of the administrator, who adds coins, switches them off and clears their data. Between the two, spot and COIN-M left the terminal (the first piece of step 3). Each ticker keeps a connection of its own, except on Hyperliquid. Trial of the first part on 2026-12-28, live for 10 min with the default limits: 25 coins, 100 tickers (44 on Binance, 19 on OKX, 21 on Bybit, 16 on Hyperliquid), the same as in a list made straight from the exchanges' REST. It took 30% of one core of a desktop computer and 230 to 275 MB of memory. In a profile of 45 s two thirds of the work of the main thread went into what followed each series (moves after it), the rest into saving and receiving. The live updates, due every 0.5 s, came within 1.2 s in 99% of the cases and once after 2.9 s, with other work on the computer at the time; the cause is not known, so step 4 measures it again. Nine whole minutes of three tickers, `PEPE-USDT-SWAP` in Binance's unit among them, equalled the exchanges' candles. After a restart the same coins were recorded; a copy of a real database of 573 MB was brought up to date in about a second.
3. The screen without spot and COIN-M (**done**, `docs/designs/2026-12-29-usdm-only.md`), which comes before the page of the administrator, and then without analytics. Trial of the first piece on 2026-12-29, on a copy of a real database of version 4: brought up to date in 7 ms with every row kept and the recorded COIN-M ticker stopped; then live, 23 coins with 93 tickers, all connected, and three whole minutes of five tickers on the four exchanges, a converted one among them, equal to the candles. The trade count and the last visit are shown with several exchanges too. Browser tests prove that the pause of the tape, the scroll to the price and the tooltips are connected to their events.
4. A measured run with all chosen tickers: processor, memory, disk, delay at peaks. It decides the final limits and the size of the server.

## Testing on history

Rules for tests of labels. The test of levels (`check-levels`) differs: no slippage, no median, and the baseline is the same trade on all visits.

- Entry: the first trade at least 1 s after the label is known.
- Costs: 5 bps fee per side plus configurable slippage.
- Baseline: average move in the same hours of the day over the period.
- Result: case count, mean, median, 95% block bootstrap interval, breakdown by month.
- Holdout: the last 30% of the time. Looked at once per hypothesis.
- Record every test, including failed ones, in `docs/hypotheses.md`.

## Stages

1. **Test the idea (done).** Binance BTCUSDT and ETHUSDT archive for 3 months → series → labels → command-line result.
   Done when: a hand-checked example matches the calculation, and conclusions for pushed, absorbed and reverted are recorded at 5, 15 and 60 min.
2. **Binance terminal (done).** Service, tape, level table, marks, any spot, USD-M or COIN-M ticker.
   Done when: a full day has no unexplained gaps; the same stream gives identical results in a batch and trade by trade. Checked in the stage 3 run, which includes Binance.
3. **More exchanges (done, accepted by a 24 h run on live data).** Connectors for OKX, Bybit and Hyperliquid; one coin across exchanges with aligned level columns and a summary; short holes and cuts.
   Done when: a 1 h run, then a 24 h run, recording one coin on all four exchanges: every gap is explained, minute volumes match the exchange's 1-minute candles, memory use does not keep growing, and the same stream gives identical results in a batch and trade by trade.
4. **Convenience (done).** Tiled windows, see Screen.
   Done when: on a terminal recording two exchanges, dragging to an edge (left, top, bottom) and to the middle, a drop preview, resizing and cancelling it, closing, reopening, reset and reloading keep the layout as expected, and no other window is mounted again (its element and scroll stay); a hidden tape comes back in its place after other changes; reopened levels go above the tapes; tape titles mark gaps and loading; hovering redraws neither filters nor detail nor marks; a failed save is shown and leaves the file alone; the layout file survives a restart, and a broken one gives the default. Checked in headless Chrome driven over its debugging protocol, with the service on its own database.
5. **Recording on the server (in progress).** See Recording on the server. Of the engine in the browser, planned here before, only its first step was built: loading, storage and archives behind interfaces, in `packages/engine` and `packages/exchanges`.
   Done when: a 24 h run with all chosen tickers has no unexplained gaps, and minute volumes match the exchange's 1-minute candles; memory and disk stop growing once 7 days are kept; a coin that crosses a limit comes in and leaves by the rules; the time before a recording is never shown as zero; the delay of the tape at peaks is measured and written down.
6. **Site (not started).** Sign-in with Google and GitHub, users and their settings on a server (NestJS, PostgreSQL), then Docker, the choice of a server by the measurements of stage 5, and automatic deployment. All of the sign-in lives in NestJS; Next.js only serves the interface. Other services that share the server must keep working. Needs its own specification.
7. **Analytics (not started).** What to calculate from the recorded trades, beginning with what left the screen in stage 5. Needs its own specification.
8. **Trading (not started).** Needs its own specification before any code.

### Groundwork for trading

For now, only keep price step and contract size for each ticker. Requirements for stage 8:

- the smallest order size of each ticker is kept too;
- execution in a separate module; the exchange is the source of truth for orders and positions;
- stop and take-profit orders live on the exchange;
- keys in the OS secure storage, without withdrawal permission;
- testnet and risk limits first.
