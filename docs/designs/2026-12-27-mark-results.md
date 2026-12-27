# Keep the results of marks

Approved on 2026-12-27.

## Why

The user practises reading the tape: U or D says where the price is expected to go, and the terminal shows whether it did. Only many marks tell skill from luck, so their results have to add up over months. Prices are kept for 7 days, and with them the results of older marks are lost.

## Goals

- The result of a mark is kept for as long as the mark.
- The statistics show the mean after fees and the share of correct marks, for the first ticker shown and for all tickers together.
- Marks stay on the screen in stage 5, step 3, when the other analytics leave it.

Not in this step: other horizons, statistics by day or by condition, charts, export.

It would be a failure if a result were kept as known without a price, or if it were fixed before a hole around it could still be filled.

## Approaches

1. **Keep the three moves with the mark (chosen).** Simple and small.
2. Keep the prices around each mark. Results could be calculated again by other rules, but it needs a second cleaning with its own exceptions.
3. Keep only the sums. A single mark could no longer be looked at or deleted.

## Results

- Changed after the review on 2026-12-27: a result with an unknown move is no longer kept at 27 h, but when its prices may be deleted. A clock that is ahead for a while would have fixed it as unknown for good.
- For the first 27 h a result is calculated from the prices at every look, as today: the last price it needs comes 61 min after the mark, a hole around it is at most 1 h long and is tried until 24 h after its end.
- Then, 27 h included, the hourly cleaning keeps it if all three moves are known. A kept result never changes.
- A result with an unknown move is still calculated at every look, until the cleaning that may delete its prices: the mark is at or before the time before which that cleaning deletes. It keeps the result before it deletes any price.
- A move without a price within 10 s of the needed time is unknown, is then kept as unknown, and is not counted.
- When keeping the results of a ticker fails, its prices are not deleted. It is logged and tried again an hour later, as a failed cleaning is.
- A deleted mark leaves the statistics.
- Switching a coin off or clearing its data (step 2) does not touch marks: they are the user's own history. What is known of their results is kept first.

## Statistics

- For each of 5, 15 and 60 min: the mean move in the expected direction after 10 bps of fees, the share of correct marks, and how many are counted. Correct: above zero after fees.
- All tickers: every mark in the database, also of tickers that are no longer recorded.
- With nothing to count the mean and the share are unknown, not zero.

## Left to the builder

The form in which the moves are stored, and the layout of the rows of the statistics within the present table.
