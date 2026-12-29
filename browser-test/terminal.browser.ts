import { expect, type Page } from '@playwright/test';
import { test } from './fixtures.ts';

const MINUTE = 60_000;
/** The first trade: a whole minute, two hours ago. */
const START = Math.floor(Date.now() / MINUTE) * MINUTE - 120 * MINUTE;

const trade = (ms: number, side: 1 | -1, qty: number, price: number) => ({
  ts: START + ms,
  side,
  qty,
  price,
});

// Trades up to 50 ms apart on one side are one series. The tape shows a series larger than 90% of those before it.
const MORNING = [
  trade(0, 1, 0.1, 100_000), // no price before it, so no series
  trade(MINUTE, 1, 0.1, 100_000), // nothing to compare its size with, so not in the tape
  // A buy of 100 010 + 100 100 = 200 110 dollars, from 100 000 to 100 100: 10 bps.
  trade(2 * MINUTE, 1, 1, 100_010),
  trade(2 * MINUTE + 10, 1, 1, 100_100),
  // A sell of 300 000 dollars, from 100 100 to 100 000: 100 / 100 100 = 9.99 bps.
  trade(3 * MINUTE, -1, 3, 100_000),
  // The price a minute after that sell: 200 / 100 100 = 20.0 bps. As a series of 9990 dollars too small for the tape.
  trade(3 * MINUTE + 55_000, -1, 0.1, 99_900),
];
/** Half an hour later. All too small for the tape: 50 000 dollars are more than only 2 of the 4 series before. */
const LATER = [
  trade(33 * MINUTE, -1, 0.5, 100_000),
  trade(34 * MINUTE, 1, 0.1, 100_250),
  trade(35 * MINUTE, -1, 0.1, 100_000),
];

/** The time zone of the page in playwright.config.ts, which has no summer time. */
const ZONE = 5 * 60 * MINUTE;
/** Local time as the page shows it, with the date when that was yesterday. */
const clock = (ms: number, length: number) =>
  `(?:\\d\\d\\.\\d\\d )?${new Date(START + ms + ZONE).toISOString().slice(11, 11 + length)}`;
/** A row that starts with a time. */
const timedRow = (ms: number, values: string) =>
  new RegExp(`^${clock(ms, 8)}\\s${values.split(' ').map(RegExp.escape).join('\\s')}$`);

const BUY_200K = timedRow(2 * MINUTE, 'Buy 200K 100100.0 +10.00 · ·');
/** Nothing was traded in the 10 s before 5 min had passed, so the price then is unknown: a dot. */
const SELL_300K = timedRow(3 * MINUTE, 'Sell 300K 100000.0 +9.99 +20.0 ·');

/** Where the data begins, with the first trade. */
const DATA_FROM = `Data from ${clock(0, 5)}`;

const LEVEL_100000 = '100000 ≥480K 0/0 480K −240K 3 1/1';

const TAPE = 'Binance BTCUSDT';
const WINDOWS = ['Filters', 'Levels', TAPE, 'Status', 'Level detail', 'Marks'];

const windowOf = (page: Page, name: string) =>
  page.locator('section').filter({ has: page.locator('header').getByText(name, { exact: true }) });
const title = (page: Page, name: string) =>
  windowOf(page, name).locator('header').getByText(name, { exact: true });
/** All rows of the tables in a window but their heads. */
const expectRows = (page: Page, name: string, rows: RegExp[]) =>
  expect(
    windowOf(page, name)
      .getByRole('row')
      .filter({ hasNot: page.getByRole('columnheader') }),
  ).toHaveText(rows, { useInnerText: true });
const expectTape = (page: Page, rows: RegExp[]) => expectRows(page, TAPE, rows);
const levelRow = (page: Page, values: string) =>
  windowOf(page, 'Levels').getByRole('row', { name: values, exact: true });

/** Left, top, width and height of the windows in whole pixels, null for one that is not on the screen. */
const placesOf = (page: Page, names: string[]) =>
  Promise.all(
    names.map(async (name) => {
      const [box] = await windowOf(page, name).evaluateAll((found) =>
        found.map((element) => element.getBoundingClientRect().toJSON()),
      );
      return box ? [box.left, box.top, box.width, box.height].map(Math.round) : null;
    }),
  );

