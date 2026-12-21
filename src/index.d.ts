export type Color = number[];

export interface HardwareParams {
  deadPixels: number;
  weakPixels: number;
  stuckPixels: number;
  blinkPixels: number;
  deadClusters: number;
  deadRows: number;
  deadCols: number;
  moduleFail: number;
  tolerance: number;
  seam: number;
  bloom: number;
  viewAngle: number;
  driverIC: number;
  ghosting: number;
  lowDrive: number;
  pwmBits: number;
  pwmFreq: number;
  scanHz: number;
  thermal: number;
  heatTau: number;
  agingHours: number;
  burnIn: number;
  brightness: number;
  dimMode: number;
  camera: number;
  cameraStrength: number;
  irDrop: number;
  ripple: number;
  pwmMode: number;
  driverDelay: number;
  responseMs: number;
  assembly: number;
  mura: number;
  glass: number;
  isp: number;
  hotAge: number;
}

export type HardwarePatch = Partial<HardwareParams> & Record<string, unknown>;

export const DEFAULT_HARDWARE: Readonly<HardwareParams>;
export const HARDWARE_SPEC: Readonly<Record<keyof HardwareParams, readonly [number, number, number]>>;
export const HARDWARE_QUERY_ALIASES: Readonly<Record<string, keyof HardwareParams>>;
export function clampHardwareValue(value: unknown, spec: readonly [number, number, number]): number;
export function applyHardwarePatch(hardware: HardwareParams, patch: HardwarePatch): {
  camToggled: boolean;
  scanTouched: boolean;
  responseTouched: boolean;
};
export interface ParsedHardwareQuery {
  patch: Partial<HardwareParams>;
  view: number | null;
  exposure: number | null;
}
export function parseHardwareQuery(search: string): ParsedHardwareQuery;

export interface LedScreenOptions {
  exposure?: number;
  hardware?: HardwarePatch;
  onHardwareChange?: (hardware: HardwareParams) => void;
}

export interface LedState {
  load: number;
  loadTarget: number;
  heat: number;
  rail: number;
  scanActive: boolean;
  camera: boolean;
  simTime: number;
  halfFloat: boolean;
  hdrScale: number;
  size: [number, number];
  cellPx: number;
  modHeat: number[];
  modSag: number[];
  modAge: number[];
  camAE: number;
  camAWB: number[];
  emitFrames: number;
  trailUntil: number;
  hardware: HardwareParams;
}

export class LedScreen {
  constructor(canvas: HTMLCanvasElement, options?: LedScreenOptions);
  readonly canvas: HTMLCanvasElement;
  readonly HW: HardwareParams;
  exposure: number;
  firstFrame: boolean;
  onHardwareChange: ((hardware: HardwareParams) => void) | null;
  readonly sceneData: Uint8Array;
  getHardware(): HardwareParams;
  setHardware(patch: HardwarePatch): HardwareParams;
  resetHardware(): void;
  setExposure(value: number): number;
  dimDuty(): number;
  renderPipeline(): void;
  bindTex(unit: number, tex: WebGLTexture): void;
  uploadShown(): void;
  uploadBurn(): void;
  resetThermalState(): void;
  clearBurnIn(): void;
  completeScanImmediate(): void;
  composeScan(now: number): boolean;
  scheduleScan(now: number): boolean;
  updateThermal(dt: number): void;
  updateCamIsp(dt: number): void;
  updateBurn(dt: number): void;
  computeLoad(): number;
  computePowerSag(): void;
  resetEmitHistory(): void;
  presentScene(now?: number): boolean;
  advance(dt: number): void;
  maxThermalDiff(): number;
  renderNow(now: number): void;
  maybeRender(now: number, force?: boolean): boolean;
  layout(viewportW?: number, viewportH?: number, dpr?: number): void;
  getState(): LedState;
  dispose(): void;
}

export interface FontSpec {
  readonly font: string;
  readonly asc: number;
  readonly desc: number;
  readonly h: number;
}

export const FONT_SPECS: Readonly<Record<'12' | '10', FontSpec>>;
export const GLYPH_ALPHA_THRESHOLD: number;
export function glyphBitsFromImage(
  imageData: ArrayLike<number>,
  adv: number,
  asc: number,
  h: number,
  threshold?: number,
  stride?: number,
): Uint8Array;

export class DotFont {
  constructor();
  ready(): Promise<void>;
  glyph(fk: '12' | '10', ch: string): { w: number; h: number; bits: Uint8Array };
  textWidth(str: string, fk?: '12' | '10'): number;
}

export interface Glyph {
  w: number;
  h: number;
  bits: Uint8Array;
}

export class SceneBuffer {
  constructor(data?: Uint8Array, font?: DotFont | null);
  data: Uint8Array;
  font: DotFont | null;
  pixel(x: number, y: number, color: Color): void;
  rect(x: number, y: number, w: number, h: number, color: Color): void;
  clear(color?: Color): void;
  copyFrom(source: ArrayLike<number>): void;
  drawBitmap(rows: string[], x0: number, y0: number, color: Color): void;
  textWidth(str: string, fk?: '12' | '10'): number;
  drawText(
    str: string,
    x: number,
    baseline: number,
    color: Color,
    fk?: '12' | '10',
    align?: 'left' | 'center' | 'right',
  ): number;
}

export const GW: number;
export const GH: number;
export const MODS_X: number;
export const MODS_Y: number;
export const MODS: number;
export const DEFAULT_EXPOSURE: number;
export const MIN_EXPOSURE: number;
export const MAX_EXPOSURE: number;
export const VIEW: Readonly<{ PLAYER: number; COLOR_TEST: number; DRIVE_TEST: number }>;
export const COLORS: Readonly<Record<string, readonly [number, number, number]>>;
export const VERT: string;
export const EMIT_FRAG: string;
export const PRE_FRAG: string;
export const DOWN_FRAG: string;
export const BLUR_FRAG: string;
export const PRESENT_FRAG: string;
export const CAM_FRAG: string;