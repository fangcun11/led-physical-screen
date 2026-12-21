/** Logical LED matrix resolution (1 cell = 1 SMD RGB LED package). */
export const GW = 128;
export const GH = 256;

/** 32×32 module grid used by the thermal / power / burn-in simulation. */
export const MODS_X = 4;
export const MODS_Y = 8;
export const MODS = MODS_X * MODS_Y;

export const DEFAULT_EXPOSURE = 0.45;
export const MIN_EXPOSURE = 0.05;
export const MAX_EXPOSURE = 1.2;

/** Backing-store guard rails for the present pass. */
export const MAX_BACKING_WIDTH = 1800;
export const MIN_BACKING_WIDTH = 256;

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