test.use({ history: { parts: [[...MORNING, ...LATER]] } });

test('shows the recorded ticker with its tape and levels', async ({ page }) => {
  for (const name of WINDOWS) await expect(title(page, name)).toBeVisible();
  const status = windowOf(page, 'Status');
  await expect(status).toContainText('100000.0');
  await expect(status.getByText('BTCUSDT, Binance', { exact: true })).toBeVisible();
  await expect(status).toContainText('Live');

  await expectTape(page, [SELL_300K, BUY_200K]);

  // Levels of 50 dollars. Price, volume of all exchanges and how many confirm it: of the 24 h shown only the last two
  // are recorded, so the volume is at least that, and an incomplete exchange confirms nothing. Then of Binance: volume, buys minus sells, visits, held/broken. A reaction is 20 bps, about
  // 200 dollars: back from where the price came (held) or further (broken), whichever is first within 60 min.
  // Entered from below at minute 34; a minute later 250 lower: held.
  await expect(levelRow(page, '100250 ≥10K 0/0 10K +10K 1 1/0')).toBeVisible();
  // Entered from below at minute 2; until minute 62 never 200 away: no reaction.
  await expect(levelRow(page, '100100 ≥100K 0/0 100K +100K 1 –')).toBeVisible();
  // Buys of 10 000 + 10 000 + 100 010, sells of 300 000 + 50 000 + 10 000. For the visits see the next test.
  await expect(levelRow(page, LEVEL_100000)).toBeVisible();
  // Entered from above at minute 3; at minute 34 350 higher: held.
  await expect(levelRow(page, '99900 ≥10K 0/0 10K −10K 1 1/0')).toBeVisible();
  await expect(windowOf(page, 'Levels').getByRole('row')).toHaveCount(5); // with the heads
  // The time before the first trade was not recorded. That is no gap and no warning.
  await expect(status).toContainText(new RegExp(`${DATA_FROM}$`));
  await expect(status.getByText(/^Data from/)).not.toHaveClass(/warn/);
  await expect(windowOf(page, TAPE).getByRole('img', { name: 'Warning' })).toHaveCount(0);
  const levels = windowOf(page, 'Levels');
  await expect(levels).toContainText(new RegExp(`${DATA_FROM}: volume is partial`));
  await expect(levels).not.toContainText('No trades in this period');
});

test('lists the visits and series of a level that is clicked, and marks it in the tape', async ({
  page,
}) => {
  // The first cell is the summary, the second Binance.
  await levelRow(page, LEVEL_100000).getByRole('gridcell').nth(1).click();
  await expect(windowOf(page, 'Level detail')).toContainText('Binance 100000–100050');
  // The price was at the level from the start, so the first visit is the return at minute 3.
  await expectRows(page, 'Level detail', [
    timedRow(35 * MINUTE, 'above open'), // no trade since
    timedRow(33 * MINUTE, 'below broken'), // from 99 900; the 250 dollars up at minute 34 go further
    timedRow(3 * MINUTE, 'above held'), // from 100 100; the same 250 dollars go back
    timedRow(3 * MINUTE, '300K'), // the only series of the tape that ended here
  ]);
  await expect(windowOf(page, TAPE)).toContainText('Marked: 100000–100050, chosen level');
});

test('adds a live trade to the tape', async ({ page, terminal }) => {
  await expectTape(page, [SELL_300K, BUY_200K]);
  await expect(levelRow(page, LEVEL_100000)).toBeVisible(); // so that the trade needs a later answer
  const now = Date.now();
  // 4 × 100 200 = 400 800 dollars, from 100 000: 20 bps. The next trade shows that the series has ended.
  terminal.trade([
    { ts: now - 200, side: 1, qty: 4, price: 100_200 },
    { ts: now - 100, side: 1, qty: 0.01, price: 100_200 },
  ]);
  await expectTape(page, [/\sBuy\s401K\s100200\.0\s\+20\.00\s·\s·$/, SELL_300K, BUY_200K]);
  await expect(windowOf(page, 'Status')).toContainText('100200.0');
  // 400 800 + 1002 dollars. The page asks for the levels of 24 h 10 s after each answer, so two rounds and some time
  // to answer.
  await expect(levelRow(page, '100200 ≥402K 0/0 402K +402K 1 –')).toBeVisible({ timeout: 25_000 });
});

