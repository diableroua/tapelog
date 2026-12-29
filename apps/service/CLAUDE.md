# Service

Runs the engine (`packages/engine/`) in Node: opens the database, starts the exchanges, answers the interface over HTTP and sends it live updates.

## Where to look

- Creating and connecting everything: `src/startService.ts`, the only file that names an exchange (the browser test puts `browser-test/terminal/fakeExchanges.ts` in their place: a new one is added there too). `src/start.ts` runs the whole terminal: this service on a free port and the interface as its child process (`src/startInterface.ts`); `src/main.ts` runs the service alone; stopping on a signal: `src/handleStop.ts`; the time on every printed line: `src/stampLines.ts`, so no message adds it
- The turnover limits of coins from the environment: `src/coinLimits.ts`. The timer of `src/startService.ts` runs `CoinChooser` of the engine, which alone starts and stops tickers: the API has no request for it
- The database file: `storage/openDatabase.ts`; one process per database: `storage/lockDatabase.ts`. Tables and SQL are in the engine
- Level queries in workers: `levels/LevelReader.ts`, one job at a time per worker, skipping queries the client abandoned. Each market asked for in the last minute (`RECENT_MS`) has a home worker that keeps its bars between queries. Messages to them: `levels/jobs.ts`
- API: `server/routes.ts`, parameters in `server/params.ts` (an exchange is asked for by its name alone), types in `packages/contracts/src/`. Window layout of the interface: `layout/`, a file named after the database (`tapelog.layout.json`, `layout/layoutPathOf.ts`)

## Rules

- `server/` is HTTP only. Level workers open the database read-only and never migrate it. Their connections keep SQLite from emptying the WAL file by itself, so the writer does it when it closes (`storage/openDatabase.ts`), waiting at most 1 s for their reads; a stop tells them to end but never awaits them. Other folders are imported through their `index.ts`; tests may reach inside.
- Keep the Host and Origin checks (`createGuard` of `packages/contracts/`), and listen only on 127.0.0.1. The interface checks the browser's request itself (`apps/web/src/proxy.ts`), as this service then sees the Host that Next asks it by.

## Not visible from the code

- The database can be in use by the user's running terminal. Test with `TAPELOG_PORT` and `TAPELOG_DB` on a separate port and file, and stop only what you started.
- `pnpm start` builds the interface into the .next folder of `apps/web`, which a running terminal serves its pages from. So it starts the service first and refuses, before it builds, when the port or the database is in use. A second terminal from the same folder with another port and database, or a build by hand, still breaks the page of the first: use another folder, or `src/main.ts` with the development server. The interface ending by itself stops the service, and it ends with the service, even a killed one.

## After a change

`pnpm test`, then start the terminal on a separate port and database, stop it and start it again.
