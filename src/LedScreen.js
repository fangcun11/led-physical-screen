import {
  GW, GH, MODULE_SIZE,
  DEFAULT_EXPOSURE, MIN_EXPOSURE, MAX_EXPOSURE,
  MAX_BACKING_WIDTH, MIN_BACKING_WIDTH,
  normalizeResolution,
} from './constants.js';
import {
  DEFAULT_HARDWARE, HARDWARE_SPEC, applyHardwarePatch, hardwareSpecForResolution,
} from './hardware.js';
import {
  VERT, EMIT_FRAG, PRE_FRAG, DOWN_FRAG, BLUR_FRAG, PRESENT_FRAG, GLASS_FRAG, CAM_FRAG,
  GLASS3D_VERT, GLASS3D_FRAG, PANEL3D_VERT, PANEL3D_FRAG, BLIT_FRAG,
} from './shaders/index.js';
import {
  COVER3D_RENDER_SCALE, BACK_Z, BASE_THICKNESS, PANEL_H,
  normalizeCoverMode, clampOrbit, buildCoverGlass3D, coverCameraMatrices,
} from './cover3d.js';

/** Performance presets shared with the Godot port: low / medium / high. */
export const QUALITY_LEVELS = Object.freeze(['low', 'medium', 'high']);
const QUALITY_DPR_CAP = Object.freeze([1.5, 2.5, 3.5]);

function qualityIndex(value) {
  if (typeof value === 'string') {
    const idx = QUALITY_LEVELS.indexOf(value.trim().toLowerCase());
    return idx >= 0 ? idx : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.min(2, Math.round(value)));
  }
  return null;
}

function clamp8(v) {
  return v < 0 ? 0 : (v > 255 ? 255 : Math.round(v));
}

/**
 * Physical LED matrix simulator.
 *
 * Input: a logical-resolution RGBA driver buffer (`led.sceneData`, default 128×256).
 * Output: a WebGL2-rendered, physically-motivated LED panel:
 *   Pass 1  driver IC / PWM / BCM / defects / thermal / rail / aging / burn-in / response → linear HDR emit
 *   Pass 2  highlight prefilter + downsample
 *   Pass 3  4-level separable Gaussian PSF (bloom)
 *   Pass 4  SMD RGB chip layout, assembly, mura, seams, view angle, bloom composite → linear HDR panel (panelT)
 *   Pass 5  cover glass optics: transmission/refraction, Fresnel reflection, double-surface ghosting,
 *           AG haze, surface imperfections, absorption, bevel, exposure + tone map
 *   Pass 6  optional photographed-screen ISP (AE / AWB / rolling PWM / glare)
 */
export class LedScreen {
  constructor(canvas, options = {}) {
    if (!canvas) throw new Error('LedScreen requires a canvas element');
    this.canvas = canvas;
    this.onHardwareChange = typeof options.onHardwareChange === 'function' ? options.onHardwareChange : null;

    const rawRes = options.resolution || {};
    const rawW = options.width ?? (Array.isArray(rawRes) ? rawRes[0] : rawRes.width) ?? GW;
    const rawH = options.height ?? (Array.isArray(rawRes) ? rawRes[1] : rawRes.height) ?? GH;
    this._applyResolutionInfo(normalizeResolution(rawW, rawH));
    this.HARDWARE_SPEC = hardwareSpecForResolution(this.width, this.height);

    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is not supported by this browser');
    this.gl = gl;

    this.HW = { ...DEFAULT_HARDWARE };
    const initialExposure = Number(options.exposure);
    this.exposure = Number.isFinite(initialExposure)
      ? Math.max(MIN_EXPOSURE, Math.min(MAX_EXPOSURE, initialExposure))
      : DEFAULT_EXPOSURE;
    const initialQuality = qualityIndex(options.quality);
    this._qualityIndex = initialQuality === null ? 2 : initialQuality;
    const initialCoverMode = normalizeCoverMode(options.coverMode);
    this._coverMode = initialCoverMode || '2d';
    this._coverYaw = 0;
    this._coverPitch = 0;
    this._cover3dT = null;
    this._coverBuiltKey = '';
    this._coverGeom = null;

    this.LIN_LUT = new Float32Array(256);
    for (let i = 0; i < 256; i++) this.LIN_LUT[i] = Math.pow(i / 255, 2.2);

    /* ---------- WebGL2 pipeline ---------- */
    this.VERT = VERT;
    this.programs = {
      emit: this._makeProgram(EMIT_FRAG),
      pre: this._makeProgram(PRE_FRAG),
      down: this._makeProgram(DOWN_FRAG),
      blur: this._makeProgram(BLUR_FRAG),
      present: this._makeProgram(PRESENT_FRAG),
      glass: this._makeProgram(GLASS_FRAG),
      cam: this._makeProgram(CAM_FRAG),
      glass3d: this._makeProgram(GLASS3D_FRAG, GLASS3D_VERT),
      panel3d: this._makeProgram(PANEL3D_FRAG, PANEL3D_VERT),
      blit: this._makeProgram(BLIT_FRAG),
    };
    this._initUniforms();

    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);

    /* HDR 缓冲：支持 RGBA16F 时用半浮点，否则 8-bit 线性存储并缩放 4 倍 */
    this.useHalf = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    this.HDR_SCALE = this.useHalf ? 1.0 : 4.0;
    this._lastLayout = null;

    this._resetDynamicState();
    this._createRenderResources();
    this._initEnvironmentState();

    /* Initial burn texture (black, opaque alpha) and initial scene upload. */
    this.uploadBurn();
    this.uploadShown();

    if (options.hardware && typeof options.hardware === 'object') {
      this.setHardware(options.hardware);
    } else if (this.onHardwareChange) {
      this.onHardwareChange(this.getHardware());
    }

