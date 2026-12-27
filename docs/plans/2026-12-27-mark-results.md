# Keep the results of marks: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Results of marks are kept for good, and the marks window shows the mean and the share of correct marks for the first ticker and for all tickers.

**Architecture:** The hourly cleaning keeps the three moves of every mark older than 27 h in the `marks` table before it deletes prices. `listMarks` reads kept moves and calculates the others. The engine counts the statistics, the interface only shows them.

**Tech Stack:** TypeScript, Node 26, `node:sqlite`, React, Vitest. No new dependencies.

**Approved** with its design on 2026-12-27, to be built by superpowers:subagent-driven-development.

**Spec:** `docs/designs/2026-12-27-mark-results.md`

## Global Constraints

- A result is kept 27 h after its mark by the clock, exactly 27 h included, and never changes after that.
- Fees: 10 bps. Correct: the move minus fees is above zero, zero itself is not correct.
- Unknown is `null`, never zero. With nothing to count `mean` and `correct` are `null`.
- The schema changes only by a new entry at the end of `migrations.ts`.
- No Node API in `packages/engine` outside tests. SQL stays in `storage/`. `packages/core` has no clock.
- Tests never use `data/tapelog.db` or port 8377.
- Each task ends with `pnpm test`, `pnpm check` and a commit. A guide or a rule of `docs/spec.md` that a task makes untrue is corrected in its commit. Everything committed is in English.

## Review Focus

- The service was off for more than 7 days: the first cleaning keeps the results before it deletes the prices (task 1).
- A mark of a ticker that is no longer recorded: its result is kept and counted under all tickers (tasks 1 and 2).
- A mark made in a gap: all three moves are kept as unknown, and it is not calculated again (task 1).
- The first ticker has no marks, others do: the window shows the line of all tickers (task 2).
- A database of today with marks: the new column is added and the marks stay (task 1).

---

### Task 1: Keep the results before prices are deleted

**Proof:** evidence-tests

**Files:**

- Create: `packages/engine/src/marks/keepResults.ts`, `packages/engine/src/marks/keepResults.test.ts`
- Modify: `storage/migrations.ts`, `storage/MarkStore.ts`, `storage/Storage.test.ts`, `marks/listMarks.ts`, `marks/listMarks.test.ts`, `marks/index.ts`, `feed/Cleaner.ts`, `feed/Cleaner.test.ts` (all in `packages/engine/src`), `packages/engine/CLAUDE.md`, `docs/spec.md`, `docs/decisions.md`

**Interfaces:**

- Produces: migration 5, `ALTER TABLE marks ADD COLUMN moves TEXT`: a JSON list of three numbers or nulls, NULL while not kept. `StoredMark` gets `moves: Mark['moves'] | null`; `MarkStore.add` takes no moves. `MarkStore.unkept(market: number, toTs: number): StoredMark[]`, marks with `ts <= toTs` and no kept moves. `MarkStore.keep(id: number, moves: Mark['moves'])`. `keepResults(storage: Pick<Storage, 'marks' | 'bars' | 'transaction'>, market: number, nowTs: number): void`, in one transaction. `KEEP_AFTER_MS = 27 * HOUR`, exported from `marks/keepResults.ts`.

- [ ] **Step 1: Write failing tests:**
  - `keepResults.test.ts`: "keeps a result 27 h after its mark, not a ms earlier"; "a kept result stays when its prices are deleted" (`listMarks` before and after `cleanBefore` over all bars gives the same moves); "keeps a move without a price as unknown, and does not calculate it again when a price comes later"; "leaves the marks of other markets alone";
  - `listMarks.test.ts`: "gives kept moves as they are" beside the present test;
  - `Storage.test.ts`: a database of schema version 4 with a mark opens, the mark is there and its moves are `null`;
  - `Cleaner.test.ts`: "keeps the results of marks before it deletes their prices", with a mark 8 days old on a stopped ticker and the first cleaning; "deletes no prices of a ticker whose results cannot be kept, goes on with the next one and tries again an hour later", logged once with the name of the ticker.
