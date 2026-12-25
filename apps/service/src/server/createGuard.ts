import type { IncomingMessage } from 'node:http';

/**
 * Lets in only our own pages. Host protects from DNS rebinding, Origin from requests by other sites.
 * Changes need an Origin, reading works without it.
 */
export function createGuard(port: number, extraOrigins: string[]) {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const origins = new Set([...hosts.map((host) => `http://${host}`), ...extraOrigins]);
  return ({ method, headers }: Pick<IncomingMessage, 'method' | 'headers'>): boolean => {
    const { host = '', origin } = headers;
    // Images and scripts on other sites send no Origin. Following a link to the terminal is fine.
    if (headers['sec-fetch-site'] === 'cross-site' && headers['sec-fetch-mode'] !== 'navigate')
      return false;
    return hosts.includes(host) && (origin === undefined ? method === 'GET' : origins.has(origin));
  };
}
