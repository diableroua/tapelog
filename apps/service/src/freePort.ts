import { once } from 'node:events';
import { createServer } from 'node:net';

/** Reads the port of the terminal and makes sure that nothing on this computer uses it. */
export async function freePort(text: string): Promise<number> {
  const port = Number(text);
  // 0 would let the system pick one, which the service, already started by then, would not know.
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    throw new Error(`TAPELOG_PORT must be a port from 1 to 65535, not "${text}"`);
  const probe = createServer().listen(port, '127.0.0.1');
  try {
    await once(probe, 'listening');
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    throw new Error(`Port ${port} cannot be used (${code}). Is the terminal running already?`, {
      cause: error,
    });
  }
  probe.close();
  await once(probe, 'close');
  return port;
}
