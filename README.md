# Tapelog

A terminal for the crypto trade tape. It shows which market orders move the price, which get absorbed, and what happened at these prices before. It has no charts, indicators or order book, and it shows facts, not trading signals.

Today it runs on your own computer. A hosted version with sign-in is planned.

## What it does

- Records every trade of the USD-M coins with a large turnover on Binance, there and on OKX, Bybit and Hyperliquid, and of the spot and COIN-M tickers you choose on Binance.
- Merges trades into series of market orders and compares their size with their effect on the price.
- Keeps the history of each price level: volume, visits, and whether the price held or broke through.
- Lines up one coin across exchanges and adds up the volume by level.
- Loads missed trades from the exchange where it can, and shows the rest as a gap, never as zero.

## Run

Needs Node.js 26 or newer and pnpm.

```sh
pnpm install
pnpm start
```

Open http://127.0.0.1:8377; Ctrl+C stops everything. For now the terminal listens only on this computer. It needs no exchange keys, as it reads public market data.

## How it is built

A pnpm workspace in TypeScript:

| Folder | What is there |
|---|---|
| `packages/core` | Calculations: pure functions without dependencies, used for live data and history |
| `packages/contracts` | Types and the request guard shared by the service and the interface |
| `packages/exchanges` | One interface and a connector for each exchange |
| `packages/engine` | Loading, storage in SQLite and level queries, without anything that only Node has |
| `apps/service` | Runs the engine in Node: database file, worker threads, HTTP API, live updates over SSE |
| `apps/web` | Interface in Next.js and React Query: the server draws the windows, the browser fills them with live data |
| `apps/research` | Tests of hypotheses on exchange archives |

## Checks

```sh
pnpm check   # formatting, types and ESLint with the Airbnb rules
pnpm test    # tests

pnpm exec playwright install chromium   # once
pnpm test:browser                       # the main scenario in a real browser, without a network
```

GitHub runs them for every pull request, and also looks for keys and passwords in the history and for known vulnerabilities in the libraries.

Important rules are covered by tests that were shown to fail when the code is broken on purpose; `docs/tests.md` lists them.

## Documents

- `docs/spec.md`: what the terminal does and how each metric is defined
- `docs/exchanges.md`: how the exchange APIs behave
- `docs/hypotheses.md`: ideas tested on history, including those that failed
- `docs/decisions.md`: what was decided, when and why

## Rights

Copyright (c) 2026 diableroua. All rights reserved. The code is public to read; there is no licence to use, copy or change it in other projects.