    if (options.environmentMap) {
      const pending = this.setEnvironmentMap(options.environmentMap, {
        rotation: options.environmentRotation,
        gain: options.environmentGain,
      });
      this.environmentMapReady = pending;
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    }
  }

  _applyResolutionInfo(res) {
    this.width = res.width;
    this.height = res.height;
    this.modsX = res.modsX;
    this.modsY = res.modsY;
    this.mods = res.mods;
    this.resolution = Object.freeze({ width: res.width, height: res.height });
  }

  getResolution() {
    return {
      width: this.width,
      height: this.height,
      modsX: this.modsX,
      modsY: this.modsY,
      mods: this.mods,
    };
  }

  /**
   * Reconfigure the logical LED matrix resolution at runtime.
   * Rebuilds all resolution-dependent buffers/textures and resets thermal,
   * burn-in and camera-ISP state; hardware settings within range are preserved.
   */
  setResolution(width, height) {
    const res = normalizeResolution(width, height);
    if (res.width === this.width && res.height === this.height) return this.getResolution();
    this._applyResolutionInfo(res);
    this.HARDWARE_SPEC = hardwareSpecForResolution(this.width, this.height);
    applyHardwarePatch(this.HW, this.HW, this.HARDWARE_SPEC);
    this._deleteRenderResources();
    this._resetDynamicState();
    this._createRenderResources();
    this.uploadBurn();
    this.uploadShown();
    if (this._lastLayout) this.layout(...this._lastLayout);
    if (this.onHardwareChange) this.onHardwareChange(this.getHardware());
    return this.getResolution();
  }

  _resetDynamicState() {
    /* ---------- dynamic simulation state ---------- */
    this.simTime = 2.0;
    this.loadTarget = 0;
    this.lastLoad = 0;
    this.heatNow = 0;
    this.railNow = 0;
    this.modLoad = new Float32Array(this.mods);
    this.modHeat = new Float32Array(this.mods);
    this.modSag = new Float32Array(this.mods);
    this.modAge = new Float32Array(this.mods);
    this.modTmp = new Float32Array(this.mods);
    this.modStateArr = new Float32Array(this.mods * 4);
    this.renderedModHeat = new Float32Array(this.mods).fill(-1);
    this.renderedRail = -1;
    this.lastRender = 0;
    this.avgR = 0;
    this.avgG = 0;
    this.avgB = 0;
    this.trailUntil = 0;
    this.trailHighUntil = 0;
    this.trailSettle = false;
    this.forceTailSettle = false;
    this.camIsp = { ae: 1, awb: [1, 1, 1] };
    this.scanActive = false;
    this.scanRevealed = false;
    this.scanChangePhase = 0;
    this.scanStartAt = 0;
    this.firstFrame = true;
    this.burnDirty = false;
    const pixels = this.width * this.height;
    this.shownBuf = new Uint8Array(pixels * 4);
    this.pendingBuf = new Uint8Array(pixels * 4);
    this.burnBuf = new Float32Array(pixels * 3);
    this.burnTexData = new Uint8Array(pixels * 4);
    this.burnAccum = 0;
    this.sceneBuf = new Uint8Array(pixels * 4);
  }

  _createRenderResources() {
    const gl = this.gl;
    const w = this.width;
    const h = this.height;
    this.sceneTex = this._makeTex(w, h, gl.RGBA8, gl.UNSIGNED_BYTE, gl.NEAREST);
    this.burnTex = this._makeTex(w, h, gl.RGBA8, gl.UNSIGNED_BYTE, gl.NEAREST);
    this.modStateTex = this._makeStateTex(this.mods);
    this.emitA = this._makeTarget(w, h);
    this.emitB = this._makeTarget(w, h);
    this.curEmit = this.emitA;
    this.prevEmit = this.emitB;
    this.emitFrames = 0;
    this.lastEmitSimTime = -1;

    this.levels = [];
    let lw = w / 2;
    let lh = h / 2;
    for (let i = 0; i < 4; i++) {
      this.levels.push({ a: this._makeTarget(lw, lh), b: this._makeTarget(lw, lh), w: lw, h: lh });
      lw = Math.max(2, lw / 2);
      lh = Math.max(2, lh / 2);
    }
    this.viewT = null;
    this.panelT = null;
    this._createCover3DResources();
  }

  _createCover3DResources() {
    const gl = this.gl;
    if (!gl) return;
    this._cover3dT = null;
    this._coverBuiltKey = '';

    /* Glass shell VAO (interleaved pos + normal; dynamic geometry upload). */
    this._coverGlassVao = gl.createVertexArray();
    this._coverGlassVbo = gl.createBuffer();
    this._coverGlassIbo = gl.createBuffer();
    gl.bindVertexArray(this._coverGlassVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._coverGlassVbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._coverGlassIbo);

    /* Panel backdrop quad VAO (interleaved pos + uv). */
    this._coverPanelVao = gl.createVertexArray();
    this._coverPanelVbo = gl.createBuffer();
    this._coverPanelIbo = gl.createBuffer();
    gl.bindVertexArray(this._coverPanelVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._coverPanelVbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._coverPanelIbo);

    gl.bindVertexArray(this.vao);
  }

  _deleteCover3DResources() {
    const gl = this.gl;
    if (!gl) return;
    if (this._cover3dT) {
      gl.deleteFramebuffer(this._cover3dT.fbo);
      gl.deleteTexture(this._cover3dT.tex);
      if (this._cover3dT.depth) gl.deleteRenderbuffer(this._cover3dT.depth);
      this._cover3dT = null;
    }
    if (this._coverGlassVbo) gl.deleteBuffer(this._coverGlassVbo);
    if (this._coverGlassIbo) gl.deleteBuffer(this._coverGlassIbo);
    if (this._coverGlassVao) gl.deleteVertexArray(this._coverGlassVao);
    if (this._coverPanelVbo) gl.deleteBuffer(this._coverPanelVbo);
    if (this._coverPanelIbo) gl.deleteBuffer(this._coverPanelIbo);
    if (this._coverPanelVao) gl.deleteVertexArray(this._coverPanelVao);
    this._coverGlassVbo = this._coverGlassIbo = this._coverGlassVao = null;
    this._coverPanelVbo = this._coverPanelIbo = this._coverPanelVao = null;
    this._coverBuiltKey = '';
  }

  _deleteRenderResources() {
    const gl = this.gl;
    if (!gl) return;
    this._deleteCover3DResources();
    for (const target of [this.emitA, this.emitB, this.viewT, this.panelT]) {
      if (!target) continue;
      gl.deleteFramebuffer(target.fbo);
      gl.deleteTexture(target.tex);
    }
    for (const lv of this.levels || []) {
      for (const target of [lv.a, lv.b]) {
        gl.deleteFramebuffer(target.fbo);
        gl.deleteTexture(target.tex);
      }
    }
    for (const tex of [this.sceneTex, this.burnTex, this.modStateTex]) {
      if (tex) gl.deleteTexture(tex);
    }
    this.emitA = this.emitB = null;
    this.levels = [];
    this.viewT = null;
    this.panelT = null;
    this.sceneTex = this.burnTex = this.modStateTex = null;
  }

  /* ================= WebGL helpers ================= */
  _compile(type, src) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || 'shader compile error';
      gl.deleteShader(shader);
      throw new Error(log);
    }
    return shader;
  }

  _makeProgram(fragmentSrc, vertexSrc = VERT) {
    const gl = this.gl;
    const program = gl.createProgram();
    const vs = this._compile(gl.VERTEX_SHADER, vertexSrc);
    const fs = this._compile(gl.FRAGMENT_SHADER, fragmentSrc);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) || 'program link error';
      gl.deleteProgram(program);
      throw new Error(log);
    }
    return program;
  }

  _loc(program, name) {
    return this.gl.getUniformLocation(program, name);
  }

  _initUniforms() {
    const { emit: emitP, pre: preP, down: downP, blur: blurP, present: presentP, glass: glassP, cam: camP } = this.programs;
    this.UE = {
      scene: this._loc(emitP, 'uScene'), burn: this._loc(emitP, 'uBurn'), prev: this._loc(emitP, 'uPrevEmit'),
      heat: this._loc(emitP, 'uHeat'), grid: this._loc(emitP, 'uGrid'),
      modCols: this._loc(emitP, 'uModCols'), modState: this._loc(emitP, 'uModState'),
      hdr: this._loc(emitP, 'uHdrScale'),
      defA: this._loc(emitP, 'uDefA'), defB: this._loc(emitP, 'uDefB'), tol: this._loc(emitP, 'uTol'),
      thermal: this._loc(emitP, 'uThermal'), driver: this._loc(emitP, 'uDriver'),
      pwm: this._loc(emitP, 'uPwmLevels'), pwmMode: this._loc(emitP, 'uPwmMode'),
      burnAmt: this._loc(emitP, 'uBurnAmt'), time: this._loc(emitP, 'uTime'),
      dim: this._loc(emitP, 'uDim'), dimMode: this._loc(emitP, 'uDimMode'), age: this._loc(emitP, 'uAge'),
      irDrop: this._loc(emitP, 'uIrDrop'), ripple: this._loc(emitP, 'uRipple'),
      resp: this._loc(emitP, 'uRespMs'), dt: this._loc(emitP, 'uDt'),
    };
    this.UP = { src: this._loc(preP, 'uSrc'), thr: this._loc(preP, 'uThr'), knee: this._loc(preP, 'uKnee') };
    this.UD = { src: this._loc(downP, 'uSrc') };
    this.UB = { src: this._loc(blurP, 'uSrc'), dir: this._loc(blurP, 'uDir'), size: this._loc(blurP, 'uSize') };
    this.UPR = {
      emit: this._loc(presentP, 'uEmit'), b1: this._loc(presentP, 'uB1'), b2: this._loc(presentP, 'uB2'),
      b3: this._loc(presentP, 'uB3'), b4: this._loc(presentP, 'uB4'), phys: this._loc(presentP, 'uPhys'),
      grid: this._loc(presentP, 'uGrid'),
      hdr: this._loc(presentP, 'uHdrScale'), amb: this._loc(presentP, 'uAmbient'),
      bloom: this._loc(presentP, 'uBloom'), ghost: this._loc(presentP, 'uGhost'), seam: this._loc(presentP, 'uSeam'),
      view: this._loc(presentP, 'uViewAngle'), tol: this._loc(presentP, 'uTolerance'),
      assembly: this._loc(presentP, 'uAssembly'), mura: this._loc(presentP, 'uMura'),
      parallax: this._loc(presentP, 'uParallax'),
    };
    this.UG = {
      panel: this._loc(glassP, 'uPanel'), b3: this._loc(glassP, 'uB3'), b4: this._loc(glassP, 'uB4'),
      phys: this._loc(glassP, 'uPhys'), grid: this._loc(glassP, 'uGrid'),
      hdr: this._loc(glassP, 'uHdrScale'), exp: this._loc(glassP, 'uExposure'),
      glass: this._loc(glassP, 'uGlass'), thickness: this._loc(glassP, 'uGlassThickness'),
      rough: this._loc(glassP, 'uGlassRough'), reflect: this._loc(glassP, 'uGlassReflect'),
      dirt: this._loc(glassP, 'uGlassDirt'), cam: this._loc(glassP, 'uCam'),
      daylight: this._loc(glassP, 'uDaylight'), daylightTemp: this._loc(glassP, 'uDaylightTemp'),
      daylightAngle: this._loc(glassP, 'uDaylightAngle'),
      envMap: this._loc(glassP, 'uEnvMap'), envEnabled: this._loc(glassP, 'uEnvEnabled'),
      envRot: this._loc(glassP, 'uEnvRot'), envGain: this._loc(glassP, 'uEnvGain'),
      envMaxLod: this._loc(glassP, 'uEnvMaxLod'), quality: this._loc(glassP, 'uQuality'),
    };
    this.UC = {
      view: this._loc(camP, 'uView'), phys: this._loc(camP, 'uPhys'), time: this._loc(camP, 'uTime'),
      cam: this._loc(camP, 'uCam'), pwmFreq: this._loc(camP, 'uPwmFreq'), duty: this._loc(camP, 'uDuty'),
      isp: this._loc(camP, 'uIsp'), ripple: this._loc(camP, 'uRipple'),
      ae: this._loc(camP, 'uAE'), awb: this._loc(camP, 'uAWB'),
    };
    const { glass3d: g3P, panel3d: p3P, blit: blitP } = this.programs;
    this.UG3 = {
      panel: this._loc(g3P, 'uPanel'), b3: this._loc(g3P, 'uB3'), b4: this._loc(g3P, 'uB4'),
      envMap: this._loc(g3P, 'uEnvMap'), envEnabled: this._loc(g3P, 'uEnvEnabled'),
      envRot: this._loc(g3P, 'uEnvRot'), envGain: this._loc(g3P, 'uEnvGain'),
      envMaxLod: this._loc(g3P, 'uEnvMaxLod'),
      boardToWorld: this._loc(g3P, 'uBoardToWorld'), camLocal: this._loc(g3P, 'uCamLocal'),
      panelSize: this._loc(g3P, 'uPanelSize'), outerHalf: this._loc(g3P, 'uOuterHalf'),
      cornerR: this._loc(g3P, 'uCornerR'), phys: this._loc(g3P, 'uPhys'), grid: this._loc(g3P, 'uGrid'),
      hdr: this._loc(g3P, 'uHdrScale'), exp: this._loc(g3P, 'uExposure'),
      glass: this._loc(g3P, 'uGlass'), thickness: this._loc(g3P, 'uGlassThickness'),
      rough: this._loc(g3P, 'uGlassRough'), reflect: this._loc(g3P, 'uGlassReflect'),
      dirt: this._loc(g3P, 'uGlassDirt'), daylight: this._loc(g3P, 'uDaylight'),
      daylightTemp: this._loc(g3P, 'uDaylightTemp'), daylightAngle: this._loc(g3P, 'uDaylightAngle'),
      quality: this._loc(g3P, 'uQuality'), backZ: this._loc(g3P, 'uBackZ'),
      baseThickness: this._loc(g3P, 'uBaseThickness'), bevelW: this._loc(g3P, 'uBevelW'),
      model: this._loc(g3P, 'uModel'), viewProj: this._loc(g3P, 'uViewProj'),
    };
    this.UP3 = {
      model: this._loc(p3P, 'uModel'), viewProj: this._loc(p3P, 'uViewProj'),
      panel: this._loc(p3P, 'uPanel'), hdr: this._loc(p3P, 'uHdrScale'), exp: this._loc(p3P, 'uExposure'),
    };
    this.UBLIT = { tex: this._loc(blitP, 'uTex'), phys: this._loc(blitP, 'uPhys') };
  }

  _makeTex(w, h, internal, type, filter) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, type, null);
    return tex;
  }

  _makeStateTex(mods) {
    const gl = this.gl;
    const tex = gl.createTexture();
    this.bindTex(3, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, mods, 1, 0, gl.RGBA, gl.FLOAT, null);
    return tex;
  }

  _uploadModState() {
    if (!this.gl || !this.modStateTex) return;
    this.bindTex(3, this.modStateTex);
    this.gl.texSubImage2D(this.gl.TEXTURE_2D, 0, 0, 0, this.mods, 1, this.gl.RGBA, this.gl.FLOAT, this.modStateArr);
  }

  _makeTarget(w, h) {
    const gl = this.gl;
    const internal = this.useHalf ? gl.RGBA16F : gl.RGBA8;
    const type = this.useHalf ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    const tex = this._makeTex(w, h, internal, type, gl.LINEAR);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }

  _ensureViewT(w, h) {
    if (this.viewT && this.viewT.w === w && this.viewT.h === h) return this.viewT;
    if (this.viewT) {
      this.gl.deleteFramebuffer(this.viewT.fbo);
      this.gl.deleteTexture(this.viewT.tex);
    }
    this.viewT = this._makeTarget(w, h);
    return this.viewT;
  }

  _ensurePanelT(w, h) {
    if (this.panelT && this.panelT.w === w && this.panelT.h === h) return this.panelT;
    if (this.panelT) {
      this.gl.deleteFramebuffer(this.panelT.fbo);
      this.gl.deleteTexture(this.panelT.tex);
    }
    this.panelT = this._makeTarget(w, h);
    return this.panelT;
  }

  bindTex(unit, tex) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  drawFS() {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  /* ================= hardware interface ================= */
  getHardware() {
    return { ...this.HW };
  }

  setHardware(patch) {
    const flags = applyHardwarePatch(this.HW, patch, this.HARDWARE_SPEC);
    if (flags.camToggled) {
      this.camIsp.ae = 1;
      this.camIsp.awb[0] = 1;
      this.camIsp.awb[1] = 1;
      this.camIsp.awb[2] = 1;
    }
    if (this.HW.responseMs > 4) this.kickTrail(0);
    if (flags.scanTouched && this.HW.scanHz <= 0) this.completeScanImmediate();
    if (this.onHardwareChange) this.onHardwareChange(this.getHardware());
    if (this.canvas.width && this.canvas.height) this.renderPipeline();
    return this.getHardware();
  }

  resetHardware() {
    this.setHardware({ ...DEFAULT_HARDWARE });
    this.resetThermalState();
    this.camIsp.ae = 1;
    this.camIsp.awb[0] = 1;
    this.camIsp.awb[1] = 1;
    this.camIsp.awb[2] = 1;
    if (this.gl && this.canvas.width && this.canvas.height) this.renderPipeline();
  }

  get exposureValue() {
    return this.exposure;
  }

  setExposure(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return this.exposure;
    this.exposure = Math.max(MIN_EXPOSURE, Math.min(MAX_EXPOSURE, n));
    if (this.canvas.width && this.canvas.height) this.renderPipeline();
    return this.exposure;
  }

  /* ================= quality tiers ================= */
  /**
   * Select a performance tier: 'low' | 'medium' | 'high' (default 'high').
   * low: DPR cap 1.5 and 1 reflection tap/pixel (skips double-surface ghost env taps).
   * medium: DPR cap 2.5 and full 3-tap reflection. high: DPR cap 3.5 and full 3-tap reflection.
   */
  setQuality(level) {
    const idx = qualityIndex(level);
    if (idx === null) return this.getQuality();
    this._qualityIndex = idx;
    if (this._lastLayout) this.layout(...this._lastLayout);
    else if (this.canvas.width && this.canvas.height) this.renderPipeline();
    return this.getQuality();
  }

  getQuality() {
    return QUALITY_LEVELS[this._qualityIndex ?? 2];
  }

  /* ================= 3D PBR cover-glass mode / orbit ================= */
  _renderAfterCoverChange() {
    if (this.canvas.width && this.canvas.height) this.renderPipeline();
  }

  /** Select cover-glass renderer: '2d' (default) or 'pbr3d' (aliases: 'pbr', '3d'). */
  setCoverMode(mode) {
    const normalized = normalizeCoverMode(mode);
    if (!normalized) return this._coverMode;
    if (normalized !== this._coverMode) {
      this._coverMode = normalized;
      this._renderAfterCoverChange();
    }
    return this._coverMode;
  }

  getCoverMode() {
    return this._coverMode;
  }

  /** Set 3D board orbit angles in degrees (clamped to yaw ±58°, pitch ±36°). */
  setViewOrbit(yawDeg = 0, pitchDeg = 0) {
    const orbit = clampOrbit(yawDeg, pitchDeg);
    if (orbit.yaw !== this._coverYaw || orbit.pitch !== this._coverPitch) {
      this._coverYaw = orbit.yaw;
      this._coverPitch = orbit.pitch;
      this._renderAfterCoverChange();
    }
    return this.getViewOrbit();
  }

  getViewOrbit() {
    return { yaw: this._coverYaw, pitch: this._coverPitch };
  }

  resetView() {
    return this.setViewOrbit(0, 0);
  }

  _orbitPxScale() {
    const canvas = this.canvas;
    const cssW = Number(canvas && canvas.clientWidth) || Number(canvas && canvas.width) || 336;
    return Math.max(0.5, Math.min(2.5, cssW / 336));
  }

  /** Drag-to-orbit: dx/dy in CSS pixels (mouse or touch), only active in pbr3d mode. */
  orbitDrag(dx = 0, dy = 0) {
    if (this._coverMode !== 'pbr3d') return this.getViewOrbit();
    const x = Number.isFinite(Number(dx)) ? Number(dx) : 0;
    const y = Number.isFinite(Number(dy)) ? Number(dy) : 0;
    const scale = this._orbitPxScale();
    return this.setViewOrbit(this._coverYaw + x * 0.22 * scale, this._coverPitch + y * 0.18 * scale);
  }

  /* ================= cover-glass environment map (equirectangular) ================= */
  _initEnvironmentState() {
    const gl = this.gl;
    this._envLoadToken = 0;
    this._envEnabled = false;
    this._envRotationDeg = 0;
    this._envRot = 0;
    this._envGain = 1;
    this._envWidth = 0;
    this._envHeight = 0;
    this._envMaxLod = 8;
    this._envSource = null;
    this._envPlaceholder = gl.createTexture();
    this.bindTex(3, this._envPlaceholder);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    this._envTex = this._envPlaceholder;
  }

  _applyEnvTransform(options = {}) {
    if (options && options.rotation !== undefined) {
      const rot = Number(options.rotation);
      if (Number.isFinite(rot)) {
        this._envRotationDeg = ((rot % 360) + 360) % 360;
        this._envRot = (this._envRotationDeg * Math.PI) / 180;
      }
    }
    if (options && options.gain !== undefined) {
      const gain = Number(options.gain);
      if (Number.isFinite(gain)) this._envGain = Math.max(0, Math.min(16, gain));
    }
  }

  _uploadEnvMap(source) {
    const gl = this.gl;
    if (!gl) throw new Error('LedScreen has been disposed');
    const w = source.naturalWidth || source.videoWidth || source.width || 0;
    const h = source.naturalHeight || source.videoHeight || source.height || 0;
    if (!w || !h) throw new Error('Environment map source has no pixels');
    if (!this._envTex || this._envTex === this._envPlaceholder) this._envTex = gl.createTexture();
    this.bindTex(3, this._envTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } catch (err) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    gl.generateMipmap(gl.TEXTURE_2D);
    this._envEnabled = true;
    this._envSource = source;
    this._envWidth = w;
    this._envHeight = h;
    this._envMaxLod = Math.max(1, Math.log2(Math.max(w, h)));
    if (this.canvas.width && this.canvas.height) this.renderPipeline();
    return this.getEnvironmentMap();
  }

  /**
   * Set the equirectangular cover-glass reflection environment.
   * `source` may be an image URL, an HTMLImageElement, HTMLCanvasElement, ImageBitmap or ImageData;
   * pass null to clear and fall back to the built-in analytic room environment.
   * options: { rotation: degrees around vertical axis, gain: brightness multiplier }.
   * Always returns a Promise resolving to getEnvironmentMap().
   */
  setEnvironmentMap(source, options = {}) {
    this._applyEnvTransform(options);
    const token = ++this._envLoadToken;
    if (!source) return this.clearEnvironmentMap();
    const finish = (src) => {
      if (token !== this._envLoadToken || !this.gl) return this.getEnvironmentMap();
      return this._uploadEnvMap(src);
    };
    if (typeof source === 'string') {
      return new Promise((resolve, reject) => {
        if (typeof Image === 'undefined') {
          reject(new Error('Environment map URL loading requires Image support'));
          return;
        }
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.decoding = 'async';
        img.onload = () => {
          try { resolve(finish(img)); } catch (err) { reject(err); }
        };
        img.onerror = () => reject(new Error('Failed to load environment map: ' + source));
        img.src = source;
      });
    }
    const isHtmlImage = typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement;
    if (isHtmlImage && !source.complete) {
      return new Promise((resolve, reject) => {
        const onload = () => {
          source.removeEventListener('error', onerror);
          try { resolve(finish(source)); } catch (err) { reject(err); }
        };
        const onerror = () => {
          source.removeEventListener('load', onload);
          reject(new Error('Failed to load environment map image'));
        };
        source.addEventListener('load', onload, { once: true });
        source.addEventListener('error', onerror, { once: true });
      });
    }
    if (isHtmlImage && !source.naturalWidth) return Promise.reject(new Error('Failed to load environment map image'));
    try {
      return Promise.resolve(finish(source));
    } catch (err) {
      return Promise.reject(err);
    }
  }

  /** Update rotation (degrees) and/or gain without re-uploading the current map. */
  setEnvironmentMapTransform(options = {}) {
    this._applyEnvTransform(options);
    if (this.canvas.width && this.canvas.height) this.renderPipeline();
    return this.getEnvironmentMap();
  }

  /** Remove the environment map and restore the analytic dark-room/daylight reflections. */
  clearEnvironmentMap() {
    this._envLoadToken++;
    if (this.gl && this._envTex && this._envTex !== this._envPlaceholder) this.gl.deleteTexture(this._envTex);
    this._envEnabled = false;
    this._envSource = null;
    this._envWidth = 0;
    this._envHeight = 0;
    this._envMaxLod = 8;
    this._envTex = this._envPlaceholder;
    if (this.canvas.width && this.canvas.height) this.renderPipeline();
    return Promise.resolve(this.getEnvironmentMap());
  }

  getEnvironmentMap() {
    return {
      enabled: this._envEnabled,
      rotation: this._envRotationDeg,
      gain: this._envGain,
      width: this._envWidth,
      height: this._envHeight,
      maxLod: this._envMaxLod,
    };
  }

  dimDuty() {
    const d = Math.max(0.05, Math.min(1, this.HW.brightness));
    if (this.HW.dimMode === 0) return 1.0;
    if (this.HW.dimMode === 1) return d;
    return Math.pow(d, 0.65);
  }

  /* ================= 3D cover-glass render helpers ================= */
  _ensureCover3dT(w, h) {
    if (this._cover3dT && this._cover3dT.w === w && this._cover3dT.h === h) return this._cover3dT;
    const gl = this.gl;
    if (this._cover3dT) {
      gl.deleteFramebuffer(this._cover3dT.fbo);
      gl.deleteTexture(this._cover3dT.tex);
      if (this._cover3dT.depth) gl.deleteRenderbuffer(this._cover3dT.depth);
    }
    const tex = this._makeTex(w, h, gl.RGBA8, gl.UNSIGNED_BYTE, gl.LINEAR);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    this._cover3dT = { tex, fbo, depth, w, h };
    return this._cover3dT;
  }

  _ensureCover3DGeometry(aspect) {
    const w = PANEL_H * aspect;
    const h = PANEL_H;
    const thick = Math.max(0, Math.min(3, Number(this.HW.glassThickness) || 0));
    const key = w.toFixed(5) + '|' + thick.toFixed(4);
    if (this._coverBuiltKey === key && this._coverGeom) return this._coverGeom;
    const geom = buildCoverGlass3D(w, h, thick);
    const gl = this.gl;
    gl.bindVertexArray(this._coverGlassVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._coverGlassVbo);
    gl.bufferData(gl.ARRAY_BUFFER, geom.vertexData, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._coverGlassIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geom.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(this._coverPanelVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._coverPanelVbo);
    gl.bufferData(gl.ARRAY_BUFFER, geom.panelVertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._coverPanelIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geom.panelIndices, gl.STATIC_DRAW);
    gl.bindVertexArray(this.vao);
    this._coverGeom = geom;
    this._coverBuiltKey = key;
    return geom;
  }

  _renderCover3D(panelT, levels, tw, th) {
    const gl = this.gl;
    const HW = this.HW;
    const geom = this._ensureCover3DGeometry(this.width / this.height);
    const target = this._ensureCover3dT(tw, th);
    const matrices = coverCameraMatrices(geom, this._coverYaw, this._coverPitch, tw, th);
    const { glass3d: g3P, panel3d: p3P } = this.programs;
    const { UG3, UP3 } = this;

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, tw, th);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.frontFace(gl.CW);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(7 / 255, 11 / 255, 22 / 255, 1.0);
    gl.clearDepth(1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    /* Panel backdrop plane at z = 0. */
    gl.useProgram(p3P);
    this.bindTex(0, panelT.tex);
    gl.uniform1i(UP3.panel, 0);
    gl.uniform1f(UP3.hdr, this.HDR_SCALE);
    gl.uniform1f(UP3.exp, this.exposure);
    gl.uniformMatrix4fv(UP3.model, false, matrices.model);
    gl.uniformMatrix4fv(UP3.viewProj, false, matrices.viewProj);
    gl.bindVertexArray(this._coverPanelVao);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);

    /* Glass shell (hidden when glass <= 0.0005, matching Godot visibility rule). */
    const glassK = Math.max(0, Math.min(2, HW.glass));
    if (glassK > 0.0005) {
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.useProgram(g3P);
      this.bindTex(0, panelT.tex);
      this.bindTex(1, levels[2].a.tex);
      this.bindTex(2, levels[3].a.tex);
      this.bindTex(3, this._envTex || this._envPlaceholder);
      gl.uniform1i(UG3.panel, 0);
      gl.uniform1i(UG3.b3, 1);
      gl.uniform1i(UG3.b4, 2);
      gl.uniform1i(UG3.envMap, 3);
      gl.uniform1f(UG3.envEnabled, this._envEnabled ? 1.0 : 0.0);
      gl.uniform1f(UG3.envRot, this._envRot);
      gl.uniform1f(UG3.envGain, this._envGain);
      gl.uniform1f(UG3.envMaxLod, this._envMaxLod);
      gl.uniformMatrix4fv(UG3.model, false, matrices.model);
      gl.uniformMatrix4fv(UG3.viewProj, false, matrices.viewProj);
      gl.uniformMatrix3fv(UG3.boardToWorld, false, matrices.boardToWorld);
      gl.uniform3f(UG3.camLocal, matrices.camLocal[0], matrices.camLocal[1], matrices.camLocal[2]);
      gl.uniform2f(UG3.panelSize, geom.w, geom.h);
      gl.uniform2f(UG3.outerHalf, geom.outerHx, geom.outerHy);
      gl.uniform1f(UG3.cornerR, geom.outerR);
      gl.uniform2f(UG3.phys, tw, th);
      gl.uniform2f(UG3.grid, this.width, this.height);
      gl.uniform1f(UG3.hdr, this.HDR_SCALE);
      gl.uniform1f(UG3.exp, this.exposure);
      gl.uniform1f(UG3.glass, HW.glass);
      gl.uniform1f(UG3.thickness, HW.glassThickness);
      gl.uniform1f(UG3.rough, HW.glassRough);
      gl.uniform1f(UG3.reflect, HW.glassReflect);
      gl.uniform1f(UG3.dirt, HW.glassDirt);
      gl.uniform1f(UG3.daylight, HW.daylight);
      gl.uniform1f(UG3.daylightTemp, HW.daylightTemp);
      gl.uniform1f(UG3.daylightAngle, HW.daylightAngle);
      gl.uniform1f(UG3.quality, this._qualityIndex ?? 2);
      gl.uniform1f(UG3.backZ, BACK_Z);
      gl.uniform1f(UG3.baseThickness, BASE_THICKNESS);
      gl.uniform1f(UG3.bevelW, geom.bevelW);
      gl.depthMask(false);
      gl.bindVertexArray(this._coverGlassVao);
      gl.drawElements(gl.TRIANGLES, geom.indices.length, gl.UNSIGNED_SHORT, 0);
      gl.depthMask(true);
    }

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.frontFace(gl.CCW);
    gl.bindVertexArray(this.vao);
  }

  _blitCover3D(dstFbo) {
    const gl = this.gl;
    const canvas = this.canvas;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.programs.blit);
    gl.bindVertexArray(this.vao);
    this.bindTex(0, this._cover3dT.tex);
    gl.uniform1i(this.UBLIT.tex, 0);
    gl.uniform2f(this.UBLIT.phys, canvas.width, canvas.height);
    this.drawFS();
  }

  /* ================= render pipeline ================= */
  renderPipeline() {
    const gl = this.gl;
    const canvas = this.canvas;
    if (!canvas.width || !canvas.height) return;

    const { emit: emitP, pre: preP, down: downP, blur: blurP, present: presentP, glass: glassP, cam: camP } = this.programs;
    const { UE, UP, UD, UB, UPR, UG, UC } = this;
    const HW = this.HW;
    const levels = this.levels;

    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao);

    const settleEmit = this.forceTailSettle;
    this.forceTailSettle = false;
    let dtEmit = 0.0;
    if (this.emitFrames > 0 && this.lastEmitSimTime >= 0) {
      dtEmit = settleEmit ? 10.0 : Math.min(0.12, Math.max(0.001, this.simTime - this.lastEmitSimTime));
    }

    this.computePowerSag();
    this._uploadModState();

    /* Pass 1: 驱动 IC → 灰阶调制 / 缺陷 / 二维热场 / 电源 / 老化 / 残影 / 响应拖尾 → HDR 发光场 */
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.curEmit.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(emitP);
    this.bindTex(0, this.sceneTex);
    this.bindTex(1, this.burnTex);
    this.bindTex(2, this.prevEmit.tex);
    this.bindTex(3, this.modStateTex);
    gl.uniform1i(UE.scene, 0);
    gl.uniform1i(UE.burn, 1);
    gl.uniform1i(UE.prev, 2);
    gl.uniform1i(UE.modState, 3);
    gl.uniform2f(UE.grid, this.width, this.height);
    gl.uniform1i(UE.modCols, this.modsX);
    gl.uniform2f(UE.heat, Math.max(0, Math.min(1.2, this.heatNow)), Math.max(0, Math.min(1.2, this.railNow)));
    gl.uniform1f(UE.hdr, this.HDR_SCALE);
    const subpixels = 3 * this.width * this.height;
    gl.uniform4f(
      UE.defA,
      HW.deadPixels / subpixels,
      HW.weakPixels / subpixels,
      HW.stuckPixels / subpixels,
      HW.blinkPixels / subpixels,
    );
    gl.uniform4f(
      UE.defB,
      HW.deadRows / this.height,
      HW.deadCols / this.width,
      HW.moduleFail / this.mods,
      HW.deadClusters / this.mods,
    );
    gl.uniform2f(UE.tol, HW.tolerance, HW.lowDrive);
    gl.uniform1f(UE.thermal, HW.thermal);
    gl.uniform1f(UE.driver, HW.driverIC);
    gl.uniform1f(UE.pwm, Math.pow(2, HW.pwmBits) - 1);
    gl.uniform1f(UE.pwmMode, HW.pwmMode);
    gl.uniform1f(UE.burnAmt, 0.62);
    gl.uniform1f(UE.time, this.simTime);
    gl.uniform1f(UE.dim, HW.brightness);
    gl.uniform1f(UE.dimMode, HW.dimMode);
    gl.uniform1f(UE.age, HW.agingHours);
    gl.uniform1f(UE.irDrop, HW.irDrop);
    gl.uniform1f(UE.ripple, HW.ripple);
    gl.uniform1f(UE.resp, HW.responseMs);
    gl.uniform1f(UE.dt, dtEmit);
    this.drawFS();

    /* Pass 2: 高光阈值 + 降采样 width/2 × height/2 */
    gl.bindFramebuffer(gl.FRAMEBUFFER, levels[0].a.fbo);
    gl.viewport(0, 0, levels[0].w, levels[0].h);
    gl.useProgram(preP);
    this.bindTex(0, this.curEmit.tex);
    gl.uniform1i(UP.src, 0);
    gl.uniform1f(UP.thr, 2.0 / this.HDR_SCALE);
    gl.uniform1f(UP.knee, 1.0 / this.HDR_SCALE);
    this.drawFS();

    /* Pass 3: 4 级下采样 + 可分离高斯 PSF */
    for (let i = 0; i < levels.length; i++) {
      const lv = levels[i];
      if (i > 0) {
        const prev = levels[i - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, lv.a.fbo);
        gl.viewport(0, 0, lv.w, lv.h);
        gl.useProgram(downP);
        this.bindTex(0, prev.a.tex);
        gl.uniform1i(UD.src, 0);
        this.drawFS();
      }
      gl.useProgram(blurP);
      gl.uniform1i(UB.src, 0);
      gl.uniform2i(UB.size, lv.w, lv.h);
      /* 横向 */
      this.bindTex(0, lv.a.tex);
      gl.uniform2i(UB.dir, 1, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, lv.b.fbo);
      gl.viewport(0, 0, lv.w, lv.h);
      this.drawFS();
      /* 纵向 */
      this.bindTex(0, lv.b.tex);
      gl.uniform2i(UB.dir, 0, 1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, lv.a.fbo);
      this.drawFS();
    }

    /* Pass 4: 灯珠物理成像 + 装配/Mura + Bloom 合成 → 纯面板线性 HDR（panelT） */
    const panelT = this._ensurePanelT(canvas.width, canvas.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, panelT.fbo);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(presentP);
    this.bindTex(0, this.curEmit.tex);
    this.bindTex(1, levels[0].a.tex);
    this.bindTex(2, levels[1].a.tex);
    this.bindTex(3, levels[2].a.tex);
    this.bindTex(4, levels[3].a.tex);
    gl.uniform1i(UPR.emit, 0);
    gl.uniform1i(UPR.b1, 1);
    gl.uniform1i(UPR.b2, 2);
    gl.uniform1i(UPR.b3, 3);
    gl.uniform1i(UPR.b4, 4);
    gl.uniform2f(UPR.phys, canvas.width, canvas.height);
    gl.uniform2f(UPR.grid, this.width, this.height);
    gl.uniform1f(UPR.hdr, this.HDR_SCALE);
    gl.uniform1f(UPR.amb, 0.55);
    gl.uniform1f(UPR.bloom, HW.bloom);
    gl.uniform1f(UPR.ghost, HW.ghosting);
    gl.uniform1f(UPR.seam, HW.seam);
    gl.uniform1f(UPR.view, HW.viewAngle);
    gl.uniform1f(UPR.tol, HW.tolerance);
    gl.uniform1f(UPR.assembly, HW.assembly);
    gl.uniform1f(UPR.mura, HW.mura);
    const glassK = Math.max(0, Math.min(2, HW.glass));
    const glassThick = Math.max(0, Math.min(3, HW.glassThickness));
    gl.uniform1f(UPR.parallax, 0.45 * glassK * glassThick);
    this.drawFS();

    /* Pass 5: 独立盖板玻璃层（2D 解析玻璃 或 3D PBR 盖板 → 曝光/色调映射） */
    const useCam = HW.camera > 0.5 && HW.cameraStrength > 0.01;
    let dstFbo = null;
    if (useCam) dstFbo = this._ensureViewT(canvas.width, canvas.height).fbo;
    if (this._coverMode === 'pbr3d') {
      const scale = COVER3D_RENDER_SCALE[this._qualityIndex ?? 2];
      const tw = Math.max(1, Math.round(canvas.width * scale));
      const th = Math.max(1, Math.round(canvas.height * scale));
      this._renderCover3D(panelT, levels, tw, th);
      this._blitCover3D(dstFbo);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(glassP);
      this.bindTex(0, panelT.tex);
      this.bindTex(1, levels[2].a.tex);
      this.bindTex(2, levels[3].a.tex);
      this.bindTex(3, this._envTex || this._envPlaceholder);
      gl.uniform1i(UG.panel, 0);
      gl.uniform1i(UG.b3, 1);
      gl.uniform1i(UG.b4, 2);
      gl.uniform1i(UG.envMap, 3);
      gl.uniform1f(UG.envEnabled, this._envEnabled ? 1.0 : 0.0);
      gl.uniform1f(UG.envRot, this._envRot);
      gl.uniform1f(UG.envGain, this._envGain);
      gl.uniform1f(UG.envMaxLod, this._envMaxLod);
      gl.uniform2f(UG.phys, canvas.width, canvas.height);
      gl.uniform2f(UG.grid, this.width, this.height);
      gl.uniform1f(UG.hdr, this.HDR_SCALE);
      gl.uniform1f(UG.exp, this.exposure);
      gl.uniform1f(UG.glass, HW.glass);
      gl.uniform1f(UG.thickness, HW.glassThickness);
      gl.uniform1f(UG.rough, HW.glassRough);
      gl.uniform1f(UG.reflect, HW.glassReflect);
      gl.uniform1f(UG.dirt, HW.glassDirt);
      gl.uniform1f(UG.daylight, HW.daylight);
      gl.uniform1f(UG.daylightTemp, HW.daylightTemp);
      gl.uniform1f(UG.daylightAngle, HW.daylightAngle);
      gl.uniform1f(UG.cam, useCam ? HW.cameraStrength : 0.0);
      this.drawFS();
    }

    /* Pass 6（可选）: 拍屏模式 + 相机 ISP */
    if (useCam) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(camP);
      this.bindTex(0, this.viewT.tex);
      gl.uniform1i(UC.view, 0);
      gl.uniform2f(UC.phys, canvas.width, canvas.height);
      gl.uniform1f(UC.time, this.simTime);
      gl.uniform1f(UC.cam, HW.cameraStrength);
      gl.uniform1f(UC.pwmFreq, HW.pwmFreq);
      gl.uniform1f(UC.duty, this.dimDuty());
      gl.uniform1f(UC.isp, HW.isp);
      gl.uniform1f(UC.ripple, HW.ripple);
      gl.uniform1f(UC.ae, this.camIsp.ae);
      gl.uniform3f(UC.awb, this.camIsp.awb[0], this.camIsp.awb[1], this.camIsp.awb[2]);
      this.drawFS();
    }
    this.bindTex(0, this.sceneTex);
    this.bindTex(1, this.burnTex);

    /* 交换发光缓冲：当前输出成为下一帧的拖尾历史 */
    const swapTmp = this.curEmit;
    this.curEmit = this.prevEmit;
    this.prevEmit = swapTmp;
    this.emitFrames++;
    this.lastEmitSimTime = this.simTime;
  }

  /* ================= simulation state ================= */
  uploadShown() {
    const gl = this.gl;
    this.bindTex(0, this.sceneTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.width, this.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.shownBuf);
  }

  uploadBurn() {
    const gl = this.gl;
    const pixels = this.width * this.height;
    for (let i = 0; i < pixels; i++) {
      const k = i * 3;
      const j = i * 4;
      this.burnTexData[j] = clamp8(this.burnBuf[k] * 255);
      this.burnTexData[j + 1] = clamp8(this.burnBuf[k + 1] * 255);
      this.burnTexData[j + 2] = clamp8(this.burnBuf[k + 2] * 255);
      this.burnTexData[j + 3] = 255;
    }
    this.bindTex(1, this.burnTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.width, this.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.burnTexData);
    this.bindTex(0, this.sceneTex);
  }

  kickTrail(ms) {
    if (this.HW.responseMs > 4) {
      const now = performance.now();
      const extra = ms || 0;
      this.trailHighUntil = Math.max(this.trailHighUntil, now + 140 + this.HW.responseMs * 4 + extra);
      this.trailUntil = Math.max(this.trailUntil, now + 160 + this.HW.responseMs * 12 + extra);
      this.trailSettle = true;
    }
  }

  resetThermalState() {
    this.modLoad.fill(0);
    this.modHeat.fill(0);
    this.modSag.fill(0);
    this.modAge.fill(0);
    this.modStateArr.fill(0);
    this.heatNow = 0;
    this.railNow = 0;
    this.lastLoad = 0;
    this.loadTarget = 0;
    this.renderedModHeat.fill(-1);
    this.renderedRail = -1;
    this.emitFrames = 0;
    this.lastEmitSimTime = -1;
    this.trailUntil = 0;
    this.trailHighUntil = 0;
    this.trailSettle = false;
    this.forceTailSettle = false;
  }

  clearBurnIn() {
    this.burnBuf.fill(0);
    this.burnTexData.fill(0);
    const pixels = this.width * this.height;
    for (let i = 0; i < pixels; i++) this.burnTexData[i * 4 + 3] = 255;
    this.burnAccum = 0;
    this.burnDirty = false;
    this.modAge.fill(0);
    this.kickTrail(0);
    if (this.gl) {
      this.uploadBurn();
      if (this.canvas.width && this.canvas.height) this.renderPipeline();
    }
  }

  completeScanImmediate() {
    if (!this.gl) return;
    this.pendingBuf.set(this.sceneBuf);
    this.shownBuf.set(this.pendingBuf);
    this.uploadShown();
    this.scanActive = false;
    this.scanRevealed = false;
    this.firstFrame = false;
  }

  /* 行扫描 + 行驱动传播延迟：扫描线经过的像素才切到新帧；右侧列按 driverDelay 滞后（斜切） */
  composeScan(now) {
    if (!this.scanActive || !this.gl) return false;
    const hz = Math.max(1, this.HW.scanHz);
    const elapsed = Math.max(0, now - this.scanStartAt);
    const delta = elapsed / (1000 / hz);
    if (this.scanRevealed || delta >= 1) {
      this.shownBuf.set(this.pendingBuf);
      this.uploadShown();
      this.scanActive = false;
      return true;
    }
    if (delta <= 0) return false;
    const skewRows = Math.max(0, Math.min(2, this.HW.driverDelay)) * 3.0;
    const w = this.width;
    const h = this.height;
    let changed = false;
    for (let y = 0; y < h; y++) {
      const rowBase = y * w * 4;
      const yFrac = y / h;
      for (let x = 0; x < w; x++) {
        const pos = yFrac - (skewRows * x) / (w * h);
        let d = (pos - this.scanChangePhase) % 1;
        if (d < 0) d += 1;
        if (d <= delta) {
          const j = rowBase + x * 4;
          this.shownBuf[j] = this.pendingBuf[j];
          this.shownBuf[j + 1] = this.pendingBuf[j + 1];
          this.shownBuf[j + 2] = this.pendingBuf[j + 2];
          this.shownBuf[j + 3] = this.pendingBuf[j + 3];
          changed = true;
        }
      }
    }
    if (!changed) return false;
    this.uploadShown();
    return true;
  }

  scheduleScan(now) {
    this.pendingBuf.set(this.sceneBuf);
    this.kickTrail(0);
    if (this.firstFrame || this.HW.scanHz <= 0) {
      this.shownBuf.set(this.pendingBuf);
      this.uploadShown();
      this.scanActive = false;
      this.scanRevealed = true;
      this.firstFrame = false;
      this.renderedModHeat.set(this.modHeat);
      this.renderedRail = this.railNow;
      this.lastRender = now;
      this.burnDirty = false;
      this.renderPipeline();
      return true;
    }
    /* 连续动画（如视频每 30fps 向虚拟画布绘制）不能每来一帧就重置扫描起点，
       否则扫描线相位一直追不上新帧，画面会卡在启动时的第一帧。扫描进行中只更新 pendingBuf，
       让当前这轮行扫描按原相位走完，下一帧再开新一轮。 */
    if (!this.scanActive) {
      this.scanActive = true;
      this.scanRevealed = false;
      this.scanChangePhase = ((now / 1000) * this.HW.scanHz) % 1;
      this.scanStartAt = now;
    }
    this.composeScan(now);
    /* 新内容在下一次 rAF 起逐像素行揭露；先不在事件回调里阻塞整帧 */
    return false;
  }

  updateThermal(dt) {
    if (dt <= 0) return;
    const tauH = Math.max(0.2, this.HW.heatTau);
    const kTherm = Math.max(0, Math.min(2, this.HW.thermal));
    const aHeat = 1 - Math.exp(-dt / tauH);
    const aDiff = 1 - Math.exp(-dt / Math.max(0.08, tauH * 0.16));
    /* 每个 32×32 模组各自的发热 RC */
    const mods = this.mods;
    const modsX = this.modsX;
    const modsY = this.modsY;
    for (let i = 0; i < mods; i++) {
      const target = Math.max(0, Math.min(1.2, this.modLoad[i] * kTherm));
      this.modHeat[i] += (target - this.modHeat[i]) * aHeat;
    }
    /* 二维热扩散：四邻域耦合 + 边缘模组额外散热 */
    this.modTmp.set(this.modHeat);
    for (let by = 0; by < modsY; by++) {
      for (let bx = 0; bx < modsX; bx++) {
        const i = by * modsX + bx;
        let sum = 0;
        let n = 0;
        if (bx > 0) { sum += this.modTmp[i - 1]; n++; }
        if (bx < modsX - 1) { sum += this.modTmp[i + 1]; n++; }
        if (by > 0) { sum += this.modTmp[i - modsX]; n++; }
        if (by < modsY - 1) { sum += this.modTmp[i + modsX]; n++; }
        const avgN = n ? sum / n : this.modTmp[i];
        let nh = this.modTmp[i] + (avgN - this.modTmp[i]) * aDiff;
        if (bx === 0 || bx === modsX - 1 || by === 0 || by === modsY - 1) nh -= nh * aDiff * 0.015;
        this.modHeat[i] = Math.max(0, Math.min(1.3, nh));
      }
    }
    /* 热点加速老化：热区模组累积更多小时数（默认关闭加速；开启后用于演示热点处偏暖变暗） */
    for (let i = 0; i < mods; i++) {
      const nt = this.modHeat[i] / 1.2 + 0.18 * Math.min(1.2, this.railNow);
      if (this.HW.hotAge > 0.001 && nt > 0.03) {
        this.modAge[i] = Math.min(2.0e6, this.modAge[i] + dt * 110 * this.HW.hotAge * Math.pow(nt, 1.4) * kTherm);
      }
    }
    /* 电源轨瞬态：全屏总负载 RC */
    this.railNow += (this.loadTarget - this.railNow) * (1 - Math.exp(-dt / 0.14));
    if (this.railNow < 0) this.railNow = 0;
    let hs = 0;
    for (let i = 0; i < mods; i++) hs += this.modHeat[i];
    this.heatNow = hs / mods;
  }

  updateCamIsp(dt) {
    if (!(this.HW.camera > 0.5 && this.HW.cameraStrength > 0.01) || this.HW.isp <= 0.001) return;
    if (dt <= 0) return;
    const lum = Math.max(0.002, 0.2126 * this.avgR + 0.7152 * this.avgG + 0.0722 * this.avgB);
    const lumDisp = Math.max(0.015, lum * Math.max(0.12, this.HW.brightness));
    const targetAE = Math.max(0.80, Math.min(1.45, 0.24 / lumDisp));
    this.camIsp.ae += (targetAE - this.camIsp.ae) * (1 - Math.exp(-dt / 0.55));
    const mr = (this.avgR + this.avgG + this.avgB) / 3 + 1e-4;
    const targetR = Math.max(0.82, Math.min(1.22, Math.pow(mr / (this.avgR + 1e-4), 0.42)));
    const targetB = Math.max(0.82, Math.min(1.22, Math.pow(mr / (this.avgB + 1e-4), 0.42)));
    const kWB = 1 - Math.exp(-dt / 1.1);
    this.camIsp.awb[0] += (targetR - this.camIsp.awb[0]) * kWB;
    this.camIsp.awb[1] = 1;
    this.camIsp.awb[2] += (targetB - this.camIsp.awb[2]) * kWB;
  }

  updateBurn(dt) {
    if (this.HW.burnIn <= 0.001) { this.burnAccum = 0; return; }
    this.burnAccum += dt;
    if (this.burnAccum < 0.09) return;
    const step = Math.min(0.5, this.burnAccum);
    this.burnAccum = 0;
    const rate = 0.055 * this.HW.burnIn * step;
    let changed = false;
    const pixels = this.width * this.height;
    for (let i = 0; i < pixels; i++) {
      const j = i * 4;
      const k = i * 3;
      const r = this.LIN_LUT[this.sceneBuf[j]] * rate;
      const g = this.LIN_LUT[this.sceneBuf[j + 1]] * rate;
      const b = this.LIN_LUT[this.sceneBuf[j + 2]] * rate;
      if (r > 0.00002 && this.burnBuf[k] < 1) { this.burnBuf[k] = Math.min(1, this.burnBuf[k] + r); changed = true; }
      if (g > 0.00002 && this.burnBuf[k + 1] < 1) { this.burnBuf[k + 1] = Math.min(1, this.burnBuf[k + 1] + g); changed = true; }
      if (b > 0.00002 && this.burnBuf[k + 2] < 1) { this.burnBuf[k + 2] = Math.min(1, this.burnBuf[k + 2] + b); changed = true; }
    }
    if (changed) {
      this.uploadBurn();
      this.burnDirty = true;
      this.kickTrail(120);
    }
  }

  /* 场景线性亮度 / 颜色统计：全局平均 + 每 32×32 模组负载（底部模组编号 0..mods-1） */
  computeLoad() {
    this.modLoad.fill(0);
    let sum = 0;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    const data = this.sceneBuf;
    const w = this.width;
    const h = this.height;
    const modsX = this.modsX;
    const modsY = this.modsY;
    for (let y = 0; y < h; y++) {
      const by = modsY - 1 - Math.floor(y / MODULE_SIZE);
      const mRow = by * modsX;
      const rowBase = y * w;
      for (let x = 0; x < w; x++) {
        const j = (rowBase + x) * 4;
        const r = this.LIN_LUT[data[j]];
        const g = this.LIN_LUT[data[j + 1]];
        const b = this.LIN_LUT[data[j + 2]];
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        sum += l;
        sr += r;
        sg += g;
        sb += b;
        this.modLoad[mRow + Math.floor(x / MODULE_SIZE)] += l;
      }
    }
    const n = w * h;
    this.avgR = sr / n;
    this.avgG = sg / n;
    this.avgB = sb / n;
    for (let i = 0; i < this.mods; i++) {
      this.modLoad[i] = Math.max(0, Math.min(1.2, (this.modLoad[i] / 1024) * 2.2));
    }
    return Math.max(0, Math.min(1.2, (sum / n) * 2.2));
  }

  /* 供电分配网络：顶部汇流排进线；列向电流叠加 + 横向母线电阻 → 每模组 IR 压降，写入 modSag / modStateArr */
  computePowerSag() {
    const modsX = this.modsX;
    const modsY = this.modsY;
    const colTotal = new Float32Array(modsX);
    for (let by = 0; by < modsY; by++) {
      for (let bx = 0; bx < modsX; bx++) colTotal[bx] += this.modLoad[by * modsX + bx];
    }
    const centerX = (modsX - 1) / 2;
    for (let bx = 0; bx < modsX; bx++) {
      const dist = Math.abs(bx - centerX);
      let above = 0;
      for (let by = modsY - 1; by >= 0; by--) {
        const i = by * modsX + bx;
        const own = this.modLoad[i];
        const vert = 0.07 * (above + 0.5 * own) * (1 + 0.15 * this.modHeat[i]);
        const horiz = 0.09 * colTotal[bx] * dist;
        this.modSag[i] = Math.max(0, Math.min(2.4, vert + horiz));
        above += own;
        const k = i * 4;
        this.modStateArr[k] = Math.max(0, Math.min(1.3, this.modHeat[i]));
        this.modStateArr[k + 1] = this.modSag[i];
        this.modStateArr[k + 2] = this.modAge[i];
        this.modStateArr[k + 3] = 1;
      }
    }
  }

  /* ================= content / frame lifecycle ================= */
  get sceneData() {
    return this.sceneBuf;
  }

  resetEmitHistory() {
    this.emitFrames = 0;
    this.lastEmitSimTime = -1;
  }

  /**
   * Upload whatever was drawn into `sceneData` as the newest frame, run the row scan
   * scheduler and return true when the frame was presented immediately.
   */
  presentScene(now = performance.now()) {
    this.loadTarget = this.computeLoad();
    this.lastLoad = this.loadTarget;
    return this.scheduleScan(typeof now === 'number' ? now : performance.now());
  }

  /**
   * External frame input: copy a WIDTH×HEIGHT RGBA buffer into the driver buffer and
   * present it through the normal row-scan / upload path.
   */
  submitFrame(rgba, now = performance.now()) {
    const expected = this.width * this.height * 4;
    if (!rgba || typeof rgba.length !== 'number' || rgba.length !== expected) {
      throw new RangeError(`submitFrame expects ${expected} RGBA bytes (${this.width}×${this.height}×4)`);
    }
    if (rgba !== this.sceneBuf) this.sceneBuf.set(rgba);
    return this.presentScene(now);
  }

  /** Advance the continuous physical simulation by `dt` seconds. */
  advance(dt) {
    if (!(dt > 0)) return;
    this.simTime += dt;
    this.updateThermal(dt);
    this.updateCamIsp(dt);
    this.updateBurn(dt);
  }

  maxThermalDiff() {
    let d = 0;
    for (let i = 0; i < this.mods; i++) {
      const x = Math.abs(this.modHeat[i] - this.renderedModHeat[i]);
      if (x > d) d = x;
    }
    return d;
  }

  renderNow(now) {
    this.renderedModHeat.set(this.modHeat);
    this.renderedRail = this.railNow;
    this.lastRender = now;
    this.burnDirty = false;
    this.renderPipeline();
  }

  /**
   * Decide whether this animation frame needs a WebGL pass (scan line, BCM/PWM,
   * camera ISP, blinking defects, thermal drift, ripple, burn-in, response tail).
   */
  maybeRender(now, force = false) {
    if (!this.gl || !this.canvas.width || !this.canvas.height) return false;
    let scanUploaded = false;
    if (this.scanActive) scanUploaded = this.composeScan(now);

    let fps = 0;
    if (this.scanActive) fps = Math.max(fps, 28);
    if (this.HW.pwmMode === 1) fps = Math.max(fps, 18);
    else if (this.HW.pwmMode === 2) fps = Math.max(fps, 12);
    if (this.HW.camera > 0.5 && this.HW.cameraStrength > 0.01) fps = Math.max(fps, 24);
    if (this.HW.blinkPixels > 0) fps = Math.max(fps, 12);
    if (this.HW.thermal > 0.001 && (this.maxThermalDiff() > 0.0015 || Math.abs(this.railNow - this.renderedRail) > 0.002)) {
      fps = Math.max(fps, 10);
    }
    if (this.HW.hotAge > 0.001 && this.HW.thermal > 0.001) fps = Math.max(fps, 2);
    if (this.HW.ripple > 0.001) fps = Math.max(fps, 8);
    if (this.burnDirty) fps = Math.max(fps, 8);

    let settleNow = false;
    if (this.HW.responseMs > 4) {
      if (now < this.trailHighUntil) fps = Math.max(fps, 20);
      else if (now < this.trailUntil) fps = Math.max(fps, 10);
      else if (this.trailSettle) {
        settleNow = true;
        this.trailSettle = false;
      }
    }

    const due = !this.lastRender || (now - this.lastRender) >= (1000 / Math.max(1, fps) - 1.5);
    if (force || scanUploaded || settleNow || (fps > 0 && due)) {
      if (settleNow) this.forceTailSettle = true;
      this.renderNow(now);
      return true;
    }
    return false;
  }

  /** Fit the logical panel aspect ratio into a viewport and resize the backing store. */
  layout(viewportW = window.innerWidth, viewportH = window.innerHeight, dpr = window.devicePixelRatio || 1) {
    const canvas = this.canvas;
    this._lastLayout = [viewportW, viewportH, dpr];
    const aspect = this.width / this.height;
    const fit = Math.min(viewportW / this.width, viewportH / this.height);
    const cssW = Math.max(this.width, Math.floor(this.width * fit));
    const cssH = Math.max(this.height, Math.round(cssW / aspect));
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    const dprClamped = Math.min(dpr || 1, QUALITY_DPR_CAP[this._qualityIndex ?? 2]);
    let bw = Math.max(MIN_BACKING_WIDTH, Math.round(cssW * dprClamped));
    let bh = Math.max(1, Math.round(bw / aspect));
    if (bw > MAX_BACKING_WIDTH) {
      bw = MAX_BACKING_WIDTH;
      bh = Math.max(1, Math.round(bw / aspect));
    }
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    this.renderPipeline();
  }

  getState() {
    const canvas = this.canvas;
    return {
      load: this.lastLoad,
      loadTarget: this.loadTarget,
      heat: +this.heatNow.toFixed(4),
      rail: +this.railNow.toFixed(4),
      scanActive: this.scanActive,
      camera: this.HW.camera > 0.5,
      simTime: +this.simTime.toFixed(2),
      halfFloat: this.useHalf,
      hdrScale: this.HDR_SCALE,
      size: [canvas.width, canvas.height],
      resolution: [this.width, this.height],
      modules: [this.modsX, this.modsY],
      cellPx: canvas.width / this.width,
      modHeat: Array.from(this.modHeat, (v) => +v.toFixed(4)),
      modSag: Array.from(this.modSag, (v) => +v.toFixed(3)),
      modAge: Array.from(this.modAge, (v) => Math.round(v)),
      camAE: +this.camIsp.ae.toFixed(3),
      camAWB: this.camIsp.awb.map((v) => +v.toFixed(3)),
      emitFrames: this.emitFrames,
      trailUntil: +this.trailUntil.toFixed(0),
      coverMode: this._coverMode,
      viewOrbit: this.getViewOrbit(),
      hardware: this.getHardware(),
    };
  }

  dispose() {
    const gl = this.gl;
    if (!gl) return;
    this._envLoadToken++;
    this._deleteRenderResources();
    if (this._envTex && this._envTex !== this._envPlaceholder) gl.deleteTexture(this._envTex);
    if (this._envPlaceholder) gl.deleteTexture(this._envPlaceholder);
    this._envTex = this._envPlaceholder = null;
    for (const program of Object.values(this.programs)) gl.deleteProgram(program);
    gl.deleteVertexArray(this.vao);
    this.gl = null;
  }
}