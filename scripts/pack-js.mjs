#!/usr/bin/env node
/** Ensure release/ exists, then create the installable npm tarball via `npm pack` (runs prepack -> build:lib). */
import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

mkdirSync(resolve(process.cwd(), 'release'), { recursive: true });
const result = spawnSync('npm', ['pack', '--pack-destination', 'release'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
