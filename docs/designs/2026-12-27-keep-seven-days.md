# Keep 7 days

Step 1 of stage 5 (`docs/spec.md`, Recording on the server). Approved on 2026-12-27.

## Why

The terminal is to record on a small server around the clock without care. So the disk must stop growing, and nothing may depend on a long load of history. The screen must not present a time that nobody recorded as a time without trades.

## Goals

- A database that keeps 7 days and then stops growing.
- A ticker starts empty and fills from the moment its recording starts.
- Breaks of up to 1 h are filled from REST where the exchange allows it. The rest stays a visible gap.
- The time before the data is told apart from a gap.

Not in this step: the choice of coins, many tickers on one connection, removing analytics, spot and COIN-M from the screen.

It would be a failure if: trades were counted twice or lost at the edge of the deleted part; deleting held up live trades; a gap or an unrecorded time looked like zero.

## Approaches

1. **Delete by time in small portions, in the same database (chosen).** Recording goes on meanwhile. The file does not shrink, but its free pages are used again, so it stops growing.
2. **A file for each day.** A day is deleted at once and gives its space back, but every query, segment and ranking window would have to work across files.
3. **Delete and compact at night.** Gives the space back, but compacting blocks writing for long and needs as much free disk as the database takes.

## Deleting

- Kept: 7 days and 1 hour, by the clock, for every ticker in the database: live, quiet and no longer recorded ones. The hour covers the time between two cleanings, so the period of 7 days is always whole.
- Once an hour and after the start. Tickers take turns, and each portion is a short transaction after which live trades are let in.
- First the segments are cut to the kept time in one transaction, then the rows before it are deleted: bars, cells, series. A cleaning that was interrupted is finished by the next one.
- The last segment of a ticker is never deleted, only shortened: live trades may be extending it, and the stream continues after its last trade.
- Moving the start of the first segment does not make the level workers read their bars again: what they keep is not changed by it.
- Rank entries keep their own shorter time.
- Marks stay, as the user made them. The result of a mark needs prices, so it is unknown once they are deleted.
- A cleaning that fails is logged and tried again an hour later. Recording goes on.

## Holes

- There is no hole before the first stored trade. History is not loaded.
- A hole of more than 1 h is permanent from the start: no attempts, no error. Its length is counted from the last trade before it to the first after it.
- A hole of up to 1 h is loaded through REST, tried at once, after 30 s and after 90 s, then less often, until 24 h after its end by the clock.
- When the exchange does not offer the trades by its own rules, the hole is permanent at once: its lists of latest trades only move further away.
- Ranking waits for a hole for the first 3 attempts only. Then it goes on: across a short hole (5 min or less) without a new warm-up, after a longer one with it, as today. What a hole filled later changes stays as it is today.
- What this means for each exchange: Binance and OKX fill the whole hour. Bybit gives its latest 1000 trades, 20 to 60 s of BTC, and Hyperliquid a few seconds. A longer break on their busy tickers stays a gap, and one of more than 5 min restarts the warm-up of 24 h. Until now Bybit was completed from the archive of the next day.
- `loadHole` of the connectors no longer reads daily archives. The research reads those of Binance and keeps them. The archive code of OKX and Bybit is removed, as nothing else uses it.

## Screen

- The status and every level column know when the stored data of the ticker begins. The list of gaps holds only what is missing after that.
- A period that begins earlier says "Data from 27 Dec 14:05". This is a note, not a warning.
- A period with nothing stored in it says "Nothing recorded in this period". "No trades in this period" is left for a recorded time without trades.
- The time before the data counts as missing volume, as today: more than 5 min of it makes a column incomplete, so its sums are shown as "≥" and it does not confirm.
- "Loading history" becomes "Filling a gap".

## An existing database

Before the first run on it a copy is made and checked. Nothing is migrated: the first cleaning deletes what is older than the kept time, and a break since the last recording stays a gap.

## Proof

Deleting and the limits of holes work on stored data, so the plan marks them for evidence-tests. To prove: volumes, bars and series inside the kept time are the same before and after a cleaning; a cleaning stopped at any portion and started again ends the same; live trades saved during a cleaning are all there; no trade is counted twice when the stream continues after a cleaned segment; holes just under and just over 1 h.

A trial on a copy of a real database measures the longest pause of a portion and shows that the file does not grow after a second cleaning.

## Left to the builder

The size of a portion, where the cleaning lives in the engine, and the names of new fields.
