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
  glassThickness: number;
  glassRough: number;
  glassReflect: number;
  glassDirt: number;
  daylight: number;
  daylightTemp: number;
  daylightAngle: number;
  isp: number;
  hotAge: number;
}

export type HardwareSpec = Readonly<Record<keyof HardwareParams, readonly [number, number, number]>>;
export type HardwarePatch = Partial<HardwareParams> & Record<string, unknown>;

export const DEFAULT_HARDWARE: Readonly<HardwareParams>;
export const HARDWARE_SPEC: HardwareSpec;
export const HARDWARE_QUERY_ALIASES: Readonly<Record<string, keyof HardwareParams>>;
export function clampHardwareValue(value: unknown, spec: readonly [number, number, number]): number;
export function hardwareSpecForResolution(width?: number, height?: number): HardwareSpec;
export function applyHardwarePatch(hardware: HardwareParams, patch: HardwarePatch, spec?: HardwareSpec): {
  camToggled: boolean;
  scanTouched: boolean;
  responseTouched: boolean;
};
export interface ResolutionInfo {
  readonly width: number;
  readonly height: number;
  readonly modsX: number;
  readonly modsY: number;
  readonly mods: number;
}
export interface ResolutionPreset extends ResolutionInfo {
  readonly key: string;
  readonly label: string;
}
export const RESOLUTION_PRESETS: readonly ResolutionPreset[];
export function normalizeResolution(width?: number, height?: number): ResolutionInfo;
export function parseResolution(value: string): ResolutionInfo | null;
export interface ParsedHardwareQuery {
  patch: Partial<HardwareParams>;
  view: number | null;
  exposure: number | null;
  resolution: ResolutionInfo | null;
}
export function parseHardwareQuery(search: string): ParsedHardwareQuery;

export type QualityLevel = 'low' | 'medium' | 'high';
export const QUALITY_LEVELS: readonly QualityLevel[];
export type EnvironmentMapSource = string | HTMLImageElement | HTMLCanvasElement | ImageBitmap | ImageData;
export interface EnvironmentMapOptions {
  /** Horizontal rotation of the panorama in degrees (default 0). */
  rotation?: number;
  /** Reflection brightness multiplier (default 1, clamped to 0..16). */
  gain?: number;
}
export interface EnvironmentMapInfo {
  readonly enabled: boolean;
  readonly rotation: number;
  readonly gain: number;
  readonly width: number;
  readonly height: number;
  readonly maxLod: number;
}

export interface LedScreenOptions {
  width?: number;
  height?: number;
  resolution?: { width: number; height: number } | [number, number];
  exposure?: number;
  hardware?: HardwarePatch;
  onHardwareChange?: (hardware: HardwareParams) => void;
  /** Performance tier (default 'high'). low caps DPR at 1.5 and uses 1 reflection tap; medium caps DPR at 2.5. */
  quality?: QualityLevel;
  /** Optional equirectangular reflection map (URL or image source), loaded on construction. */
  environmentMap?: EnvironmentMapSource | null;
  environmentRotation?: number;
  environmentGain?: number;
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
  resolution: [number, number];
  modules: [number, number];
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
  readonly width: number;
  readonly height: number;
  readonly modsX: number;
  readonly modsY: number;
  readonly mods: number;
  HARDWARE_SPEC: HardwareSpec;
  exposure: number;
  firstFrame: boolean;
  onHardwareChange: ((hardware: HardwareParams) => void) | null;
  readonly sceneData: Uint8Array;
  getHardware(): HardwareParams;
  setHardware(patch: HardwarePatch): HardwareParams;
  resetHardware(): void;
  getResolution(): ResolutionInfo;
  setResolution(width: number, height: number): ResolutionInfo;
  setExposure(value: number): number;
  setQuality(level: QualityLevel): QualityLevel;
  getQuality(): QualityLevel;
  setEnvironmentMap(source: EnvironmentMapSource | null, options?: EnvironmentMapOptions): Promise<EnvironmentMapInfo>;
  setEnvironmentMapTransform(options?: EnvironmentMapOptions): EnvironmentMapInfo;
  clearEnvironmentMap(): Promise<EnvironmentMapInfo>;
  getEnvironmentMap(): EnvironmentMapInfo;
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
  submitFrame(rgba: Uint8Array | Uint8ClampedArray, now?: number): boolean;
  advance(dt: number): void;
  maxThermalDiff(): number;
  renderNow(now: number): void;
  maybeRender(now: number, force?: boolean): boolean;
  layout(viewportW?: number, viewportH?: number, dpr?: number): void;
  getState(): LedState;
  dispose(): void;
}

