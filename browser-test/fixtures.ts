import { mkdirSync } from 'node:fs';
import { test as base, expect } from '@playwright/test';
import { startTerminal, type History } from './terminal/startTerminal.ts';

interface Fixtures {
  /** What the terminal has recorded before the page opens. */
  history: History;
  terminal: Awaited<ReturnType<typeof startTerminal>>;
}

/** Each test has a terminal of its own. Its page is open, and fails the test on any error in the browser. */
export const test = base.extend<Fixtures>({
  history: [{ parts: [] }, { option: true }],
  terminal: async ({ history }, use, { outputDir }) => {
    mkdirSync(outputDir, { recursive: true });
    const terminal = await startTerminal(outputDir, history);
    await use(terminal);
    await terminal.stop();
  },
  page: async ({ page, terminal }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto(terminal.url);
    await use(page);
    expect(errors, 'errors in the browser').toEqual([]);
  },
});
