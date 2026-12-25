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
/** Half an hour later, a sell of 50 000 dollars: larger than only 2 of the 4 series before it. */
const LATER = [trade(33 * MINUTE, -1, 0.5, 100_000)];

/** The time zone of the page in playwright.config.ts, which has no summer time. */
const ZONE = 5 * 60 * MINUTE;
/** Local time as the page shows it, with the date when that was yesterday. */
const clock = (ms: number, length: number) =>
  `(?:\\d\\d\\.\\d\\d )?${new Date(START + ms + ZONE).toISOString().slice(11, 11 + length)}`;
const tapeRow = (ms: number, values: string) =>
  new RegExp(`^${clock(ms, 8)}\\s${values.split(' ').map(RegExp.escape).join('\\s')}$`);

const BUY_200K = tapeRow(2 * MINUTE, 'Buy 200K 100100.0 +10.00 · ·');
/** After 5 min nothing was traded for a while, so the price then is unknown: a dot. */
const SELL_300K = tapeRow(3 * MINUTE, 'Sell 300K 100000.0 +9.99 +20.0 ·');

const TAPE = 'Binance BTCUSDT';
const WINDOWS = ['Filters', 'Levels', TAPE, 'Status', 'Level detail', 'Marks'];

const windowOf = (page: Page, name: string) =>
  page.locator('section').filter({ has: page.locator('header').getByText(name, { exact: true }) });
const title = (page: Page, name: string) =>
  windowOf(page, name).locator('header').getByText(name, { exact: true });
const tapeRows = (page: Page) =>
  windowOf(page, TAPE)
    .getByRole('row')
    .filter({ hasNot: page.getByRole('columnheader') });
const expectTape = (page: Page, rows: RegExp[]) =>
  expect(tapeRows(page)).toHaveText(rows, { useInnerText: true });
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
  await expect(status).toContainText('BTCUSDT, Binance USD-M');
  await expect(status).toContainText('Live');

  await expectTape(page, [SELL_300K, BUY_200K]);

  // Levels of 50 dollars. Price, volume of all exchanges and how many confirm it: only the largest of three volumes is
  // at the 80th percentile. Then of Binance: volume, buys minus sells, visits, held/broken.
  await expect(levelRow(page, '100100 100K 0/1 100K +100K 1 –')).toBeVisible();
  // Buys of 10 000 + 10 000 + 100 010, sells of 300 000 + 50 000. The price came back at minutes 3 and 33.
  await expect(levelRow(page, '100000 470K 1/1 470K −230K 2 –')).toBeVisible();
  await expect(levelRow(page, '99900 10K 0/1 10K −10K 1 –')).toBeVisible();
  await expect(windowOf(page, 'Levels').getByRole('row')).toHaveCount(4); // with the heads
  await expect(status).not.toContainText('Missing');
});

test('adds a live trade to the tape', async ({ page, terminal }) => {
  await expectTape(page, [SELL_300K, BUY_200K]);
  const now = Date.now();
  // 4 × 100 200 = 400 800 dollars, from 100 000: 20 bps. The next trade shows that the series has ended.
  terminal.trade([
    { ts: now - 200, side: 1, qty: 4, price: 100_200 },
    { ts: now - 100, side: 1, qty: 0.01, price: 100_200 },
  ]);
  await expectTape(page, [/\sBuy\s401K\s100200\.0\s\+20\.00\s·\s·$/, SELL_300K, BUY_200K]);
  await expect(windowOf(page, 'Status')).toContainText('100200.0');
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

  await windowOf(page, 'Level detail').getByRole('button', { name: 'Close' }).click();
  await expect(title(page, 'Level detail')).toBeHidden();

  const places = await placesOf(page, WINDOWS);
  await page.reload();
  await expect(menu).toBeEnabled();
  await expect.poll(() => placesOf(page, WINDOWS)).toEqual(places);
});

test.describe('after trades were lost', () => {
  test.use({ history: { parts: [MORNING, LATER] } });

  test('shows the gap as a gap', async ({ page }) => {
    const gap = `${clock(3 * MINUTE, 5)} – ${clock(33 * MINUTE, 5)}`;
    await expect(windowOf(page, 'Status')).toContainText(
      new RegExp(`Missing in this period: ${gap}`),
    );
    await expect(windowOf(page, TAPE).getByRole('img', { name: 'Warning' })).toBeVisible();

    // The volume is at least what was recorded, and an exchange with a gap confirms nothing.
    const levels = windowOf(page, 'Levels');
    await expect(levels).toContainText('incomplete: Binance');
    await expect(levels).toContainText('Gaps in this period: volume is partial');
    await expect(levelRow(page, '100000 ≥470K 0/0 470K −230K 1 –')).toBeVisible();
    // The price 5 min after this sell is in the gap: unknown, not a move of zero.
    await expect(tapeRows(page).filter({ hasText: '300K' })).toHaveText(SELL_300K, {
      useInnerText: true,
    });
  });
});
