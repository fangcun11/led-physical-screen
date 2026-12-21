#!/usr/bin/env node
/** Build the distributable npm library (lib/) and copy the TypeScript entry declaration. */
import { build } from 'vite';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const outDir = resolve(root, 'lib');

await build({ configFile: resolve(root, 'vite.lib.config.js') });
mkdirSync(outDir, { recursive: true });
copyFileSync(resolve(root, 'src/index.d.ts'), resolve(outDir, 'index.d.ts'));

const esm = resolve(outDir, 'led-physical-screen.js');
const umd = resolve(outDir, 'led-physical-screen.umd.cjs');
const kb = (file) => (statSync(file).size / 1024).toFixed(1) + ' kB';
console.log(`[lib] lib/led-physical-screen.js (${kb(esm)})`);
console.log(`[lib] lib/led-physical-screen.umd.cjs (${kb(umd)})`);
console.log('[lib] lib/index.d.ts');
