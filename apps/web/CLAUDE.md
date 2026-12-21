# Interface

Shows service data and calculates nothing about the market itself. Preact, CSS modules, no other libraries.

## Where to look

- Screen layout and what features share: `app/Terminal/Terminal.tsx`
- Market type, exchange and ticker: `features/markets/`
- Filters, saved state: `features/filters/`, rules in `features/filters/helpers.ts`
- Level table and its details: `features/levels/`
- Tape, pause, live updates of rows: `features/tape/`, start with `features/tape/useTape.ts`
- Connection, loading, gaps: `features/status/`
- U and D marks: `features/marks/`
- Number and time formats: `lib/format.ts`. Shared colours: `styles/base.css`
- Requests and the live stream: `api/client.ts`, `api/liveStream.ts`

## Rules

- `components/`: universal, know nothing about trading. `features/`: one folder per independent part. `hooks/`, `lib/`, `api/`: shared code. `app/` puts features together.
- Dependencies go one way: `app` → `features` → `components`, `hooks` → `lib`, `api`. A feature never imports another feature.
- One component per `.tsx` file, in a folder of its own with `index.ts` and, when needed, a CSS module with the same name.
- Types, constants, helpers and hooks sit next to the components that share them. Helpers have tests.
- Do not present labels or levels as signals. Show unknown values as unknown, not as zero.

## Not visible from the code

- Live data arrives twice a second. Subscribe with `useLive` in the component that shows it, not in `app/`.
- Text fields use `DraftInput`: a plain controlled input loses unfinished text when something redraws it.
- Long tables redraw often: rows use `memo`, so pass them unchanged objects and stable callbacks.
- Saved filters can come from an older version or name a ticker that is no longer recorded.

## After a change

`pnpm check` and `pnpm test`, then look at it in a browser. There are no component tests. Use the Vite server, not a build, while the user's terminal is running.
