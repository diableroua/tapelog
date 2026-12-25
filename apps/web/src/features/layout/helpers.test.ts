import { QueryObserver, dehydrate, environmentManager, hydrate } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAYOUT_VERSION, createQueryClient, type Layout } from '../../api';
import { leavesOf, removeWindow, type TileNode } from '../../components';
import { moveWindow } from '../../components/Tiling/helpers';
import { RETRY_MS, SAVE_MS } from './constants';
import {
  arrange,
  createSaver,
  defaultLayout,
  layoutStateOf,
  repairLayout,
  tapeWindow,
} from './helpers';
import { layoutQuery } from './queries';

const [binance, bybit, okx] = ['Binance', 'Bybit', 'OKX'].map(tapeWindow) as [
  string,
  string,
  string,
];
const fixed = ['filters', 'levels', 'status', 'detail', 'marks'];
const presentWith = (...tapes: string[]) => [
  'filters',
  'levels',
  ...tapes,
  'status',
  'detail',
  'marks',
];

it('puts filters on top, levels over the tapes and the rest on the right', () => {
  const root = defaultLayout([binance, bybit]);
  expect(root).toMatchObject({
    dir: 'column',
    children: [
      'filters',
      {
        dir: 'row',
        children: [
          { dir: 'column', children: ['levels', { dir: 'row', children: [binance, bybit] }] },
          { dir: 'column', children: ['status', 'detail', 'marks'] },
        ],
      },
    ],
  });
  expect(leavesOf(defaultLayout([]))).toEqual(fixed);
});

describe('repairLayout', () => {
  it('drops unknown windows and closed ones that are open', () => {
    const root: TileNode = { dir: 'row', children: ['levels', 'chart', binance], sizes: [1, 1, 2] };
    expect(
      repairLayout({ version: 1, root, closed: ['marks', 'marks', 'levels', 'news'] }),
    ).toEqual({
      root: { dir: 'row', children: ['levels', binance], sizes: [1 / 3, 2 / 3] },
      closed: ['marks'],
    });
  });

  it('has nothing to repair without a layout', () => {
    expect(repairLayout(null)).toBeNull();
  });
});

describe('arrange', () => {
  const root = defaultLayout([binance, bybit]);

  it('keeps a complete layout as it is', () => {
    expect(arrange(root, [], presentWith(binance, bybit))).toEqual(root);
  });

  it('keeps the place of a hidden column and leaves closed windows closed', () => {
    const without = removeWindow(root, 'marks');
    expect(arrange(without, ['marks'], presentWith(bybit))).toEqual(without);
  });

  it('brings a hidden tape back where it was after other changes', () => {
    const three = defaultLayout([binance, okx, bybit]);
    const hidden = arrange(three, [], presentWith(binance, bybit));
    // While OKX is hidden the user moves the marks; then shows OKX again.
    const moved = moveWindow(hidden, 'marks', 'levels', 'left');
    const shown = arrange(moved, [], presentWith(binance, okx, bybit));
    expect(shown).toEqual(moved);
    expect(shown).toMatchObject({
      children: [
        'filters',
        {
          children: [
            { children: [{ children: ['marks', 'levels'] }, { children: [binance, okx, bybit] }] },
            {},
          ],
        },
      ],
    });
  });

  it('puts a new tape beside the tapes in the order of the columns', () => {
    expect(leavesOf(arrange(root, [], presentWith(binance, okx, bybit)))).toEqual(
      leavesOf(defaultLayout([binance, okx, bybit])),
    );
    const first = arrange(root, [], presentWith(okx, binance, bybit));
    expect(leavesOf(first)).toEqual(leavesOf(defaultLayout([okx, binance, bybit])));
    // The last column has only a tape before it.
    const last = arrange(root, [], presentWith(binance, bybit, okx));
    expect(leavesOf(last)).toEqual(leavesOf(defaultLayout([binance, bybit, okx])));
  });

  it('puts a tape under the levels when it is the only one', () => {
    const shown = arrange(defaultLayout([]), [], presentWith(okx));
    expect(leavesOf(shown)).toEqual(leavesOf(defaultLayout([okx])));
  });

  it('gives a reopened window its default neighbours', () => {
    const without = removeWindow(root, 'detail');
    expect(leavesOf(arrange(without, ['detail'], presentWith(binance, bybit)))).not.toContain(
      'detail',
    );
    expect(leavesOf(arrange(without, [], presentWith(binance, bybit)))).toEqual(leavesOf(root));
    const noFilters = removeWindow(root, 'filters');
    expect(arrange(noFilters, [], presentWith(binance, bybit))).toMatchObject({
      dir: 'column',
      children: ['filters', { dir: 'row' }],
    });
  });

  it('puts reopened levels above all the tapes', () => {
    const three = removeWindow(defaultLayout([binance, okx, bybit]), 'levels');
    expect(arrange(three, [], presentWith(binance, okx, bybit))).toMatchObject({
      children: [
        'filters',
        {
          children: [
            {
              dir: 'column',
              children: ['levels', { dir: 'row', children: [binance, okx, bybit] }],
            },
            {},
          ],
        },
      ],
    });
  });

  it('puts reopened levels above hidden tapes too', () => {
    const three = removeWindow(defaultLayout([binance, okx, bybit]), 'levels');
    const tapesUnderLevels = {
      children: [
        'filters',
        {
          children: [
            {
              dir: 'column',
              children: ['levels', { dir: 'row', children: [binance, okx, bybit] }],
            },
            {},
          ],
        },
      ],
    };
    // Bybit hidden at the end of the row, then shown again.
    const reopened = arrange(three, [], presentWith(binance, okx));
    expect(arrange(reopened, [], presentWith(binance, okx, bybit))).toMatchObject(tapesUnderLevels);
    // Only one tape shown.
    expect(arrange(three, [], presentWith(okx))).toMatchObject(tapesUnderLevels);
  });

  it('places windows when all were closed', () => {
    expect(arrange(null, [], ['levels'])).toBe('levels');
    expect(arrange(null, fixed, presentWith())).toBeNull();
    expect(arrange(null, [], [binance, 'levels'])).toEqual({
      dir: 'column',
      children: ['levels', binance],
      sizes: [0.6, 0.4],
    });
  });
});