test('keeps the smallest size of the tape after a reload', async ({ page }) => {
  await expectTape(page, [SELL_300K, BUY_200K]);
  const minSize = page.getByLabel('Min $K');
  await minSize.fill('250');
  await minSize.press('Enter');
  await expectTape(page, [SELL_300K]);

  await page.reload();
  await expect(minSize).toHaveValue('250');
  await expectTape(page, [SELL_300K]);
});

/** Buttons that start or stop a recording. */
const recordingButtons = (page: Page) => page.getByRole('button', { name: /^(Record|Stop rec)/ });

test('offers only the recorded coins, with their turnover', async ({ page }) => {
  await expectTape(page, [SELL_300K, BUY_200K]);
  // The other exchanges list OTHER, which is not recorded, so it is not offered.
  await page.getByRole('combobox', { name: 'Coin' }).click();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveText([
    'BTC 200M / 24h · 1 exch.',
  ]);
});

test('does not offer a coin that is chosen but not recorded', async ({ page }) => {
  await page.route(/\/api\/coins\?/, async (route) => {
    const response = await route.fetch();
    const view = (await response.json()) as { coins: object[] };
    const coins = [{ base: 'SOL', volumeUsd: 300_000_000 }, ...view.coins];
    await route.fulfill({ json: { ...view, coins } });
  });
  await Promise.all([page.waitForResponse(/\/api\/coins\?/), page.reload()]);
  await page.getByRole('combobox', { name: 'Coin' }).click();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveText([
    'BTC 200M / 24h · 1 exch.',
  ]);
});

/** A message of the live stream, as the service sends it. */
const message = (status: object[]) => `data: ${JSON.stringify({ status, series: [] })}\n\n`;

test('asks for the tickers once when the live status names others than the list', async ({
  page,
  terminal,
}) => {
  const response = await page.request.get(`${terminal.url}/api/status`);
  const [btc] = (await response.json()) as { market: number }[];
  const other = { ...btc, market: 99 };
  const priced = (price: number) => message([{ ...btc, price }, other]);
  // First what the list has. Then the service has started 99, which the list never gets: the difference stays.
  const messages = [message([btc!]), message([btc!]), ...[1, 2, 3, 4].map(priced)];
  // The page that is open already would hear these messages too, and ask once itself.
  await page.goto('about:blank');
  await page.route(/\/api\/stream/, (route) =>
    route.fulfill({
      contentType: 'text/event-stream',
      body: `retry: 600000\n\n${messages.join('')}`,
    }),
  );
  let asked = 0;
  page.on('request', (request) => {
    if (request.url().includes('/api/markets?')) asked += 1;
  });
  await page.goto(terminal.url);
  await expect(windowOf(page, 'Status').getByText('4.0', { exact: true })).toBeVisible();
  // Whatever the page has asked for before this answer has been counted.
  await page.evaluate(() => fetch('/api/layout'));
  expect(asked).toBe(1);
});

test('says that a coin is not recorded, and offers no way to record it', async ({ page }) => {
  await expectTape(page, [SELL_300K, BUY_200K]);
  await expect(recordingButtons(page)).toHaveCount(0);
  // As after the coin on the screen has left the recording. OTHER is listed by the other exchanges.
  await page.evaluate(() => localStorage.setItem('tapelog.filters', '{"view":{"base":"OTHER"}}'));
  await page.reload();
  await expect(windowOf(page, 'Levels')).toContainText('This coin is not recorded');
  await expect(windowOf(page, 'Marks')).toContainText('This coin is not recorded');
  await expect(windowOf(page, 'Status')).toContainText('This coin is not recorded');
  await expect(windowOf(page, 'Levels').getByText('Not recorded', { exact: true })).toHaveCount(4);
  await expect(page.getByRole('region', { name: 'OKX', exact: true })).toContainText(
    'Not recorded',
  );
  await expect(recordingButtons(page)).toHaveCount(0);
});

test('says in every window that the coin or all columns are hidden', async ({ page }) => {
  await expectTape(page, [SELL_300K, BUY_200K]);
  const expectText = async (text: string) => {
    for (const name of ['Levels', 'Status', 'Marks'])
      await expect(windowOf(page, name)).toContainText(text);
  };
  await windowOf(page, 'Filters').getByLabel('Binance').click();
  await expectText('BTC is not recorded on the exchanges shown');
  for (const name of ['OKX', 'Bybit', 'Hyperliquid'])
    await windowOf(page, 'Filters').getByLabel(name).click();
  await expectText('Every exchange is hidden. Tick one in the filters.');
});

