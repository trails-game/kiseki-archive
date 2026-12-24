import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  publicDir: false,
  plugins: [react()],
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    __KR_EMBED_DEMO_SEED__: JSON.stringify(false),
  },
  build: {
    outDir: path.resolve(__dirname, 'wp-plugin/kiseki-archive/assets'),
    emptyOutDir: false,
    cssCodeSplit: false,
    lib: {
      entry: path.resolve(__dirname, 'src/history/history-entry.tsx'),
      name: 'KisekiHistoryViewerBundle',
      formats: ['iife'],
      fileName: () => 'history-viewer.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        assetFileNames: 'history-viewer.[ext]',
      },
    },
    chunkSizeWarningLimit: 1200,
  },
});
