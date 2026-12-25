import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('./freePort.ts');
vi.mock('./startInterface.ts');
vi.mock('./startService.ts');
const log = vi.spyOn(console, 'log');
const stop = vi.fn();

/** Fresh mocks: `start.ts` runs when it is imported. */
async function parts() {
  const { freePort } = await import('./freePort.ts');
  const { startService } = await import('./startService.ts');
  const { buildInterface, startInterface } = await import('./startInterface.ts');
  return {
    freePort: vi.mocked(freePort).mockResolvedValue(9000),
    startService: vi.mocked(startService).mockResolvedValue({ url: 'http://127.0.0.1:9001', stop }),
    buildInterface: vi.mocked(buildInterface).mockResolvedValue(),
    startInterface: vi.mocked(startInterface),
  };
}

beforeEach(() => {
  vi.resetModules();
  stop.mockReset();
  log.mockReset().mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it('gives the address once the interface listens, and stops the service when the interface ends', async () => {
  vi.stubEnv('TAPELOG_PORT', '9000');
  const { freePort, startService, startInterface } = await parts();
  await import('./start.ts');

  expect(freePort).toHaveBeenCalledExactlyOnceWith('9000');
  // The service takes any free port, and changes only from the pages of the interface.
  expect(startService).toHaveBeenCalledExactlyOnceWith({
    port: 0,
    origins: ['http://127.0.0.1:9000', 'http://localhost:9000'],
  });
  const [options] = startInterface.mock.calls[0]!;
  expect(options).toMatchObject({ port: 9000, serviceUrl: 'http://127.0.0.1:9001' });
  expect(log).not.toHaveBeenCalled();
  options.onReady();
  expect(log.mock.calls).toEqual([['Tapelog: http://127.0.0.1:9000']]);
  expect(stop).not.toHaveBeenCalled();
  options.onExit(0);
  expect(stop.mock.calls).toEqual([[1]]); // an error, whatever the interface ended with
});

it('does not build over the files of a terminal that has the port or the database', async () => {
  const taken = await parts();
  taken.freePort.mockRejectedValue(new Error('port in use'));
  await expect(import('./start.ts')).rejects.toThrow('port in use');
  expect(taken.startService).not.toHaveBeenCalled();
  expect(taken.buildInterface).not.toHaveBeenCalled();

  vi.resetModules();
  const locked = await parts();
  locked.startService.mockRejectedValue(new Error('database in use'));
  await expect(import('./start.ts')).rejects.toThrow('database in use');
  expect(locked.buildInterface).not.toHaveBeenCalled();
});

it('starts the interface only when it is built, and saves the data when it cannot be', async () => {
  const { buildInterface, startInterface } = await parts();
  const built = Promise.withResolvers<void>();
  buildInterface.mockReturnValue(built.promise);
  const started = import('./start.ts');
  await vi.waitFor(() => expect(buildInterface).toHaveBeenCalled());
  expect(startInterface).not.toHaveBeenCalled();
  built.reject(new Error('no build'));
  await started;
  expect(startInterface).not.toHaveBeenCalled();
  expect(stop.mock.calls).toEqual([[1]]);
});
