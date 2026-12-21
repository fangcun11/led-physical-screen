/**
 * 3D PBR cover-glass geometry + camera math (JS/WebGL2 port of Godot LedGlassPBR3D).
 *
 * Board-local frame: +X right, +Y up, +Z toward the viewer.
 * Panel plane sits at z = 0; the glass shell encloses it with a slim flat face,
 * narrow curved rim, tangent-continuous roundover and dark side band.
 */

export const PANEL_H = 2.0;
export const FOV_DEG = 24.0;
export const CAMERA_FIT = 1.025;
export const CAMERA_NEAR = 0.05;
export const CAMERA_FAR = 50.0;
export const BACK_Z = 0.010;
export const BASE_THICKNESS = 0.026;
export const MARGIN_RATIO = 0.010;
export const BEVEL_RATIO = 0.012;
export const CORNER_RATIO = 0.018;
export const MAX_BEVEL_DROP_FRAC = 0.72;
export const FACE_TILT_TARGET = 0.42;
export const CURVE_BAND_RATIO = 0.30;
export const CURVE_BAND_MAX_CORNER = 0.75;
export const BEVEL_SEGS = 8;
export const CORNER_SEGS = 10;
export const EDGE_V_SEGS = 8;
export const EDGE_H_SEGS = 4;
export const MAX_YAW = 58.0;
export const MAX_PITCH = 36.0;

/** 3D viewport render scale for low / medium / high quality tiers (mirrors Godot). */
export const COVER3D_RENDER_SCALE = Object.freeze([0.85, 1.0, 1.25]);

/** Normalise cover mode input; invalid values return null. */
export function normalizeCoverMode(mode) {
  if (typeof mode !== 'string') return null;
  const v = mode.trim().toLowerCase();
  if (v === 'pbr3d' || v === 'pbr' || v === '3d') return 'pbr3d';
  if (v === '2d') return '2d';
  return null;
}

export function clampOrbit(yawDeg, pitchDeg) {
  const yaw = Number.isFinite(Number(yawDeg)) ? Number(yawDeg) : 0;
  const pitch = Number.isFinite(Number(pitchDeg)) ? Number(pitchDeg) : 0;
  return {
    yaw: Math.max(-MAX_YAW, Math.min(MAX_YAW, yaw)),
    pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch)),
  };
}

