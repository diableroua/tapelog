import { once } from 'node:events';
import { registerHooks } from 'node:module';
import { createServer, type AddressInfo } from 'node:net';
import { setImmediate } from 'node:timers/promises';
import type { CoinsView, Status } from '../../packages/contracts/src/index.ts';
import { send, type History, type NewTrade } from './fakeExchanges.ts';

// The terminal as src/start.ts of the service runs it, without the build and with other exchanges: started by
// startTerminal.ts, which gives the history and then the live trades. It stops when the channel to that closes.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === '@tapelog/exchanges'
      ? next('./fakeExchanges.ts', { ...context, parentURL: import.meta.url })
      : next(specifier, context),
});
const { startService } = await import('../../apps/service/src/startService.ts');
const { startInterface } = await import('../../apps/service/src/startInterface.ts');

/** Only a limit for a service that never checks the coins: long enough for a busy computer. */
const CHECK_MS = 20_000;

async function anyFreePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return port;
}

process.once('message', async ({ parts }: History) => {
  const port = await anyFreePort();
  const address = `http://127.0.0.1:${port}`;
  const { url, stop } = await startService({ port: 0, origins: [address] });
  process.on('disconnect', () => stop());

  parts.forEach((part, i) => send(part, i === 0));
  /**
   * Whether all of it is stored and ranked: until the first part is saved there is no start of the data, and until the
   * last one is saved a gap is not known yet. There is one gap between two parts.
   */
  const isRecorded = async () => {
    const statuses = (await (await fetch(`${url}/api/status`)).json()) as Status[];
    return statuses.some(
      ({ lastTs, loadingTs, dataFromTs, gaps }) =>
        lastTs !== null &&
        loadingTs === null &&
        dataFromTs !== null &&
        gaps.length === parts.length - 1 &&
        gaps.every(({ toTs }) => toTs <= lastTs),
    );
  };
  while (!(await isRecorded())) await setImmediate();
  /** Whether the service has checked by itself which coins to record: a new database has none. */
  const isChosen = async () => {
    const { coins } = (await (await fetch(`${url}/api/coins`)).json()) as CoinsView;
    return coins.some(({ base, volumeUsd }) => base === 'BTC' && volumeUsd === 200_000_000);
  };
  // The first check is due at once, and the lists of these exchanges wait for nothing.
  const deadline = Date.now() + CHECK_MS;
  while (!(await isChosen())) {
    if (Date.now() > deadline) throw new Error('The service did not check the coins by itself');
    await setImmediate();
  }

  process.on('message', (trades: NewTrade[]) => send(trades));
  startInterface({
    port,
    serviceUrl: url,
    onReady: () => process.send!(address),
    onExit: () => stop(1),
  });
});
