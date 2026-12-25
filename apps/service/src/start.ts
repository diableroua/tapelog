import { freePort } from './freePort.ts';
import { buildInterface, startInterface } from './startInterface.ts';
import { startService } from './startService.ts';

// The whole terminal. The browser sees one address, the interface: it passes the requests for /api/ on to the
// service, which listens on a free port that only the interface is told.
const port = await freePort(process.env.TAPELOG_PORT ?? '8377');
const { url, stop } = await startService({
  port: 0,
  origins: [`http://127.0.0.1:${port}`, `http://localhost:${port}`],
});
try {
  // Not before the port and the database are known to be free: a build replaces the files that a running terminal
  // serves.
  await buildInterface();
  startInterface({
    port,
    serviceUrl: url,
    onReady: () => console.log(`Tapelog: http://127.0.0.1:${port}`),
    onExit: (code) => {
      console.error(`The interface stopped (${code}), so the terminal stops too`);
      stop(1);
    },
  });
} catch (error) {
  console.error(error);
  stop(1);
}
