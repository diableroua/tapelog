# Decisions

What the owner of the project decided, oldest first. A later entry wins over an earlier one. Entries up to 2026-12-26 were written down on 2026-12-27 from the history of the work.

## 2026-12-20 Market orders only, no charts

- What: the terminal shows executed market orders, as a tape and as a table of price levels. No order book, limit orders, charts or indicators.
- Why: a limit order can be withdrawn at any moment, an execution is a fact. Without the order book there is much less to store. The terminal should be as light and fast as possible.
- Replaces: the first plan, which recorded the order book

## 2026-12-20 Facts, not signals

- What: the terminal gives true information and later becomes a tool for testing algorithms and strategies. It is not built on signals.
- Why: what everybody sees, such as charts, large prints and indicators, gives no advantage.
- Replaces: the first plan, which was built around signals and alerts

## 2026-12-20 English in the repository

- What: code, comments, documents and skills are in English.
- Why: not recorded
- Replaces: nothing

## 2026-12-20 Small modules

- What: independent parts in folders of their own, one component per `.tsx` file, with its styles, constants and helpers beside it.
- Why: large mixed files are hard to maintain.
- Replaces: nothing

## 2026-12-20 Guides for modules

- What: each main module has a short `CLAUDE.md` that is read before its code and kept up to date.
- Why: agents spend fewer tokens and open code only when they need it.
- Replaces: nothing

## 2026-12-21 Labels and signals are optional

- What: every label and signal is a tool that is set up and turned on separately. Alerts are put off, new tools come only on request.
- Why: it is not clear yet which of them will work.
- Replaces: nothing

## 2026-12-22 Short holes do not stop the labels

- What: a hole of up to 5 min that cannot be filled stays visible, but labels go on. A longer one stops them for 24 h.
- Why: not recorded
- Replaces: any hole that could not be filled restarted the 24 h

## 2026-12-22 Tiled windows

- What: windows share the screen without overlapping. There is one layout, saved by itself, and a reset. All levels are one window, each tape is its own.
- Why: not recorded
- Replaces: a fixed screen

## 2026-12-22 Tests that prove something

- What: behaviour is covered by deterministic tests that each prove a rule. A separate agent writes them.
- Why: tests written only for coverage are worth nothing.
- Replaces: nothing

## 2026-12-25 React, Next.js and GitHub Actions

- What: the interface uses React, Next.js with server rendering and React Query. GitHub Actions run the checks and later the deployment.
- Why: the owner wants a full-stack set of tools in this project.
- Replaces: Preact and as few dependencies as possible

## 2026-12-25 Airbnb style

- What: the code follows the Airbnb style, with 2 spaces.
- Why: better formatting
- Replaces: indents of 4, from 2026-12-20

## 2026-12-25 No licence

- What: the repository is public to read, but nobody may reuse the project.
- Why: the owner does not want it reused.
- Replaces: nothing

## 2026-12-25 Sign-in for everybody

- What: anybody can sign in, with Google and other common ways. Users and settings live in NestJS with PostgreSQL.
- Why: every user can set the terminal up for themselves.
- Replaces: a terminal for one person

## 2026-12-25 Market data in the browser

- What: each user's browser downloads, calculates and keeps the data of the chosen coin. The server only coordinates. Bybit is shown from the moment a coin is opened.
- Why: many users at once could overload one server, and it should not collect large amounts of data.
- Replaces: the local service as the place of recording
- Replaced on 2026-12-27, see The server records

## 2026-12-25 The server is chosen last

- What: which server is needed, and how large, is decided when the development is finished.
- Why: only then is it known what it has to carry.
- Replaces: trying an existing server at once

## 2026-12-26 Comparison with the wishes

- What: at the end of a stage the result, the spec and the wishes are compared. For each difference the owner decides whether the project or the document changes, and decisions are kept here.
- Why: documents and result should agree, and differences were often deliberate.
- Replaces: nothing

## 2026-12-27 The server records

- What: the server collects trades itself and keeps them for a week. History is no longer downloaded in bulk, and the engine in the browser is dropped.
- Why: not every exchange gives its history, and old data only shows a reaction to a distant past, while the terminal is about what happens now. A browser collects only while its page is open.
- Replaces: Market data in the browser, 2026-12-25, and the loading of the last 8 days

## 2026-12-27 Coins are chosen by turnover

- What: Binance USD-M leads. A coin is recorded when it turns over at least $100M there in 24 h, and then on every other exchange that has it, whatever its turnover there. This is checked every hour. A coin leaves after three days below $50M. Only the administrator adds others. The limits are settings.
- Why: it limits storage and the stream of trades, so that a small server can carry it. Coins with a small turnover are considered poor for trading.
- Replaces: a ticker is recorded when a user chooses it

## 2026-12-27 The frame first, analytics later

- What: the work is now only about receiving, storing and showing data. Analytics is a stage of its own, as trading is. The analytics that exist leave the screen until then.
- Why: the focus is on the data first.
- Replaces: efficiency, labels, reactions and marks as part of the main screen

## 2026-12-27 Only USD-M futures

- What: spot and COIN-M leave the terminal.
- Why: the trading will rather be scalping, and USD-M is the most active and liquid market.
- Replaces: the choice between spot, USD-M and COIN-M, from 2026-12-20

