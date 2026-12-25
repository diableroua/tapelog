import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { proxy } from './proxy';

beforeEach(() => {
  vi.stubEnv('PORT', '9000');
  vi.stubEnv('TAPELOG_SERVICE_URL', 'http://127.0.0.1:9001');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const ask = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  proxy(
    new NextRequest(`http://127.0.0.1:9000${path}`, {
      method,
      headers: { host: '127.0.0.1:9000', ...headers },
    }),
  );
const targetOf = (response: Response) => response.headers.get('x-middleware-rewrite');

it('passes requests for the API on to the service, with their parameters', () => {
  expect(targetOf(ask('/api/level?market=1&level=2'))).toBe(
    'http://127.0.0.1:9001/api/level?market=1&level=2',
  );
  const own = { origin: 'http://localhost:9000', host: 'localhost:9000' };
  expect(targetOf(ask('/api/marks?market=1', own, 'POST'))).toBe(
    'http://127.0.0.1:9001/api/marks?market=1',
  );
});

it('draws the page itself', () => {
  expect(ask('/').status).toBe(200);
  expect(targetOf(ask('/'))).toBe(null);
});

it.each(['/', '/api/markets', '/api/stream', '/_next/static/a.js'])(
  'refuses %s to other hosts and other sites',
  (path) => {
    const refused = [
      ask(path, { host: 'evil.com' }),
      ask(path, { host: 'evil.com:9000' }),
      ask(path, { host: '127.0.0.1:9001' }),
      ask(path, { origin: 'http://evil.com' }),
      ask(path, { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' }),
      ask(path, {}, 'POST'),
    ];
    expect(refused.map(({ status }) => status)).toEqual(refused.map(() => 403));
    expect(refused.map(targetOf)).toEqual(refused.map(() => null));
  },
);