/**
 * Opens the page with BTC and ETH in the coin list, BTC first, then `more` coins without a turnover, and a coin on the
 * screen that is none of them. BTC alone is known to the service. The clock of the page is moved on to its next question
 * for the lists, never waited for.
 */
async function openTwoCoins(page: Page, more: string[] = []) {
  const usd: Record<string, number> = { BTC: 200_000_000, ETH: 100_000_000 };
  await page.route(/\/api\/coins\?/, (route) =>
    route.fulfill({
      json: {
        coins: Object.entries(usd).map(([base, volumeUsd]) => ({ base, volumeUsd })),
        checkedTs: START,
        errors: [],
      },
    }),
  );
  await page.route(/\/api\/markets\?/, async (route) => {
    const response = await route.fetch();
    const [btc] = (await response.json()) as { id: number }[];
    const eth = { ...btc, id: 99, symbol: 'ETHUSDT', base: 'ETH' };
    const others = more.map((base, i) => ({ ...btc, id: 100 + i, symbol: `${base}USDT`, base }));
    await route.fulfill({ json: [btc, ...('ETH' in usd ? [eth] : []), ...others] });
  });
  await page.evaluate(() => localStorage.setItem('tapelog.filters', '{"view":{"base":"OTHER"}}'));
  await page.clock.install();
  await page.reload();
  const coin = page.getByRole('combobox', { name: 'Coin' });
  await expect(coin).toHaveValue('OTHER');
  // The server put its own list of markets into the page: both coins come with the next one.
  await page.clock.fastForward(MINUTE);
  await coin.click();
  const options = page.getByRole('listbox').getByRole('option');
  await expect(options).toHaveText([
    /^BTC 200M/,
    /^ETH 100M/,
    ...more.map((base) => `${base} 1 exch.`),
  ]);
  const highlighted = page.getByRole('listbox').getByRole('option', { selected: true });
  await expect(highlighted).toHaveText(/^BTC/);
  return { usd, coin, options, highlighted };
}

test('chooses the highlighted coin after new data has turned the list round', async ({ page }) => {
  const { usd, coin, options, highlighted } = await openTwoCoins(page);
  usd.ETH = 300_000_000;
  await page.clock.fastForward(MINUTE);
  await expect(options).toHaveText([/^ETH 300M/, /^BTC 200M/]);
  await expect(highlighted).toHaveText(/^BTC/);
  await coin.press('Enter');
  await expect(coin).toHaveValue('BTC');
});

test('leaves the scrolled coin list where it is when new data comes, until an arrow key', async ({
  page,
}) => {
  const more = Array.from({ length: 48 }, (_, i) => `C${i}`);
  const { usd, coin, options, highlighted } = await openTwoCoins(page, more);
  const list = page.getByRole('listbox');
  await list.hover();
  await page.mouse.wheel(0, 300);
  const scrolled = () => list.evaluate((element) => element.scrollTop);
  await expect.poll(scrolled).toBe(300);

  usd.ETH = 300_000_000;
  await page.clock.fastForward(MINUTE);
  await expect(options.first()).toHaveText(/^ETH 300M/);
  await expect(highlighted).toHaveText(/^BTC/);
  // A scroll would have come right after the new order.
  expect(await scrolled()).toBe(300);
  await expect(highlighted).not.toBeInViewport();
  // A coin in view goes to the top of the list. A browser by itself scrolls after it, not after one that was out of view.
  await expect(options.filter({ hasText: /^C20 / })).toBeInViewport();
  usd.C20 = 400_000_000;
  await page.clock.fastForward(MINUTE);
  await expect(options.first()).toHaveText(/^C20 400M/);
  expect(await scrolled()).toBe(300);

  await coin.press('ArrowDown');
  await expect(highlighted).toHaveText(/^C0 /);
  await expect(highlighted).toBeInViewport({ ratio: 1 });
});

