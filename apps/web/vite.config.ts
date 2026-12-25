import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const port = process.env.TAPELOG_PORT ?? 8377;

export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', proxy: { '/api': `http://127.0.0.1:${port}` } },
});
