import { afterEach, expect, it, vi } from 'vitest';
import { startInterface } from './startInterface.ts';
import { startService } from './startService.ts';

vi.mock('./startInterface.ts');
vi.mock('./startService.ts');
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('gives the address once the interface listens, and stops the service when the interface ends', async () => {
  vi.stubEnv('TAPELOG_PORT', '9000');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const stop = vi.fn();
  vi.mocked(startService).mockResolvedValue({ url: 'http://127.0.0.1:9001', stop });
  await import('./start.ts');

  // The service takes any free port, and changes only from the pages of the interface.
  expect(startService).toHaveBeenCalledExactlyOnceWith({
    port: 0,
    origins: ['http://127.0.0.1:9000', 'http://localhost:9000'],
  });
  const [options] = vi.mocked(startInterface).mock.calls[0]!;
  expect(options).toMatchObject({ port: 9000, serviceUrl: 'http://127.0.0.1:9001' });
  expect(log).not.toHaveBeenCalled();
  options.onReady();
  expect(log.mock.calls).toEqual([['Tapelog: http://127.0.0.1:9000']]);
  expect(stop).not.toHaveBeenCalled();
  options.onExit(0);
  expect(stop.mock.calls).toEqual([[1]]); // an error, whatever the interface ended with
});
