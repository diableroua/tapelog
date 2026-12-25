import { startService } from './startService.ts';

/** `next dev`, see the scripts of apps/web. */
const DEV_ORIGINS = ['http://127.0.0.1:3000', 'http://localhost:3000'];

// The service without the interface: for the development server of the interface, and for work on the service alone.
const { url } = await startService({
  port: Number(process.env.TAPELOG_PORT ?? 8377),
  origins: process.env.TAPELOG_DEV ? DEV_ORIGINS : [],
});
console.log(`Tapelog service: ${url}`);
