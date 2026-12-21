import { VirtualCanvas } from '../VirtualCanvas.js';
import { TouchPanel } from '../input/TouchPanel.js';
import { parseHardwareQuery } from '../hardware.js';
import { startVideoDemo } from './virtualVideo.js';
import { bindOrbitDrag } from './orbitDrag.js';
import { normalizeCoverMode } from '../cover3d.js';
import studioEnvUrl from './assets/studio_env.png';

function createVirtualCanvas(canvas) {
  const query = parseHardwareQuery(location.search);
  const params = new URLSearchParams(location.search);
  const options = {};
  if (query.resolution) options.resolution = { width: query.resolution.width, height: query.resolution.height };
  if (Object.keys(query.patch).length) options.hardware = query.patch;
  if (query.exposure !== null) options.exposure = query.exposure;
  if (params.get('quality')) options.quality = params.get('quality');
  options.coverMode = params.get('cover') === '0'
    ? '2d'
    : (normalizeCoverMode(params.get('cover')) || 'pbr3d');
  const vc = new VirtualCanvas(canvas, options);
  if (params.has('yaw') || params.has('pitch')) {
    vc.setViewOrbit(Number(params.get('yaw') || 0), Number(params.get('pitch') || 0));
  }

  /* 盖板玻璃环境贴图：默认加载内置 studio 全景图；?env=0 回退解析环境，?env=<url> 使用自定义全景图。
     可选 &envRot=<度>&envGain=<倍率> 调整全景朝向与亮度。
     自然光 daylight 开启且未显式指定 env 时沿用解析窗光（避免与全景图里的窗户重复叠加）。 */
  const envParam = params.get('env');
  const daylightOn = Number(query.patch.daylight) > 0.2;
  const wantEnv = envParam ? envParam !== '0' : !daylightOn;
  if (wantEnv) {
    const envUrl = envParam && envParam !== '1' ? envParam : studioEnvUrl;
    const rotation = Number(params.get('envRot') || 0);
    const gain = Number(params.get('envGain') || 1);
    window.__envReady = false;
    vc.setEnvironmentMap(envUrl, {
      rotation: Number.isFinite(rotation) ? rotation : 0,
      gain: Number.isFinite(gain) && gain > 0 ? gain : 1,
    }).then((info) => {
      window.__envReady = true;
      window.__envInfo = info;
      vc.invalidate();
    }).catch((err) => {
      window.__envError = String(err);
      console.warn('Environment map unavailable, using analytic reflections:', err);
    });
  }
  return vc;
}

