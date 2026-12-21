import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Frontend sumber ada di web/, hasil build masuk ke dist/ yang dilayani server.js.
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    // Vite 8 memakai Rolldown: padanan manualChunks adalah codeSplitting.groups.
    // includeDependenciesRecursively: false agar tiap vendor hanya berisi modulnya
    // sendiri (kalau true, React ikut tertarik ke chunk @astryxdesign).
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            {
              name: 'vendor-react',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-astryx',
              test: /[\\/]node_modules[\\/](@astryxdesign|@stylexjs)[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-icons',
              test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    // Saat dev, jalankan juga `node server.js` (port 8787) lalu proxy /api ke sana.
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
});
