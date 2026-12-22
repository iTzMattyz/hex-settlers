import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/socket.io': { target: 'http://localhost:3001', ws: true },
      '/api': { target: 'http://localhost:3001' },
    },
  },
  test: { env: { BOT_DELAY_MS: '0' }, environment: 'node', include: ['shared/**/*.test.ts', 'server/**/*.test.ts', 'src/**/*.test.tsx'] },
});