export interface VirtualCanvasOptions extends LedScreenOptions {
  /** 是否自动启动内部 requestAnimationFrame 循环（默认 true）。 */
  autoStart?: boolean;
  /** 是否自动按视口布局真实 canvas 并跟随 resize（默认 true）。 */
  autoLayout?: boolean;
  /** 传给内部 2D canvas 的上下文属性（默认已启用 willReadFrequently）。 */
  contextAttributes?: CanvasRenderingContext2DSettings;
}

export class VirtualCanvas {
  constructor(displayCanvas: HTMLCanvasElement, options?: VirtualCanvasOptions);
  /** 构造时传入的真实 canvas（最终 LED 画面输出到这里）。 */
  readonly displayCanvas: HTMLCanvasElement;
  /** 内部逻辑分辨率 2D 画布（绘制表面，不插入 DOM）。 */
  readonly canvas: HTMLCanvasElement;
  readonly led: LedScreen;
  readonly width: number;
  readonly height: number;
  getContext(contextId: '2d', options?: CanvasRenderingContext2DSettings): CanvasRenderingContext2D;
  invalidate(): this;
  start(): this;
  stop(): void;
  layout(viewportW?: number, viewportH?: number, dpr?: number): this;
  setResolution(width: number, height: number): ResolutionInfo;
  setQuality(level: QualityLevel): QualityLevel;
  getQuality(): QualityLevel;
  setEnvironmentMap(source: EnvironmentMapSource | null, options?: EnvironmentMapOptions): Promise<EnvironmentMapInfo>;
  setEnvironmentMapTransform(options?: EnvironmentMapOptions): EnvironmentMapInfo;
  clearEnvironmentMap(): Promise<EnvironmentMapInfo>;
  getEnvironmentMap(): EnvironmentMapInfo;
  step(now?: number): boolean;
  flush(now?: number): boolean;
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

export interface SceneBufferOptions {
  width?: number;
  height?: number;
}

export class SceneBuffer {
  constructor(data?: Uint8Array | null, font?: DotFont | null, options?: SceneBufferOptions);
  data: Uint8Array;
  font: DotFont | null;
  readonly width: number;
  readonly height: number;
  pixel(x: number, y: number, color: Color): void;
  rect(x: number, y: number, w: number, h: number, color: Color): void;
  clear(color?: Color): void;
  copyFrom(source: ArrayLike<number>): void;
  drawBitmap(rows: string[], x0: number, y0: number, color: Color, scale?: number): void;
  textWidth(str: string, fk?: '12' | '10'): number;
  drawText(
    str: string,
    x: number,
    baseline: number,
    color: Color,
    fk?: '12' | '10',
    align?: 'left' | 'center' | 'right',
    scale?: number,
  ): number;
}

export type RawTouchType = 'down' | 'move' | 'up' | 'cancel';
export type GestureType = 'tap' | 'doubleTap' | 'longPress';
export type TouchEventName = 'touch' | GestureType;

export interface TouchPoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

export interface TouchEventPayload extends TouchPoint {
  type: RawTouchType;
  id: number;
  pointerType: string;
  time: number;
}

export interface GestureEventPayload extends TouchPoint {
  type: GestureType;
  id: number;
  pointerType: string;
  time: number;
}

export interface TouchPanelOptions {
  width?: number;
  height?: number;
  longPressMs?: number;
  doubleTapMs?: number;
  moveTolerance?: number;
  preventDefault?: boolean;
  capturePointer?: boolean;
  now?: () => number;
}

export interface InjectTouchOptions {
  id?: number;
  pointerType?: string;
  time?: number;
}

export const TOUCH_EVENTS: readonly TouchEventName[];

export class TouchPanel {
  constructor(target: HTMLElement | HTMLCanvasElement, options?: TouchPanelOptions);
  readonly target: HTMLElement | HTMLCanvasElement;
  width: number;
  height: number;
  setResolution(width: number, height: number): { width: number; height: number };
  on(type: 'touch', handler: (event: TouchEventPayload) => void): () => void;
  on(type: GestureType, handler: (event: GestureEventPayload) => void): () => void;
  off(type: 'touch', handler: (event: TouchEventPayload) => void): void;
  off(type: GestureType, handler: (event: GestureEventPayload) => void): void;
  inject(type: RawTouchType, x: number, y: number, options?: InjectTouchOptions): TouchEventPayload | null;
  dispose(): void;
}

export const GW: number;
export const GH: number;
export const MODULE_SIZE: number;
export const MAX_MODULES: number;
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
export const GLASS_FRAG: string;
export const CAM_FRAG: string;