test('highlights the first coin when the highlighted one leaves the list', async ({ page }) => {
  const { usd, coin, options, highlighted } = await openTwoCoins(page);
  await coin.press('ArrowDown');
  await expect(highlighted).toHaveText(/^ETH/);
  delete usd.ETH;
  await page.clock.fastForward(MINUTE);
  await expect(options).toHaveText([/^BTC/]);
  await expect(highlighted).toHaveText(/^BTC/);
  await coin.press('Enter');
  await expect(coin).toHaveValue('BTC');
});

test('opens the first recorded coin in place of a saved spot view, and offers no market type', async ({
  page,
}) => {
  await expectTape(page, [SELL_300K, BUY_200K]);
  await page.evaluate(() =>
    localStorage.setItem('tapelog.filters', '{"view":{"type":"spot","base":"SOL"}}'),
  );
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Coin' })).toHaveValue('BTC');
  await expect(levelRow(page, LEVEL_100000)).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Spot|USD-M|COIN-M)$/ })).toHaveCount(0);
});

test('keeps every filter in reach while the check of the coins fails', async ({ page }) => {
  const errors = ['OKX', 'Bybit'].map(
    (name) =>
      `${name}: the list of tickers could not be read, the exchange answered with an error 503`,
  );
  // The address of a request without parameters ends in "?".
  await page.route(/\/api\/coins\?/, (route) =>
    route.fulfill({ json: { coins: [], checkedTs: null, errors } }),
  );
  await page.reload();
  const filters = windowOf(page, 'Filters');
  const warning = filters.getByRole('img', { name: 'Warning' });
  await warning.hover();
  for (const error of errors) await expect(page.getByRole('tooltip')).toContainText(error);
  for (const filter of [
    filters.getByRole('button', { name: '24h', exact: true }),
    filters.getByLabel('Level'),
    filters.getByLabel('Range'),
    filters.getByLabel('Reaction'),
    filters.getByLabel('Labels'),
  ]) {
    await expect(filter).toBeInViewport({ ratio: 1 });
  }
  await filters.getByLabel('Labels').check();
});

test('tells in the coin list what failed in the check, where it cannot be chosen', async ({
  page,
}) => {
  const error = `OKX: fetch failed: ${'getaddrinfo ENOTFOUND www.okx.com '.repeat(10).trim()}`;
  const text = `No complete check of the coins since the start of the service: ${error}`;
  await page.route(/\/api\/coins\?/, (route) =>
    route.fulfill({ json: { coins: [], checkedTs: null, errors: [error] } }),
  );
  await page.reload();
  const filters = windowOf(page, 'Filters');
  const coin = filters.getByRole('combobox', { name: 'Coin' });
  await expect(coin).toHaveValue('BTC');
  const placesOfFilters = () =>
    filters
      .locator('header, button, input, select')
      .evaluateAll((controls) =>
        controls.map((control) => JSON.stringify(control.getBoundingClientRect())),
      );
  const sign = filters.getByRole('img', { name: 'Warning' });
  await expect(sign).toBeVisible();
  await expect(filters.getByLabel('Reaction').locator('option')).toHaveCount(4);
  const places = await placesOfFilters();
  await expect(coin).toHaveAccessibleDescription('');

  await sign.click();
  const list = page.getByRole('listbox');
  // The tooltip keeps the same text while it is closed.
  const note = page.getByText(text, { exact: true }).and(page.locator(':not([role=tooltip])'));
  await expect(note).toBeInViewport({ ratio: 1 });
  const coins = (await list.boundingBox())!;
  expect((await note.boundingBox())!.y).toBeGreaterThanOrEqual(coins.y + coins.height);
  await expect(coin).toHaveAccessibleDescription(text);
  await expect(list).not.toContainText('No complete check');
  expect(await placesOfFilters()).toEqual(places);
  // Long texts wrap: they scroll nothing sideways.
  expect(await note.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  expect((await note.boundingBox())!.width).toBeLessThan(400);

  // Neither a click on the text nor one on the sign closes the list, and the keys never reach the text.
  await note.click();
  await sign.click();
  const highlighted = list.getByRole('option', { selected: true });
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowDown']) {
    await coin.press(key);
    await expect(highlighted).toHaveText(/^BTC/);
  }
  await coin.press('Enter');
  await expect(list).toBeHidden();
  await expect(coin).toHaveValue('BTC');
});