- [ ] **Step 2: Run** `pnpm exec vitest run packages/engine/src/marks packages/engine/src/storage/Storage.test.ts packages/engine/src/feed/Cleaner.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** One function calculates the moves of a mark, used by `listMarks` and `keepResults`. `Cleaner` calls `keepResults` for a market right before its `cleanBefore`, with the time at which the cleaning began, inside the same error handling.
- [ ] **Step 4: Documents.** `docs/spec.md`: Marks (results are kept, no longer unknown after 7 days), Stored under Architecture, and under Recording on the server that marks stay on the screen in step 3 and are not touched when a coin is switched off or its data is cleared. The design decides the words. `docs/decisions.md`, a new last entry "2026-12-27 Marks stay as a trainer": marks stay on the screen and their results are kept for good; why: the user practises reading the tape, and only many marks tell skill from luck; replaces: marks leave the screen until stage 7 (The frame first, analytics later). The guide of the engine: `marks/` also writes results.
- [ ] **Step 5: Run** the same command, then `pnpm test` and `pnpm check`. Expected: PASS. Commit "Keep the results of marks for good".

### Task 2: Statistics for the ticker and for all tickers

**Files:**

- Create: `packages/engine/src/marks/marksView.ts`, `packages/engine/src/marks/marksView.test.ts`
- Modify: `packages/contracts/src/marks.ts`, `packages/core/src/params.ts`, `packages/core/src/index.ts`; `packages/engine/src/`: `marks/index.ts`, `index.ts`, `storage/MarkStore.ts`; `apps/service/src/server/routes.ts`, `apps/service/src/server/server.test.ts`; `apps/web/src/features/marks/`: `useMarks.ts`, `MarksPanel/MarksPanel.tsx`, `MarksSummary/MarksSummary.tsx`, `MarkRow/MarkRow.tsx`, `constants.ts`, `helpers.ts`, `helpers.test.ts`; `docs/spec.md`, `docs/tests.md`

**Interfaces:**

- Consumes: `listMarks` and `StoredMark` of task 1.
- Produces: `MARK_FEES_BPS = 10` in core. In contracts `MarkStats { mean: number | null; correct: number | null; count: number }`, `correct` as a share from 0 to 1, and `MarksView { marks: Mark[]; own: MarkStats[]; all: MarkStats[] }` with one entry for each of 5, 15 and 60 min. `marksView(storage: Pick<Storage, 'marks' | 'bars'>, market: number): MarksView`. `MarkStore.markets(): number[]`, those with marks. GET, POST and DELETE of `/api/marks` answer with a `MarksView`. `meanAfterFees` leaves the interface.

- [ ] **Step 1: Write failing tests:**
  - `marksView.test.ts`, kept moves given by hand: `[30, null, 10]`, `[10, null, 20]`, `[-5, null, 11]` at one market give 5 min `mean` 5/3, `correct` 1/3, `count` 3 (10 is zero after fees, so not correct); 15 min `null, null, 0`; 60 min `mean` 11/3, `correct` 2/3. A mark of another market, not recorded, counts in `all` and not in `own`;
  - `server.test.ts`: adding and deleting a mark answers with `marks`, `own` and `all`;
  - `helpers.test.ts`: the share is written as a whole percent, unknown as the sign that `bps(null)` gives; the window is empty only when no ticker has marks with a result and this one has none at all.
- [ ] **Step 2: Run** `pnpm exec vitest run packages/engine/src/marks apps/service/src/server apps/web/src/features/marks`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** The head of the table has four rows in this order: `Mean after 10 bps fees` and `Correct` for the ticker, then `All tickers: mean` and `All tickers: correct`. Each mean has its count in brackets, as now. The hint of the mean: "Mean move in the expected direction minus 10 bps of fees. Counts only marks with known results". The hint of the share: "Share of marks that are above zero after 10 bps of fees". The hint of an unknown move: "Not known yet, or no trade within 10 s of the needed time".
- [ ] **Step 4: Documents.** Marks in `docs/spec.md`; rows and counts of `docs/tests.md` for both tasks.
- [ ] **Step 5: Run** the same command, then `pnpm test`, `pnpm check` and `pnpm test:browser`. Expected: PASS. Commit "Show how many marks were correct, for all tickers too".
