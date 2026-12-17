import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Frontend sumber ada di web/, hasil build masuk ke dist/ yang dilayani server.js.
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    // Saat dev, jalankan juga `node server.js` (port 8787) lalu proxy /api ke sana.
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
});
