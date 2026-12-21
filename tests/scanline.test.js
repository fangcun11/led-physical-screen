import { describe, it, expect } from 'vitest';
import { LedScreen } from '../src/LedScreen.js';

function makeFake(width = 4, height = 4) {
  const pixels = width * height * 4;
  const fake = {
    gl: {},
    width,
    height,
    HW: { scanHz: 24, driverDelay: 0 },
    pendingBuf: new Float32Array(pixels),
    shownBuf: new Float32Array(pixels),
    sceneBuf: new Float32Array(pixels),
    firstFrame: false,
    scanActive: false,
    scanRevealed: false,
    scanChangePhase: 0,
    scanStartAt: 0,
    modHeat: new Float32Array(1),
    renderedModHeat: new Float32Array(1),
    railNow: 0,
    renderedRail: 0,
    burnDirty: false,
    uploads: 0,
    renders: 0,
    kickTrail() {},
    uploadShown() { this.uploads += 1; },
    renderPipeline() { this.renders += 1; },
  };
  fake.scheduleScan = LedScreen.prototype.scheduleScan;
  fake.composeScan = LedScreen.prototype.composeScan;
  fake.completeScanImmediate = LedScreen.prototype.completeScanImmediate;
  return fake;
}

function fillSeq(buf, value) {
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = value;
    buf[i + 1] = value;
    buf[i + 2] = value;
    buf[i + 3] = 255;
  }
}

describe('row scan scheduling', () => {
  it('keeps the active scan phase when new frames arrive continuously', () => {
    const fake = makeFake();
    const t0 = 1000.4; // phase = 0.24 * 24 % 1 = 0.76? just non-zero
    fillSeq(fake.sceneBuf, 1);
    expect(fake.scheduleScan(t0)).toBe(false);
    const startAt = fake.scanStartAt;
    const phase = fake.scanChangePhase;
    expect(fake.scanActive).toBe(true);

    // 新的一帧在扫描过程中到达：只替换 pending，不能重置扫描起点
    fillSeq(fake.sceneBuf, 2);
    fake.scheduleScan(t0 + 12);
    expect(fake.scanStartAt).toBe(startAt);
    expect(fake.scanChangePhase).toBe(phase);
    expect(fake.pendingBuf[0]).toBe(2);

    // 扫描周期走完后整帧切换为新帧，并结束本轮扫描
    const period = 1000 / 24;
    expect(fake.composeScan(startAt + period + 0.01)).toBe(true);
    expect(fake.scanActive).toBe(false);
    expect(fake.shownBuf.every((v, i) => (i % 4 === 3 ? v === 255 : v === 2))).toBe(true);
  });

  it('completes a scan even when it starts exactly on a phase boundary', () => {
    const fake = makeFake();
    fillSeq(fake.sceneBuf, 7);
    fake.scheduleScan(1000); // phase = 0
    expect(fake.scanChangePhase).toBe(0);
    expect(fake.composeScan(1000 + 1000 / 24 + 0.01)).toBe(true);
    expect(fake.scanActive).toBe(false);
    expect(fake.shownBuf[0]).toBe(7);
  });

  it('shows the first frame immediately when scanHz is disabled', () => {
    const fake = makeFake();
    fake.HW.scanHz = 0;
    fillSeq(fake.sceneBuf, 3);
    expect(fake.scheduleScan(500)).toBe(true);
    expect(fake.renders).toBe(1);
    expect(fake.shownBuf[0]).toBe(3);
    expect(fake.scanActive).toBe(false);
  });
});
