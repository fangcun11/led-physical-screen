/**
 * LED Physical Screen — public library entry.
 */
export { LedScreen, QUALITY_LEVELS } from './LedScreen.js';
export {
  buildCoverGlass3D,
  normalizeCoverMode,
  clampOrbit,
  COVER3D_RENDER_SCALE,
  MAX_YAW,
  MAX_PITCH,
  PANEL_H,
  FOV_DEG,
  CAMERA_FIT,
  BACK_Z,
  BASE_THICKNESS,
  MARGIN_RATIO,
  BEVEL_RATIO,
  CORNER_RATIO,
} from './cover3d.js';
export { VirtualCanvas } from './VirtualCanvas.js';
export { SceneBuffer } from './driver/SceneBuffer.js';
export { TouchPanel, TOUCH_EVENTS } from './input/TouchPanel.js';
export {
  DotFont,
  FONT_SPECS,
  GLYPH_ALPHA_THRESHOLD,
  glyphBitsFromImage,
} from './driver/dotFont.js';
export {
  DEFAULT_HARDWARE,
  HARDWARE_SPEC,
  HARDWARE_QUERY_ALIASES,
  clampHardwareValue,
  applyHardwarePatch,
  hardwareSpecForResolution,
  parseHardwareQuery,
} from './hardware.js';
export {
  GW,
  GH,
  MODULE_SIZE,
  MAX_MODULES,
  MODS_X,
  MODS_Y,
  MODS,
  RESOLUTION_PRESETS,
  normalizeResolution,
  parseResolution,
  VIEW,
  COLORS,
  DEFAULT_EXPOSURE,
  MIN_EXPOSURE,
  MAX_EXPOSURE,
} from './constants.js';
export {
  VERT,
  EMIT_FRAG,
  PRE_FRAG,
  DOWN_FRAG,
  BLUR_FRAG,
  PRESENT_FRAG,
  GLASS_FRAG,
  CAM_FRAG,
  GLASS3D_VERT,
  PANEL3D_VERT,
  GLASS3D_FRAG,
  PANEL3D_FRAG,
  BLIT_FRAG,
} from './shaders/index.js';