## 2026-12-27 Development by the process of Superpowers

- What: design, plan, tests first, independent review, merge. It also chooses the models, so the project keeps no scoring of its own. Plugins that bring a second process for the same work are switched off in this project.
- Why: the next stage deletes stored data and carries a much larger load, where mistakes are expensive.
- Replaces: choosing a model by a score, from 2026-12-25

## 2026-12-27 The administrator can switch coins off

- What: a coin that passes the turnover limit can be switched off by the administrator and on again at any time. Switching it off deletes its data, after a confirmation. The data of any coin, recorded or not, can also be cleared alone. A coin that leaves by its turnover keeps its data for the 7 days.
- Why: the heaviest coins take much of the server, and are not needed while smaller ones are traded. They must stay available for later.
- Replaces: every coin above the limit is recorded

## 2026-12-27 Breaks longer than the exchange's own lists stay gaps

- What: daily archives no longer complete a break, also on Bybit, where they did so the next day. A break of more than 1 h is not filled on any exchange.
- Why: the server records around the clock, so breaks are short, and history is no longer loaded.
- Replaces: holes are completed from archives, as far as each exchange publishes them

## 2026-12-27 Marks stay as a trainer

- What: marks stay on the screen in stage 5, and their results are kept for good, also after the prices are deleted.
- Why: the user practises reading the tape, and only many marks tell skill from luck.
- Replaces: marks leave the screen until stage 7, from The frame first, analytics later

## 2026-12-28 Each task is reviewed by change-review:task-reviewer

- What: the agent `change-review:task-reviewer` of the owner's plugin reviews each task right after it is built, in place of the project's agent `reviewer`. What only `reviewer` knew about this project now stands in the rules of `CLAUDE.md`, the rest stood in the guides already. `reviewer` stays in `.claude/agents/`, unused, until the new agent has reviewed two real tasks well. Then it is deleted, with its mention in `developer.md`.
- Why: in a small trial on earlier tasks the new agent, after a rework, found the two defects that it had missed before, and on two new tasks more serious ones than `reviewer`. Checks that stand in the rules bind the builder too, not only the reviewer, and one agent is kept up to date for all projects.
- Replaces: `reviewer` for the review of each task, from Development by the process of Superpowers

## 2026-12-28 Only crypto is chosen by turnover

- What: stocks, indices and commodities on Binance USD-M are not recorded by their turnover. The administrator can add one by hand.
- Why: on a weekday they nearly double the number of tickers (72 besides 104), and the server is planned small.
- Replaces: every coin above the limit, from Coins are chosen by turnover

## 2026-12-28 The unit of Binance leads

- What: a coin that another exchange counts in another unit is converted to the unit of Binance, for example PEPE on OKX to 1000PEPE.
- Why: one coin then stands in one table on all exchanges. The price in that column differs from the one the exchange shows.
- Replaces: `1000PEPE` and `PEPE` are different coins

## 2026-12-28 The administrator has a page in the terminal

- What: coins are added, switched off and cleared on a page of its own, until stage 6 brings the sign-in. A coin is switched off as a whole, on all exchanges. There is no limit on the coins added by hand.
- Why: only the owner can open the terminal today, and a page is easy to close to others later. The owner alone adds coins, so a limit would only hold the owner back.
- Replaces: a fixed number of places for coins below the limit

## 2026-12-28 One connection per ticker stays

- What: connections shared by many tickers are not built. Hyperliquid keeps its one, as it allows only 10.
- Why: measured with 87 tickers, sharing saves about 22 MB and 1.6% of a core, while one lost connection would make a gap in every ticker of the exchange.
- Replaces: connections that carry many tickers, planned for step 2 of stage 5

## 2026-12-28 Spot and COIN-M go before the page of the administrator

- What: after the choice of coins by turnover, spot and COIN-M leave the terminal first, then the page of the administrator is built, then the screen loses its analytics. Until then nothing is built for spot and COIN-M.
- Why: only USD-M stays, so the page need not know markets that leave.
- Replaces: the order in which all of step 3 came after the page of the administrator

## 2026-12-29 What spot and COIN-M leave behind

- What: the upgrade stops their tickers and deletes nothing. Their prices age out after 7 days, the results of their marks are kept first, and the marks stay in the statistics. A saved view of spot or COIN-M is forgotten: the first recorded coin opens.
- Why: deleting at once would need code of its own for data that is gone within days anyway. Turning a saved view into the USD-M coin of the same name would need a rule for `PEPE` and `1000PEPE` that is used once.
- Replaces: the start of spot and COIN-M tickers by hand

## 2026-12-29 The agent reviewer is deleted

- What: `.claude/agents/reviewer.md` is gone, `change-review:task-reviewer` reviews every task. `developer`, `small-task` and `test-engineer` may read stored data from a copy of the user's database, made with the command of the skill `exchange-connector`, which only reads the database. They open it for nothing else. `researcher` gets no copy: its scripts read the archives of Binance.
- Why: the new agent has reviewed more than the two real tasks asked for, and found serious defects in most of them without a false one. What it missed, the review of the whole branch found. These three forbade the database without naming the copy that `CLAUDE.md` allows.
- Replaces: `reviewer` stays unused until the new agent has proved itself, from Each task is reviewed by change-review:task-reviewer
