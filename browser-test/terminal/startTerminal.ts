import { fork } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, openSync } from 'node:fs';
import type { History, NewTrade } from './fakeExchanges.ts';

export type { History };

/**
 * Runs a terminal of its own, with its data and log in the folder `dir`, that has recorded `history`. This folder is all that
 * knows how the terminal works inside: the tests know an address to open and how to make a trade happen.
 */
export async function startTerminal(dir: string, history: History) {
  const log = openSync(`${dir}/terminal.log`, 'w');
  const child = fork(`${import.meta.dirname}/main.ts`, {
    cwd: dir,
    stdio: ['ignore', log, log, 'ipc'],
    env: { ...process.env, TAPELOG_DB: 'tapelog.db' },
  });
  closeSync(log); // the child has its own
  const ended = once(child, 'exit');
  child.send(history);
  const url = await Promise.race([
    once(child, 'message').then(([address]) => address as string),
    ended.then(([code]) => {
      throw new Error(`The terminal did not start (${code}), see ${dir}/terminal.log`);
    }),
  ]);
  return {
    url,
    /** Trades that happen on the exchange now. */
    trade: (trades: NewTrade[]) => child.send(trades),
    async stop() {
      if (child.connected) child.disconnect();
      await ended;
    },
  };
}
