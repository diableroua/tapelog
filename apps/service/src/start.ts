import { startInterface } from './startInterface.ts';
import { startService } from './startService.ts';

const PORT = Number(process.env.TAPELOG_PORT ?? 8377);

// The whole terminal. The browser sees one address, the interface: it passes the requests for /api/ on to the
// service, which listens on a free port that only the interface is told.
const { url, stop } = await startService({
  port: 0,
  origins: [`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`],
});
startInterface({
  port: PORT,
  serviceUrl: url,
  onReady: () => console.log(`Tapelog: http://127.0.0.1:${PORT}`),
  onExit: (code) => {
    console.error(`The interface stopped (${code}), so the terminal stops too`);
    stop(1);
  },
});
