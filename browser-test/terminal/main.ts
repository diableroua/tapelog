import { once } from 'node:events';
import { registerHooks } from 'node:module';
import { createServer, type AddressInfo } from 'node:net';
import { setImmediate } from 'node:timers/promises';
import type { Status } from '../../packages/contracts/src/index.ts';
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
   * Whether all of it is stored and ranked: until the last part is saved, the time up to now is missing or a gap is not
   * known yet. There is one gap before each part.
   */
  const isRecorded = async () => {
    const statuses = (await (await fetch(`${url}/api/status`)).json()) as Status[];
    return statuses.some(
      ({ lastTs, loadingTs, gaps }) =>
        lastTs !== null &&
        loadingTs === null &&
        gaps.length === parts.length &&
        gaps.every(({ toTs }) => toTs <= lastTs),
    );
  };
  while (!(await isRecorded())) await setImmediate();

  process.on('message', (trades: NewTrade[]) => send(trades));
  startInterface({
    port,
    serviceUrl: url,
    onReady: () => process.send!(address),
    onExit: () => stop(1),
  });
});