/* 纯 2D 动画示例（?virtual=1） */
function startCanvasDemo(vc) {
  const ctx = vc.getContext('2d');
  const touch = new TouchPanel(vc.displayCanvas, { width: vc.width, height: vc.height });
  const orbit = bindOrbitDrag(touch, vc.displayCanvas, vc);
  let playing = true;
  let elapsed = 0;
  let lastNow = null;
  let needsDraw = true;

  touch.on('tap', () => {
    if (orbit.consumeDrag()) return;
    playing = !playing;
    needsDraw = true;
  });

  function draw(t) {
    const w = vc.width;
    const h = vc.height;
    ctx.save();
    ctx.scale(w / 128, h / 256);

    /* 背景：深蓝夜空渐变 + 柔和中心光晕 */
    const bg = ctx.createLinearGradient(0, 0, 0, 256);
    bg.addColorStop(0, '#08152f');
    bg.addColorStop(0.55, '#111a3a');
    bg.addColorStop(1, '#05070f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 128, 256);

    const halo = ctx.createRadialGradient(64, 92, 4, 64, 92, 62);
    halo.addColorStop(0, 'rgba(60, 155, 255, 0.30)');
    halo.addColorStop(0.55, 'rgba(80, 90, 220, 0.10)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 24, 128, 140);

    /* 顶部状态栏 */
    ctx.fillStyle = '#63e7ff';
    ctx.beginPath();
    ctx.arc(17, 16, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b8c9f2';
    ctx.font = 'bold 7px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('VIRTUAL CANVAS', 23, 16.5);
    ctx.textAlign = 'right';
    ctx.fillStyle = playing ? '#7fe9ff' : '#ffd166';
    ctx.fillText(playing ? 'LIVE' : 'PAUSE', 111, 16.5);

    /* 中央唱片 / 轨道动画：普通 2D 路径 + 渐变 + shadowBlur */
    const cx = 64;
    const cy = 90;
    const angle = t * 0.0018;
    const pulse = 0.5 + 0.5 * Math.sin(t * 0.0032);
    const disc = ctx.createRadialGradient(cx - 8, cy - 10, 3, cx, cy, 34);
    disc.addColorStop(0, '#7ff3ff');
    disc.addColorStop(0.42, '#2f8dff');
    disc.addColorStop(0.75, '#5b3bd6');
    disc.addColorStop(1, '#1a1440');
    ctx.save();
    ctx.shadowColor = 'rgba(80, 190, 255, 0.85)';
    ctx.shadowBlur = 14 + 6 * pulse;
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(cx, cy, 31, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    /* 旋转高光弧 */
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, 22, -0.55, 0.55);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 102, 204, 0.7)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 15, Math.PI - 0.5, Math.PI + 0.5);
    ctx.stroke();
    ctx.restore();

    /* 轨道小卫星 */
    const orbitR = 40;
    const ox = cx + Math.cos(-angle * 1.4) * orbitR;
    const oy = cy + Math.sin(-angle * 1.4) * orbitR * 0.42;
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(ox, oy, 3.2, 0, Math.PI * 2);
    ctx.fill();

    /* 中心暂停 / 播放图标 */
    ctx.fillStyle = '#ffffff';
    if (playing) {
      ctx.fillRect(cx - 7, cy - 10, 4.5, 20);
      ctx.fillRect(cx + 2.5, cy - 10, 4.5, 20);
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy - 11);
      ctx.lineTo(cx + 11, cy);
      ctx.lineTo(cx - 6, cy + 11);
      ctx.closePath();
      ctx.fill();
    }

    /* 标题与说明 */
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('虚拟画布', 64, 154);
    ctx.fillStyle = '#9bbcff';
    ctx.font = '8px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('2D CONTEXT → LED GLASS', 64, 168);

    /* 进度条 */
    const px = 20;
    const py = 188;
    const pw = 88;
    const progress = (t * 0.00012) % 1;
    ctx.fillStyle = 'rgba(130, 160, 255, 0.25)';
    ctx.fillRect(px, py, pw, 4);
    const bar = ctx.createLinearGradient(px, 0, px + pw, 0);
    bar.addColorStop(0, '#63e7ff');
    bar.addColorStop(1, '#ff66cc');
    ctx.fillStyle = bar;
    ctx.fillRect(px, py, Math.max(4, pw * progress), 4);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(px + pw * progress, py + 2, 3.4, 0, Math.PI * 2);
    ctx.fill();

    /* 底部时间与提示 */
    ctx.font = '8px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#cfe0ff';
    ctx.textAlign = 'left';
    ctx.fillText('00:' + String(Math.floor(progress * 60)).padStart(2, '0'), px, 204);
    ctx.textAlign = 'right';
    ctx.fillText('TAP TO ' + (playing ? 'PAUSE' : 'PLAY'), px + pw, 204);

    ctx.fillStyle = '#6f84b5';
    ctx.font = '7px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(vc.width + ' × ' + vc.height + ' LOGICAL GRID', 64, 228);

    ctx.restore();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (lastNow === null) lastNow = now;
    const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    if (playing) {
      elapsed += dt * 1000;
      needsDraw = true;
    }
    if (needsDraw) {
      draw(elapsed);
      needsDraw = false;
    }
  }

  window.__virtualCanvas = vc;
  window.__touch = touch;
  window.__orbit = orbit;
  window.__virtualState = () => ({ playing });
  window.__setVirtualHardware = (patch) => vc.led.setHardware(patch);
  requestAnimationFrame(frame);
  touch.setResolution(vc.width, vc.height);
}

export function startVirtualDemo(canvas) {
  let vc;
  try {
    vc = createVirtualCanvas(canvas);
  } catch (error) {
    document.body.innerHTML = '<p style="color:#fff;font:14px sans-serif;padding:20px">当前浏览器不支持 WebGL2</p>';
    throw error;
  }
  const params = new URLSearchParams(location.search);
  const wantsVideo = params.has('video') || params.has('mp4') || params.has('bvid') || params.has('bili');
  if (wantsVideo) startVideoDemo(vc, params);
  else startCanvasDemo(vc);
}
