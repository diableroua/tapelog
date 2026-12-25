import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { freePort } from './freePort.ts';

it('refuses a port that is in use, and leaves a free one free', async () => {
  const other = createServer().listen(0, '127.0.0.1');
  await once(other, 'listening');
  const { port } = other.address() as AddressInfo;
  await expect(freePort(String(port))).rejects.toThrow(`Port ${port} cannot be used (EADDRINUSE)`);
  other.close();
  await once(other, 'close');
  expect(await freePort(String(port))).toBe(port);
  expect(await freePort(String(port))).toBe(port);
});

it.each(['0', '', '-1', '8377.5', '65536', 'web'])('refuses "%s" as a port', async (text) => {
  await expect(freePort(text)).rejects.toThrow('TAPELOG_PORT must be a port from 1 to 65535');
});