// docs/spec.md, Screen: the page arrives with the saved layout; "it cannot be changed until the browser has the latest
// one, so a saved layout is never written over".
it('shows the layout that came with the page, but is not ready before the service has answered', async () => {
  vi.useFakeTimers();
  // Without a window React Query takes this for a server, where nothing is repeated.
  environmentManager.setIsServer(() => false);
  const [old, latest] = ['levels', 'marks'].map((root): Layout => ({
    version: LAYOUT_VERSION,
    root,
    closed: [],
  })) as [Layout, Layout];
  const server = createQueryClient();
  // The clock of the browser is behind: the layout seems to come from the future.
  server.setQueryData(layoutQuery.queryKey, old, { updatedAt: Date.now() + 60_000 });
  const client = createQueryClient();
  hydrate(client, dehydrate(server));
  const load = vi
    .fn(async (): Promise<Layout | null> => latest)
    .mockRejectedValueOnce(new Error('refused'));
  const observer = new QueryObserver(client, { ...layoutQuery, queryFn: load });
  const stop = observer.subscribe(() => {});
  const state = () => layoutStateOf(observer.getCurrentResult());

  expect(state()).toEqual({ layout: old, isReady: false, isFailed: false });
  await vi.advanceTimersByTimeAsync(RETRY_MS - 1);
  expect(state()).toEqual({ layout: old, isReady: false, isFailed: true });
  await vi.advanceTimersByTimeAsync(1);
  expect(state()).toEqual({ layout: latest, isReady: true, isFailed: false });
  stop();
  client.clear();
  server.clear();
  vi.useRealTimers();
});

// docs/spec.md, Screen: the layout is "saved half a second after a change".
describe('createSaver', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });
  afterEach(() => vi.useRealTimers());

  const saverOf = () => {
    const sent: [string, boolean][] = [];
    const saver = createSaver<string>((value, keepalive) => sent.push([value, keepalive]), SAVE_MS);
    return { saver, sent };
  };

  it('refuses a change before the service has answered and never sends it', () => {
    const { saver, sent } = saverOf();
    expect(saver.change('default moved', false)).toBe(false);
    vi.advanceTimersByTime(10_000);
    saver.flush(true);
    expect(sent).toEqual([]);
  });

  it('sends only the last of quick changes, half a second after it', () => {
    const { saver, sent } = saverOf();
    expect(saver.change('first', true)).toBe(true);
    vi.advanceTimersByTime(300);
    saver.change('second', true);
    vi.advanceTimersByTime(499);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([['second', false]]);
    vi.advanceTimersByTime(10_000);
    expect(sent).toHaveLength(1);
  });

  it('sends a waiting change at once when the page hides, and only once', () => {
    const { saver, sent } = saverOf();
    saver.flush(true);
    expect(sent).toEqual([]); // nothing changed, nothing is written
    saver.change('moved', true);
    vi.advanceTimersByTime(100);
    saver.flush(true);
    expect(sent).toEqual([['moved', true]]);
    vi.advanceTimersByTime(10_000);
    saver.flush(true);
    expect(sent).toHaveLength(1);
  });
});
