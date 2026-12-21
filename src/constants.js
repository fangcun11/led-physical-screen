/** Default logical LED matrix resolution (1 cell = 1 SMD RGB LED package). */
export const GW = 128;
export const GH = 256;

/** Physical LED module size in LEDs; logical width/height must be multiples of it. */
export const MODULE_SIZE = 32;
/** Upper guard rail for dynamic state textures / CPU scan work. */
export const MAX_MODULES = 128;

/** Default 32×32 module grid used by the thermal / power / burn-in simulation. */
export const MODS_X = GW / MODULE_SIZE;
export const MODS_Y = GH / MODULE_SIZE;
export const MODS = MODS_X * MODS_Y;

export const DEFAULT_EXPOSURE = 0.45;
export const MIN_EXPOSURE = 0.05;
export const MAX_EXPOSURE = 1.2;

/** Backing-store guard rails for the present pass. */
export const MAX_BACKING_WIDTH = 1800;
export const MIN_BACKING_WIDTH = 256;

export const RESOLUTION_PRESETS = Object.freeze([
  Object.freeze({ key: '64x128', width: 64, height: 128, modsX: 2, modsY: 4, mods: 8, label: '64×128' }),
  Object.freeze({ key: '128x128', width: 128, height: 128, modsX: 4, modsY: 4, mods: 16, label: '128×128' }),
  Object.freeze({ key: '128x256', width: 128, height: 256, modsX: 4, modsY: 8, mods: 32, label: '128×256（默认）' }),
  Object.freeze({ key: '256x256', width: 256, height: 256, modsX: 8, modsY: 8, mods: 64, label: '256×256' }),
  Object.freeze({ key: '256x512', width: 256, height: 512, modsX: 8, modsY: 16, mods: 128, label: '256×512' }),
]);

/**
 * Validate a logical LED matrix resolution.
 * Width and height must be integers, multiples of the 32-LED module size,
 * and cover at most MAX_MODULES complete modules.
 */
export function normalizeResolution(width = GW, height = GH) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isInteger(w) || !Number.isInteger(h)) {
    throw new RangeError('Resolution width and height must be integers');
  }
  if (w < MODULE_SIZE || h < MODULE_SIZE) {
    throw new RangeError(`Resolution must be at least ${MODULE_SIZE}×${MODULE_SIZE}`);
  }
  if (w % MODULE_SIZE !== 0 || h % MODULE_SIZE !== 0) {
    throw new RangeError(`Resolution must be a multiple of ${MODULE_SIZE}`);
  }
  const modsX = w / MODULE_SIZE;
  const modsY = h / MODULE_SIZE;
  const mods = modsX * modsY;
  if (mods > MAX_MODULES) {
    throw new RangeError(`Resolution exceeds ${MAX_MODULES} modules (${MAX_MODULES * MODULE_SIZE * MODULE_SIZE} pixels)`);
  }
  return Object.freeze({ width: w, height: h, modsX, modsY, mods });
}

/** Parse "WIDTHxHEIGHT" (accepts x / X / ×); returns null for invalid input. */
export function parseResolution(value) {
  if (typeof value !== 'string') return null;
  const m = /^(\d+)\s*[xX×]\s*(\d+)$/.exec(value.trim());
  if (!m) return null;
  try {
    return normalizeResolution(Number(m[1]), Number(m[2]));
  } catch (_) {
    return null;
  }
}

/** Palette used by the demo scene (driver buffer is plain 8-bit RGBA). */
export const COLORS = Object.freeze({
  WHITE: Object.freeze([255, 255, 255]),
  PINK: Object.freeze([255, 79, 216]),
  CYAN: Object.freeze([63, 231, 255]),
  GREEN: Object.freeze([52, 240, 176]),
  TXT2: Object.freeze([184, 220, 255]),
  TXT3: Object.freeze([143, 195, 255]),
  TRACK: Object.freeze([24, 84, 196]),
  BG: Object.freeze([10, 52, 200]),
});

export const VIEW = Object.freeze({
  PLAYER: 0,
  COLOR_TEST: 1,
  DRIVE_TEST: 2,
});