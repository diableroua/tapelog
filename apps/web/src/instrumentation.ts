/**
 * Runs once when the server of the interface listens. The service that started it holds a channel to it, and is told
 * so there. The channel closes with the service, however that ends: a server left alone would keep the port of the
 * terminal.
 */
export function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  process.on('disconnect', () => process.exit());
  process.send?.('ready');
}
