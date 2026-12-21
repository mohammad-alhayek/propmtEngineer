import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { DEFAULT_CLIENT_PORT, DEFAULT_SERVER_PORT, LOOPBACK_HOST } from '@promptforge/shared';

// Both dev servers bind to loopback only (see ARCHITECTURE.md > Security).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: LOOPBACK_HOST,
    port: DEFAULT_CLIENT_PORT,
    strictPort: true,
    proxy: { '/api': `http://${LOOPBACK_HOST}:${DEFAULT_SERVER_PORT}` },
  },
  preview: { host: LOOPBACK_HOST, port: 4173, strictPort: true },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
});