test('marks a converted ticker in the title of its tape and in the status', async ({ page }) => {
  await page.route(/\/api\/markets\?/, async (route) => {
    const response = await route.fetch();
    const markets = (await response.json()) as object[];
    await route.fulfill({ json: markets.map((market) => ({ ...market, scale: 1000 })) });
  });
  await page.clock.install();
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Coin' })).toHaveValue('BTC');
  await expect(page.getByText('×1000', { exact: true })).toHaveCount(0);
  await page.clock.fastForward(MINUTE); // to the next question for the markets
  // The unit is no part of the name of the window.
  const tape = page.getByRole('region', { name: TAPE, exact: true });
  for (const place of [tape.locator('header'), windowOf(page, 'Status')]) {
    await expect(place.getByText('×1000', { exact: true })).toHaveAccessibleDescription(
      'Prices are converted to the unit of Binance: ×1000',
    );
  }
});

test('keeps the filters in their places when the check of the coins fails', async ({ page }) => {
  let errors: string[] = [];
  await page.route(/\/api\/coins\?/, (route) =>
    route.fulfill({ json: { coins: [], checkedTs: null, errors } }),
  );
  const filters = windowOf(page, 'Filters');
  // Around the widths at which the last filters begin to fit the first line, 1124 and 1196 px, and a wide screen.
  const widths = [...Array.from({ length: 31 }, (_, i) => 1100 + 4 * i), 1600];
  const placesByWidth = async () => {
    const places: Record<number, string[]> = {};
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      // The windows are placed by a script, a moment after the page has its new size.
      await expect
        .poll(async () => Math.round((await filters.boundingBox())!.width))
        .toBe(width - 12);
      places[width] = await filters.locator('button, input, select').evaluateAll((controls) =>
        controls.map((control) => {
          const { x, y } = control.getBoundingClientRect();
          return `${control.textContent || control.getAttribute('aria-label') || control.tagName} ${x} ${y}`;
        }),
      );
    }
    return places;
  };
  /** The last filters to appear: the step comes with the markets, all four reaction sizes with the live price. */
  const filled = async () => {
    await expect(filters.getByLabel('Level')).toBeVisible();
    await expect(filters.getByLabel('Reaction').locator('option')).toHaveCount(4);
  };

  await Promise.all([page.waitForResponse(/\/api\/coins\?/), page.reload()]);
  await filled();
  const without = await placesByWidth();

  for (const error of ['OKX: timeout', `OKX: ${'getaddrinfo ENOTFOUND www.okx.com '.repeat(20)}`]) {
    errors = [error];
    await page.reload();
    await expect(filters.getByRole('img', { name: 'Warning' })).toBeVisible();
    await filled();
    expect(await placesByWidth()).toEqual(without);
  }
});

test('keeps a long price apart from the name of its ticker', async ({ page, terminal }) => {
  await expectTape(page, [SELL_300K, BUY_200K]);
  terminal.trade([{ ts: Date.now(), side: 1, qty: 0.001, price: 123_456_789 }]);
  const levels = windowOf(page, 'Levels');
  const price = levels.getByText('123456789.0', { exact: true });
  await expect(price).toBeVisible();
  const name = levels.getByText('BTCUSDT, Binance', { exact: true });
  // The end of the digits, also when they spill out of their box.
  const end = await price.evaluate(
    (element) => element.getBoundingClientRect().left + element.scrollWidth,
  );
  expect((await name.boundingBox())!.x - end).toBeGreaterThanOrEqual(8);
});

test('names every window after its title for a screen reader', async ({ page }) => {
  for (const name of WINDOWS) {
    await expect(page.getByRole('region', { name, exact: true })).toBeVisible();
  }
});

