import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const root = process.cwd();

/** Vite library build used by scripts/build-lib.mjs: ESM + UMD bundles in lib/. */
export default defineConfig({
  build: {
    target: 'es2020',
    outDir: 'lib',
    emptyOutDir: true,
    sourcemap: false,
    minify: true,
    lib: {
      entry: resolve(root, 'src/index.js'),
      name: 'LedPhysicalScreen',
      formats: ['es', 'umd'],
      fileName: (format) => (format === 'es' ? 'led-physical-screen.js' : 'led-physical-screen.umd.cjs'),
    },
    rollupOptions: {
      output: {
        exports: 'named',
      },
    },
  },
});
