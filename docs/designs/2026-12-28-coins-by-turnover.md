# Choose the coins by turnover

Step 2 of stage 5 (`docs/spec.md`, Recording on the server), part 1 of 2. Approved on 2026-12-28. Part 2, the page of the administrator, gets its own design.

## Why

The terminal is to record on a small server without care. So the server itself decides which coins are worth recording: those with a large turnover, on every exchange that has them.

## Goals

- Coins come in and leave by their turnover on Binance USD-M, without anybody at the keyboard.
- A chosen coin is recorded with all its tickers on Binance, OKX, Bybit and Hyperliquid, and all of them share one table of prices.
- A failed check never changes what is recorded.

Not in this part: adding, switching off and clearing coins by hand (part 2), removing spot, COIN-M and analytics from the screen (step 3).

It would be a failure if: a coin stopped because an exchange did not answer; another asset with the same name got into the table of a coin; prices of two units were mixed in one stored ticker.

## Approaches

Connections:

1. **One connection per ticker, as today (chosen).** Measured on 2026-12-28 with 87 tickers of Binance, OKX and Bybit, 60 s side by side: 90 MB and 6.4% of a core against 68 MB and 4.8% with one connection per exchange, no errors. All 87 opened at once, twice: none refused, ready within 2.7 s. A lost connection affects one ticker. OKX documents 3 new connections a second and does not enforce it today; refused ones are tried again. The run of step 4 watches for refusals.
2. One connection per exchange. A little cheaper, but one loss makes a gap in every ticker, which Bybit cannot fill beyond seconds, and Bybit refuses a whole request for one wrong ticker.
3. Several connections of 10 to 15 tickers. The most code for about the same gain as 2.

The time below the limit:

1. **Keep only the counted time with each chosen coin (chosen).** Enough for the rule.
2. Keep the turnover of every hour. Shows its history, but needs a table and its cleaning that the rule does not use.
3. Count in memory. Every restart would begin again, and a coin might never leave.

## The check

- At the start and then every hour. A check that failed in any part is repeated after 5 min.
- The turnover of a coin is the sum of its Binance USD-M tickers quoted in dollars, quarterly ones included. Only crypto: Binance marks its underlying as `COIN`. Stocks, indices and commodities are not chosen; the administrator can add them in part 2.
- **In:** at $100M or more. **Out:** after 3 days in a row below $50M. One check at $50M or more ends the count. A coin that Binance no longer lists has a turnover of zero.
- The count begins with the first check below the limit. Between two successful checks at most 2 h apart the time counts. A longer break counts as nothing and does not end the count.
- The chosen coins and their count are in the database, so a restart changes nothing.
- Then every venue of USD-M is compared with the chosen coins: tickers that do not belong stop, those that are missing start. A ticker that the exchange no longer lists stops too, and starts again when it is back. Stored data ages out after 7 days, marks stay.
- A list of tickers that cannot be read, or is empty, changes nothing on that exchange. When it is Binance's, no coin comes in or leaves anywhere. The error is shown until a check succeeds.
- USD-M tickers chosen by hand before fall under the same rule. At the upgrade those on the other exchanges stop, and start again with the first check that can read the lists of Binance and of their exchange, when their coin is chosen and their price is near (The same coin). Those on Binance go on until the first check. Spot and COIN-M stay in the hands of the user until step 3.

## The same coin

- A name is a multiplier (`1000`, `10000`, `1M` and so on) and a coin. `1000PEPE`, `kPEPE` and `PEPE` are one coin.
- The same name can be another asset: on 2026-12-28 ON, BB and QNT on OKX were not the coins of Binance. So a ticker of another exchange starts only when its price, in Binance's unit, is at most 1.5 times higher or lower than that of Binance's most traded ticker of the coin. A tighter limit would refuse real coins: INIT stood at 0.174 on Binance and 0.240 on OKX. A refused ticker is logged once and compared again at every check.
- One that is recorded already is not stopped by its price. That is safe, as each was compared when it started: tickers chosen by hand on the other exchanges stop at the upgrade.

## The unit of price

- Binance's unit leads. A ticker in another unit is converted as its trades arrive, live ones and those of holes alike: price times the scale, size divided by it, the dollars stay the same. PEPE on OKX has the scale 1000.
- The scale belongs to the stored ticker. When a ticker is stored in another unit already, the new one is stored beside it as a ticker of its own: old and new prices never mix, and the old data ages out.
- The column of a converted ticker says so (`×1000`).

## Screen

- **USD-M:** the coin list offers only recorded coins, the most traded first, with their turnover. The buttons that start and stop a recording are gone. The lists follow the server within a minute.
- **Spot and COIN-M:** unchanged.
- A failed check shows a warning sign beside the coin list; its tooltip holds the error and the date and time of the last check in which nothing failed since the start of the service.

## Settings

`TAPELOG_COIN_IN_USD` (100000000), `TAPELOG_COIN_OUT_USD` (50000000) and `TAPELOG_COIN_OUT_DAYS` (3) of the service. A value that is not a positive number, or a lower limit above the upper one, refuses the start and names the variable.

## Proof

The unit, the rule and the changes of recordings work on stored data and on what others rely on, so the plan marks them for evidence-tests. A trial on live data with a temporary database shows all chosen tickers recording and measures processor, memory and the delay of saving.