test('names every close button after the window it closes', async ({ page }) => {
  for (const name of WINDOWS) {
    await expect(page.getByRole('button', { name: `Close ${name}`, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toHaveCount(0);
});

test('names every splitter after the windows it resizes', async ({ page }) => {
  await expect(title(page, TAPE)).toBeVisible();
  // Every column has a tape, also an exchange that does not record the coin.
  const tapes = 'Tape: Binance, Tape: OKX, Tape: Bybit, Tape: Hyperliquid';
  const side = 'Status, Level detail, Marks';
  const splitters = [
    [`Resize Filters and Levels, ${tapes}, ${side}`, 'horizontal'],
    [`Resize Levels, ${tapes} and ${side}`, 'vertical'],
    [`Resize Levels and ${tapes}`, 'horizontal'],
    ['Resize Tape: Binance and Tape: OKX', 'vertical'],
    ['Resize Tape: OKX and Tape: Bybit', 'vertical'],
    ['Resize Tape: Bybit and Tape: Hyperliquid', 'vertical'],
    ['Resize Status and Level detail', 'horizontal'],
    ['Resize Level detail and Marks', 'horizontal'],
  ] as const;
  for (const [name, orientation] of splitters) {
    await expect(page.getByRole('separator', { name, exact: true })).toHaveAttribute(
      'aria-orientation',
      orientation,
    );
  }
  await expect(page.getByRole('separator')).toHaveCount(splitters.length);
});

test('says which rows of the tape are marked, not only by their colour', async ({ page }) => {
  const marked = (mark: string) => windowOf(page, TAPE).getByRole('row', { name: mark });
  await expectTape(page, [SELL_300K, BUY_200K]);
  await expect(marked('level pointed at')).toHaveCount(0);
  await expect(marked('chosen level')).toHaveCount(0);

  await levelRow(page, LEVEL_100000).hover();
  await expect(marked('level pointed at')).toContainText(['300K']);
  await levelRow(page, LEVEL_100000).getByRole('gridcell').nth(1).click();
  await expect(marked('chosen level')).toContainText(['300K']);
  await expect(marked('level pointed at')).toHaveCount(0);
  // Another level under the pointer: the tape marks that one instead of the chosen one.
  await levelRow(page, '100100 ≥100K 0/0 100K +100K 1 –').hover();
  await expect(marked('level pointed at')).toContainText(['200K']);
  await expect(marked('chosen level')).toHaveCount(0);
});

test('keeps windows moved, resized and closed after a reload', async ({ page }) => {
  // The windows stand still until the page knows their latest places, and so does this menu.
  const menu = page.getByRole('button', { name: 'Windows' });
  await expect(menu).toBeEnabled();
  const placeOf = async (name: string) => (await windowOf(page, name).boundingBox())!;

  // Marks go from the right side to the left half of the levels.
  const levels = await placeOf('Levels');
  await title(page, 'Marks').dragTo(windowOf(page, 'Levels'), {
    targetPosition: { x: 20, y: levels.height / 2 },
  });
  await expect.poll(async () => (await placeOf('Marks')).x).toBe(levels.x);
  // They split the place of the levels in two; a swap would give each the whole place of the other.
  for (const name of ['Marks', 'Levels']) {
    const { width, height } = await placeOf(name);
    expect(Math.abs(width - levels.width / 2), `width of ${name}`).toBeLessThan(5);
    expect(height, `height of ${name}`).toBeCloseTo(levels.height, 0);
  }

  // The line between the levels and the status goes 200 px to the left.
  const status = await placeOf('Status');
  const line = { x: status.x - 3, y: status.y + status.height / 2 };
  await page.mouse.move(line.x, line.y);
  await page.mouse.down();
  await page.mouse.move(line.x - 200, line.y);
  await page.mouse.up();
  await expect.poll(async () => (await placeOf('Status')).width).toBeCloseTo(status.width + 200, 0);

  await page.getByRole('button', { name: 'Close Level detail', exact: true }).click();
  await expect(title(page, 'Level detail')).toBeHidden();

  const places = await placesOf(page, WINDOWS);
  await page.reload();
  await expect(menu).toBeEnabled();
  await expect.poll(() => placesOf(page, WINDOWS)).toEqual(places);
});

test.describe('after trades were lost', () => {
  test.use({ history: { parts: [MORNING, LATER] } });

  test('keeps the exchange and the field for the smallest size whole in a narrow title', async ({
    page,
  }) => {
    // Long names, the widest exchange among them, and what is shown beside them.
    const tickers = [
      { exchange: 'OKX', symbol: 'PEPE-USDT-SWAP', scale: 1 },
      { exchange: 'OKX', symbol: 'PEPE-USDT-SWAP', scale: 1000 },
      { exchange: 'Bybit', symbol: 'SHIB1000USDT', scale: 1000 },
      { exchange: 'Hyperliquid', symbol: 'FARTCOIN', scale: 1 },
    ];
    // The system's own, and a wide one: that of many Linux systems, or one nearly as wide on Windows and macOS.
    const fonts = ['', '"DejaVu Sans", Verdana'];
    let shown = tickers[0]!;
    await page.route(/\/api\/markets\?/, async (route) => {
      const response = await route.fetch();
      const markets = (await response.json()) as object[];
      await route.fulfill({ json: markets.map((market) => ({ ...market, ...shown })) });
    });
    await page.clock.install();
    await page.reload();
    for (shown of tickers) {
      const { exchange, symbol, scale } = shown;
      await page.clock.fastForward(MINUTE); // to the next question for the markets
      // The name of the window stays whole for a screen reader.
      const head = page
        .getByRole('region', { name: `${exchange} ${symbol}`, exact: true })
        .locator('header');
      const unit = head.getByText('×1000', { exact: true });
      await expect(unit).toHaveCount(scale === 1 ? 0 : 1);
      for (const font of fonts) {
        await page.locator('body').evaluate((body, family) => {
          body.style.fontFamily = family;
        }, font);
        for (const width of [1366, 1536]) {
          await page.setViewportSize({ width, height: 768 });
          for (const whole of [
            head.getByRole('img', { name: 'Warning' }),
            head.getByText(exchange, { exact: true }),
            ...(scale === 1 ? [] : [unit]),
            head.locator('label'),
            head.getByLabel('Min $K'),
          ]) {
            await expect(whole).toBeInViewport({ ratio: 1 });
            // Nor is its text cut inside a box that has got smaller.
            expect(await whole.evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);
          }
          // An input does not tell that its placeholder is cut, so it is made as wide as that for a moment.
          const spare = await head.getByLabel('Min $K').evaluate((input) => {
            const given = input.getBoundingClientRect().width;
            input.style.cssText = 'width: auto; flex: none; field-sizing: content';
            const needed = input.getBoundingClientRect().width;
            input.style.cssText = '';
            return given - needed;
          });
          expect(spare).toBeGreaterThanOrEqual(0);
        }
      }
      await head.getByText(exchange, { exact: true }).hover();
      await expect(page.getByRole('tooltip')).toHaveText(`${exchange} ${symbol}`);
    }
  });

  test('shows the gap as a gap', async ({ page }) => {
    const gap = new RegExp(
      `Missing in this period: ${clock(3 * MINUTE, 5)} – ${clock(33 * MINUTE, 5)}`,
    );
    await expect(windowOf(page, 'Status')).toContainText(gap);
    await windowOf(page, TAPE).getByRole('img', { name: 'Warning' }).hover();
    await expect(page.getByRole('tooltip')).toContainText(gap);

    // The volume is at least what was recorded, and an exchange with a gap confirms nothing. The price after the gap
    // neither enters the level at minute 33, as where it came from is unknown, nor decides the visit of minute 3.
    const levels = windowOf(page, 'Levels');
    await expect(levels).toContainText('incomplete: Binance');
    await expect(levels).toContainText(new RegExp(`${DATA_FROM}, with gaps: volume is partial`));
    await expect(levelRow(page, '100000 ≥480K 0/0 480K −240K 2 –')).toBeVisible();

    // The exchange no longer has the trades, so nothing waits for them: the series after the gap are ranked at once,
    // against those before it too, and the 10 000 dollars at minute 34 are too small for the tape.
    await expectTape(page, [SELL_300K, BUY_200K]);
  });
});

test.describe('in a period that is recorded whole', () => {
  // Two hours of recording, the last trades inside its second hour.
  const RECENT = [trade(100 * MINUTE, 1, 0.1, 100_250), trade(101 * MINUTE, -1, 1, 100_000)];
  test.use({ history: { parts: [[...MORNING, ...LATER, ...RECENT]] } });

  test('gives whole volumes and lets the exchange confirm', async ({ page }) => {
    await page.getByRole('button', { name: '1h', exact: true }).click();
    // The larger of two volumes confirms, and nothing is "at least". Entered from above, with no trade since.
    await expect(levelRow(page, '100000 100K 1/1 100K −100K 1 –')).toBeVisible();
    await expect(windowOf(page, 'Levels')).not.toContainText(/incomplete|partial/);
    await expect(windowOf(page, 'Status')).not.toContainText('Data from');
  });
});
