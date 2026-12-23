import {build} from 'vite';
import path from 'node:path';

// Resolve shared features and the renderer against exactly one React installation.
await build({
  root: path.resolve(import.meta.dirname, '..'),
  base: '/__muster/',
  configFile: false,
  publicDir: false,
  resolve: {dedupe: ['react', 'react-dom']},
  esbuild: {jsx: 'automatic'},
  build: {
    target: 'chrome132',
    outDir: path.join(import.meta.dirname, 'renderer'),
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: Infinity,
    rollupOptions: {
      input: path.join(import.meta.dirname, 'ui/workspace.tsx'),
      output: {chunkFileNames: 'chunks/[hash].js', entryFileNames: 'workspace.js', assetFileNames: 'workspace[extname]'},
    },
  },
});