function roundedRectOutline(hx, hy, r) {
  const pts = [];
  const rr = Math.max(0.0005, Math.min(r, Math.min(hx, hy) - 0.0001));
  const cx = hx - rr;
  const cy = hy - rr;
  // Right edge (bottom -> top)
  for (let i = 0; i < EDGE_V_SEGS; i++) {
    const t = i / EDGE_V_SEGS;
    pts.push([hx, -cy + 2 * cy * t]);
  }
  // Top-right corner arc
  for (let i = 0; i < CORNER_SEGS; i++) {
    const a = (i / CORNER_SEGS) * Math.PI * 0.5;
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
  }
  // Top edge (right -> left)
  for (let i = 0; i < EDGE_H_SEGS; i++) {
    const t = i / EDGE_H_SEGS;
    pts.push([cx - 2 * cx * t, hy]);
  }
  // Top-left corner arc
  for (let i = 0; i < CORNER_SEGS; i++) {
    const a = Math.PI * 0.5 + (i / CORNER_SEGS) * Math.PI * 0.5;
    pts.push([-cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
  }
  // Left edge (top -> bottom)
  for (let i = 0; i < EDGE_V_SEGS; i++) {
    const t = i / EDGE_V_SEGS;
    pts.push([-hx, cy - 2 * cy * t]);
  }
  // Bottom-left corner arc
  for (let i = 0; i < CORNER_SEGS; i++) {
    const a = Math.PI + (i / CORNER_SEGS) * Math.PI * 0.5;
    pts.push([-cx + rr * Math.cos(a), -cy + rr * Math.sin(a)]);
  }
  // Bottom edge (left -> right)
  for (let i = 0; i < EDGE_H_SEGS; i++) {
    const t = i / EDGE_H_SEGS;
    pts.push([-cx + 2 * cx * t, -hy]);
  }
  // Bottom-right corner arc
  for (let i = 0; i < CORNER_SEGS; i++) {
    const a = Math.PI * 1.5 + (i / CORNER_SEGS) * Math.PI * 0.5;
    pts.push([cx + rr * Math.cos(a), -cy + rr * Math.sin(a)]);
  }
  return pts;
}

function computeRingNormals(rings) {
  const nr = rings.length;
  if (nr === 0) return [];
  const n = rings[0].length;
  const result = [];
  for (let r = 0; r < nr; r++) {
    const rPrev = rings[Math.max(r - 1, 0)];
    const rNext = rings[Math.min(r + 1, nr - 1)];
    const ring = rings[r];
    const normals = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = rNext[i];
      const b = rPrev[i];
      const dux = a[0] - b[0];
      const duy = a[1] - b[1];
      const duz = a[2] - b[2];
      const c = ring[(i + 1) % n];
      const d = ring[(i - 1 + n) % n];
      const dvx = c[0] - d[0];
      const dvy = c[1] - d[1];
      const dvz = c[2] - d[2];
      let nx = duy * dvz - duz * dvy;
      let ny = duz * dvx - dux * dvz;
      let nz = dux * dvy - duy * dvx;
      const len2 = nx * nx + ny * ny + nz * nz;
      if (len2 < 1e-12) {
        nx = 0; ny = 0; nz = 1;
      } else {
        const inv = 1 / Math.sqrt(len2);
        nx *= inv; ny *= inv; nz *= inv;
      }
      normals[i] = [nx, ny, nz];
    }
    result.push(normals);
  }
  return result;
}

/**
 * Build the slim LED-style 3D cover-glass mesh (same algorithm as Godot `_rebuild_geometry`).
 * Returns interleaved positions+normals (stride 6 floats) and indices for:
 *   [0] seamless shell (flat face + curved rim + roundover + dark side band)
 *   [1] back face fan
 *   [2] front centre fan
 * plus panel backdrop quad geometry.
 */
export function buildCoverGlass3D(w, h, thickParam) {
  const thick = Number.isFinite(Number(thickParam)) ? Math.max(0, Math.min(3, Number(thickParam))) : 1.0;
  const thickScale = Math.max(thick, 0.15);
  const margin = MARGIN_RATIO * w;
  const outerHx = w * 0.5 + margin;
  const outerHy = h * 0.5 + margin;
  const outerR = Math.min(CORNER_RATIO * w, Math.min(outerHx, outerHy) * 0.25);
  const slabT = BASE_THICKNESS * w * thickScale;
  const zBack = BACK_Z * w;
  const zBoundary = zBack + slabT;

  const phi0 = Math.atan(FACE_TILT_TARGET);
  const arcSpan = Math.cos(phi0) / Math.max(1.0 - Math.sin(phi0), 0.001);
  let bevelW = Math.min(BEVEL_RATIO * w, (slabT * MAX_BEVEL_DROP_FRAC) / Math.max(arcSpan, 0.001));
  bevelW = Math.max(bevelW, 0.0015 * w);
  const faceHx = outerHx - bevelW;
  const faceHy = outerHy - bevelW;
  const arcR = bevelW / Math.max(1.0 - Math.sin(phi0), 0.001);
  const arcDrop = arcR * Math.cos(phi0);
  const rimZ = zBoundary - arcDrop;

  const band = Math.min(CURVE_BAND_RATIO * Math.min(faceHx, faceHy), outerR * CURVE_BAND_MAX_CORNER);
  const sagTotal = FACE_TILT_TARGET * band * 0.5;
  const innerHx = faceHx - band;
  const innerHy = faceHy - band;
  const faceOutline = roundedRectOutline(innerHx, innerHy, outerR);
  const n = faceOutline.length;
  const rings = [];

  for (const s of [0.14, 0.32, 0.52, 0.70, 0.84, 0.94, 1.0]) {
    const ring = new Array(n);
    for (let i = 0; i < n; i++) {
      ring[i] = [faceOutline[i][0] * s, faceOutline[i][1] * s, zBoundary + sagTotal];
    }
    rings.push(ring);
  }
  for (const u of [0.85, 0.65, 0.42, 0.20, 0.07, 0.0]) {
    const d = band * u;
    const outline = roundedRectOutline(faceHx - d, faceHy - d, outerR);
    const z = zBoundary + sagTotal * (2.0 * u - u * u);
    const ring = new Array(n);
    for (let i = 0; i < n; i++) ring[i] = [outline[i][0], outline[i][1], z];
    rings.push(ring);
  }
  for (let k = 1; k <= BEVEL_SEGS; k++) {
    const phi = phi0 + (Math.PI * 0.5 - phi0) * (k / BEVEL_SEGS);
    const inset = bevelW - arcR * (Math.sin(phi) - Math.sin(phi0));
    const z = zBoundary - arcR * (Math.cos(phi0) - Math.cos(phi));
    const outline = roundedRectOutline(outerHx - inset, outerHy - inset, outerR);
    const ring = new Array(n);
    for (let i = 0; i < n; i++) ring[i] = [outline[i][0], outline[i][1], z];
    rings.push(ring);
  }
  const outerOutline = roundedRectOutline(outerHx, outerHy, outerR);
  for (const frac of [0.5, 0.0]) {
    const z = zBack + (rimZ - zBack) * frac;
    const ring = new Array(n);
    for (let i = 0; i < n; i++) ring[i] = [outerOutline[i][0], outerOutline[i][1], z];
    rings.push(ring);
  }

  const mainNormals = computeRingNormals(rings);
  const nr = rings.length;

  /* Interleave shell + back fan + front fan into one VBO/IBO (all under 65k vertices). */
  const verts = [];
  const inds = [];

  const shellBase = 0;
  const shellVertCount = nr * n;
  for (let r = 0; r < nr; r++) {
    for (let i = 0; i < n; i++) {
      verts.push(...rings[r][i], ...mainNormals[r][i]);
    }
  }
  for (let r = 0; r < nr - 1; r++) {
    const baseA = shellBase + r * n;
    const baseB = shellBase + (r + 1) * n;
    for (let i = 0; i < n; i++) {
      const i1 = (i + 1) % n;
      const a = baseA + i;
      const b = baseA + i1;
      const c = baseB + i1;
      const d = baseB + i;
      // Godot winding (clockwise front faces); renderer uses gl.frontFace(gl.CW).
      inds.push(a, b, c, a, c, d);
    }
  }
  const shellTriCount = (nr - 1) * n * 2;

  const backBase = shellVertCount;
  verts.push(0, 0, zBack, 0, 0, -1);
  for (let i = 0; i < n; i++) verts.push(outerOutline[i][0], outerOutline[i][1], zBack, 0, 0, -1);
  for (let i = 0; i < n; i++) {
    const i0 = backBase + 1 + i;
    const i1 = backBase + 1 + ((i + 1) % n);
    inds.push(backBase, i0, i1);
  }

  const fanBase = backBase + 1 + n;
  verts.push(0, 0, zBoundary + sagTotal, 0, 0, 1);
  for (let i = 0; i < n; i++) verts.push(...rings[0][i], ...mainNormals[0][i]);
  for (let i = 0; i < n; i++) {
    const i0 = fanBase + 1 + i;
    const i1 = fanBase + 1 + ((i + 1) % n);
    inds.push(fanBase, i1, i0);
  }

  const vertexData = new Float32Array(verts);
  const indices = new Uint16Array(inds);

  /* Backdrop panel quad on z = 0 (UV bottom-left origin for WebGL textures). */
  const panelVertices = new Float32Array([
    -w * 0.5, h * 0.5, 0.0, 0.0, 1.0,
    w * 0.5, h * 0.5, 0.0, 1.0, 1.0,
    w * 0.5, -h * 0.5, 0.0, 1.0, 0.0,
    -w * 0.5, -h * 0.5, 0.0, 0.0, 0.0,
  ]);
  const panelIndices = new Uint16Array([0, 2, 1, 0, 3, 2]);

  return {
    w,
    h,
    thickParam: thick,
    outerHx, outerHy, outerR, bevelW, slabT, zBack, zBoundary, sagTotal, band,
    innerHx, innerHy, faceHx, faceHy, rimZ,
    rings,
    vertexData,
    indices,
    vertexCount: vertexData.length / 6,
    triangleCount: indices.length / 3,
    shellVertices: shellVertCount,
    shellTriangles: shellTriCount,
    ringCount: nr,
    ringPoints: n,
    surfaces: 3,
    panelVertices,
    panelIndices,
  };
}

/* ================= column-major mat4 / mat3 helpers ================= */

export function mat4Identity() {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

export function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

export function mat4Perspective(fovYDeg, aspect, near, far) {
  const f = 1 / Math.tan((fovYDeg * Math.PI / 180) * 0.5);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / Math.max(aspect, 1e-4), 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

export function mat4Translation(x, y, z) {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
}

export function mat4RotationX(deg) {
  const r = deg * Math.PI / 180;
  const c = Math.cos(r), s = Math.sin(r);
  return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
}

export function mat4RotationY(deg) {
  const r = deg * Math.PI / 180;
  const c = Math.cos(r), s = Math.sin(r);
  return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
}

/** Godot Node3D Euler (default YXZ): Ry(yaw) * Rx(pitch). */
export function mat4BoardModel(yawDeg, pitchDeg) {
  return mat4Multiply(mat4RotationY(yawDeg), mat4RotationX(pitchDeg));
}

export function mat3FromMat4(m) {
  return new Float32Array([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]);
}

export function mat3Transpose(m) {
  return new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
}

export function mat3MulVec3(m, v) {
  return [
    m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
    m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
    m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
  ];
}

/** Camera fit matching Godot `_update_camera_fit()`. */
export function coverCameraDistance(geom) {
  const outerH = geom.h + 2.0 * MARGIN_RATIO * geom.w;
  const halfFov = (FOV_DEG * Math.PI / 180) * 0.5;
  return (outerH * 0.5 / Math.tan(halfFov)) * CAMERA_FIT + 0.08;
}

/** Compute per-frame 3D uniforms for a board with given yaw/pitch and target aspect. */
export function coverCameraMatrices(geom, yawDeg, pitchDeg, targetW, targetH) {
  const aspect = Math.max(targetW, 1) / Math.max(targetH, 1);
  const model = mat4BoardModel(yawDeg, pitchDeg);
  const dist = coverCameraDistance(geom);
  const view = mat4Translation(0, 0, -dist);
  const proj = mat4Perspective(FOV_DEG, aspect, CAMERA_NEAR, CAMERA_FAR);
  const viewProj = mat4Multiply(proj, view);
  const boardToWorld = mat3FromMat4(model);
  const boardInv3 = mat3Transpose(boardToWorld);
  const camLocal = mat3MulVec3(boardInv3, [0, 0, dist]);
  return { model, viewProj, boardToWorld, camLocal, dist, aspect };
}
