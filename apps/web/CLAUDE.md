# Interface

Shows service data and calculates nothing about the market itself. Next.js (App Router), React Query for requests, CSS modules, no other libraries. Next differs between versions: the documentation of the installed one is in its package, under dist/docs.

## Where to look

- What the server draws: `app/page.tsx`, the windows without content `app/TerminalShell/TerminalShell.tsx`; from it to the live terminal: `app/App.tsx`. Every request passes `proxy.ts`: our own pages only, `/api/` on to the service
- Windows: `app/Terminal/Terminal.tsx`; levels window `app/LevelsBoard/LevelsBoard.tsx` with column headers `app/ColumnHead/ColumnHead.tsx`; tape window `app/TapeWindow/TapeWindow.tsx`, its title `app/TapeHead/TapeHead.tsx`
- Tiling, dragging, splitters, tree operations: `components/Tiling/`, rules in `components/Tiling/helpers.ts`. Which windows exist, default layout, where a new window goes, saving: `features/layout/`
- Market type, coin, ticker per exchange, start and stop of a recording: `features/markets/`. USD-M is chosen by the service (`isChosenByTurnover`): the screen offers what is recorded and starts and stops nothing
- Filters, the saved view (coin, hidden and chosen columns), steps: `features/filters/`, rules in `features/filters/helpers.ts`. Levels of all columns on the reference scale, summary, details: `features/levels/`, start with `LevelsGrid`
- Tape, pause, live updates of rows: `features/tape/`, start with `features/tape/useTape.ts`
- Connection, loading, gaps (status window, and a mark in each tape title): `features/status/`. Gaps and the start of the data come from the service (`Status.gaps`, all of them, `Status.dataFromTs`); the interface only cuts gaps to the period
- U and D marks: `features/marks/`. Formats: `lib/format.ts`. Shared colours, one meaning each: `styles/base.css`. Requests and the live stream: `api/client.ts`, `api/liveStream.ts`. Defaults of React Query: `api/createQueryClient.ts`; repeated requests: `hooks/polling.ts`; queries used in several places: `queries.ts` of a feature

## Rules

- `components/`: universal, know nothing about trading. `features/`: one folder per independent part. `hooks/`, `lib/`, `api/`: shared code. `app/` puts features together.
- Dependencies go one way: `app` → `features` → `components` → `hooks` → `lib`, `api`. A feature never imports another feature.
- One component per `.tsx` file, in a folder of its own with `index.ts` and, when needed, a CSS module with the same name. Types, constants, helpers and hooks sit next to the components that share them. Helpers have tests.
- Do not present labels or levels as signals. Show unknown values as unknown, not as zero. Labels are off until the user turns them on.
- A column marked `isIncomplete` (gaps and the time before its data of over 5 min in total in the period) makes the summary incomplete: its volume is a partial sum and the column does not confirm. Shorter gaps are still shown.
- `levelOf` is the only `core` function used here, `MARK_FEES_BPS` the only constant. A column's level minus its shift is the reference level; a column that is not aligned is shown at its own prices.

## Not visible from the code

- The server knows only what the service keeps: markets, venues, layout. Filters, the clock and the time zone belong to the browser, so what depends on them is drawn after hydration (`useIsHydrated`), never in `TerminalShell`: a different first drawing is an error of hydration. Market data is asked for by the browser only, through `api/`. `app/page.tsx` imports `queries.ts` of a feature, not its `index.ts`, which also holds components for the browser. A query without an answer is left out of the page, and the browser asks for it.
- Live data arrives twice a second. Subscribe with `useLive` in the component that shows it, not in `app/`. The exceptions, read in `Terminal`, select what rarely changes: `useReaction` (`features/filters/useReaction.ts`) the smallest reaction size the step allows, `useFollowMarkets` the ids of the markets, to ask for the list again.
- What `useLive` and `useStore` select is a value or an object already held: a new object at every call never stops redrawing. `StrictMode` runs effects twice in development, so an effect drops answers that come after its cleanup. It returns only a cleanup: put a call that returns something in braces (`scrollIntoView` gives a promise in new browsers, and React then empties the page).
- Text fields use `DraftInput`: it keeps unfinished text until Enter or leaving the field. Hovering uses `useHover`, never `onPointerEnter`, `onPointerLeave` or their mouse twins: React misses them when the element under the pointer is removed. Tooltips use `tip()` of `components/Tooltip/`, never `title`: the browser hides a native tooltip when its text or the node under the pointer changes, and after 10 s. Windows clip their content: what opens over them (`SearchSelect`, `WindowMenu`, tooltips) is a popover placed by CSS anchors.
- Long tables redraw often: rows use `memo`, so pass them unchanged objects and stable callbacks. The levels grid keeps unchanged rows between polls (`reuseRows`) and reads the price only as level numbers, so a price tick does not redraw it.
- A query fails by never giving up: read `failureReason`, not `error`, which stays empty. `polling()` asks nothing while the tab is hidden, and a query passes its `signal` on, so that a new key aborts the old request. Levels of long periods are polled less often, and a period that has ended only once (`refreshMs`). The recorded tickers and the chosen coins change on the server, so `features/markets/queries.ts` asks for them every minute. What the user's own start or stop writes there goes through `changeMarkets`, or an older answer brings the old list back.
- Lists that keep unchanged rows themselves (`reuseRows`, `mergeRows`) turn `structuralSharing` off: React Query compares by place in the list, and a new row on top moves them all. The live stream is not a query: `useTape` only adds its series to the stored ones. `liveStream` opens it again itself after an error answer, which Next gives while the service is away and after which a browser gives up.
- The levels grid is a CSS subgrid of the levels window, so its columns line up with the headers. Its scrollbar is not subtracted from the last track: those cells keep room for it.
- The layout is a file of the service (`/api/layout`). It is asked for again after hydration and locked until then: on a reload the server draws the page before the old one has saved its last change. Filters stay in `localStorage` and can come from an older version or name a ticker no longer recorded. The layout keeps windows not shown (hidden columns, other market types) in place. Windows are one flat list by id, placed from `boxesOf`, so layout changes never mount them again. The hovered level and the levels (polled by `app/LevelsSource/LevelsSource.tsx`, open window or not) reach the windows through stores (`hooks/createStore.ts`), not through `Terminal`.

## After a change

`pnpm check` and `pnpm test`, then look at it in a browser: no errors, React or hydration warnings in its console. There are no component tests; `pnpm test:browser` (`browser-test/`) checks the main scenario on a build: numbers, a live trade, a filter and windows after a reload, a gap, errors in the console. Use the development server (see the root `CLAUDE.md`), not a build, while the user's terminal is running.
