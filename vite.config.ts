import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Must match server/src/dev.ts.
const api = `http://localhost:${process.env.DEV_API_PORT ?? '8080'}`;

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    // Fail loudly instead of moving to another port (PUBLIC_URL points to 5173).
    strictPort: true,
    proxy: {
      '/api': api,
      '/healthz': api,
      '/opensearch.xml': api,
    },
  },
});
