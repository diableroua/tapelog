/**
 * Runs once when the server of the interface starts. The service that started it holds a channel to it, which closes
 * with the service, however that ends: a server left alone would keep the port of the terminal.
 */
export function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') process.on('disconnect', () => process.exit());
}
