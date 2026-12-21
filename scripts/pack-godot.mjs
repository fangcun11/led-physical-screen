#!/usr/bin/env node
/** Package godot/addons/led_physical_screen as a Godot Asset Library-style plugin zip in release/. */
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { zipSync } from 'fflate';

const root = process.cwd();
const addonDir = resolve(root, 'godot/addons/led_physical_screen');
const pluginCfgPath = resolve(addonDir, 'plugin.cfg');
if (!existsSync(pluginCfgPath)) throw new Error('Missing addon plugin.cfg: ' + pluginCfgPath);

const cfg = readFileSync(pluginCfgPath, 'utf8');
const versionMatch = cfg.match(/^\s*version\s*=\s*"([^"]+)"/m);
if (!versionMatch) throw new Error('plugin.cfg is missing version="..."');
const version = versionMatch[1];

/* Validate every res://addons/led_physical_screen/... preload used by the addon scripts. */
const gdFiles = [];
function walk(dir) {
  for (const entry of readdirSync(dir).sort()) {
    if (entry === '.DS_Store' || entry === 'Thumbs.db') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full);
    else if (st.isFile()) gdFiles.push(full);
  }
}
walk(addonDir);

for (const file of gdFiles.filter((f) => f.endsWith('.gd'))) {
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/preload\("res:\/\/addons\/led_physical_screen\/([^"]+)"\)/g)) {
    const target = resolve(addonDir, m[1]);
    if (!existsSync(target)) {
      throw new Error(`Broken preload in ${relative(root, file)}: res://addons/led_physical_screen/${m[1]}`);
    }
  }
}

const zipFiles = {};
const prefix = 'addons/led_physical_screen/';
for (const file of gdFiles) {
  const rel = relative(addonDir, file).split(sep).join('/');
  zipFiles[prefix + rel] = new Uint8Array(readFileSync(file));
}
/* Bundle the repository license inside the addon folder so the zip is self-contained. */
const licensePath = resolve(root, 'LICENSE');
if (existsSync(licensePath)) {
  zipFiles[prefix + 'LICENSE.md'] = new Uint8Array(readFileSync(licensePath));
}

const required = ['plugin.cfg', 'plugin.gd', 'led_hardware.gd', 'led_screen.gd', 'led_virtual_canvas.gd', 'led_glass_pbr3d.gd'];
for (const name of required) {
  if (!(prefix + name in zipFiles)) throw new Error('Addon package is missing ' + name);
}

const outDir = resolve(root, 'release');
mkdirSync(outDir, { recursive: true });
const outFile = resolve(outDir, `led-physical-screen-godot-${version}.zip`);
const zipped = zipSync(zipFiles, { level: 9, mtime: new Date('2026-01-01T00:00:00Z') });
writeFileSync(outFile, zipped);

const count = Object.keys(zipFiles).length;
console.log(`[godot] ${relative(root, outFile)} (${(zipped.length / 1024).toFixed(1)} kB, ${count} files, version ${version})`);
