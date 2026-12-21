import { TouchPanel } from '../input/TouchPanel.js';
import { bindOrbitDrag } from './orbitDrag.js';
import { DEFAULT_BILI, resolveBiliPlayUrl } from './biliSource.js';
import { BILI_FALLBACK_URL } from './biliFallback.js';

const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';
const SANS = '"PingFang SC", "Microsoft YaHei", sans-serif';

/* 虚拟画布视频示例：把 <video> 当前帧 drawImage 到 VirtualCanvas，再由 LED 物理管线渲染到真实 canvas。
   支持 ?virtual=1&bili=1（默认视频）、?virtual=1&bvid=BV...、?virtual=1&video=<可跨域 MP4 地址>。 */
export function startVideoDemo(vc, params) {
  const ctx = vc.getContext('2d');
  const directVideo = (params.get('video') || params.get('mp4') || '').trim();
  const biliParam = (params.get('bvid') || params.get('bili') || '').trim();
  const hasBvid = /^BV[0-9A-Za-z]+$/i.test(biliParam);
  const bvid = directVideo ? '' : (hasBvid ? biliParam : DEFAULT_BILI.bvid);
  const isDefault = bvid === DEFAULT_BILI.bvid;
  const cid = isDefault ? DEFAULT_BILI.cid : null;

  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.loop = true;
  video.preload = 'auto';
  video.muted = true;
  video.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.001;pointer-events:none;z-index:-1;';
  document.body.appendChild(video);

  let mode = 'loading'; // loading | ready | error
  let errorDetail = '';
  let sourceUrl = '';
  let refreshing = false;
  let autoRefreshes = 0;
  let needsDraw = true;
  let lastDrawAt = 0;
  let disposed = false;

  function playSafely() {
    const p = video.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  }

  function setSource(url) {
    sourceUrl = url;
    mode = 'loading';
    errorDetail = '';
    video.src = url;
    video.load();
    playSafely();
    needsDraw = true;
  }

  async function refreshPlayUrl(manual = false) {
    if (refreshing || !bvid || disposed) return;
    refreshing = true;
    mode = 'loading';
    errorDetail = '';
    needsDraw = true;
    try {
      const url = await resolveBiliPlayUrl({ bvid, cid });
      if (disposed) return;
      setSource(url);
    } catch (err) {
      if (disposed) return;
      mode = 'error';
      errorDetail = manual ? '解析失败：请检查网络或改用视频直链' : '视频直链已失效，且解析接口不可达';
      needsDraw = true;
    } finally {
      refreshing = false;
    }
  }

  video.addEventListener('loadeddata', () => {
    if (disposed) return;
    mode = 'ready';
    errorDetail = '';
    window.__virtualVideoReady = true;
    needsDraw = true;
    playSafely();
  });
  video.addEventListener('canplay', () => {
    if (disposed || mode === 'error') return;
    if (mode !== 'ready') {
      mode = 'ready';
      needsDraw = true;
    }
  });
  video.addEventListener('playing', () => { needsDraw = true; });
  video.addEventListener('pause', () => { needsDraw = true; });
  video.addEventListener('error', () => {
    if (disposed) return;
    if (directVideo) {
      mode = 'error';
      errorDetail = '视频加载失败：请确认地址允许跨域访问';
      needsDraw = true;
      return;
    }
    if (autoRefreshes < 2) {
      autoRefreshes += 1;
      refreshPlayUrl();
    } else {
      mode = 'error';
      errorDetail = '视频加载失败：直链已过期或网络不可用';
      needsDraw = true;
    }
  });

  function paintBackdrop() {
    const bg = ctx.createLinearGradient(0, 0, 0, 256);
    bg.addColorStop(0, '#08152f');
    bg.addColorStop(0.55, '#111a3a');
    bg.addColorStop(1, '#05070f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 128, 256);
  }

  function drawLoading(t) {
    const w = vc.width;
    const h = vc.height;
    ctx.save();
    ctx.scale(w / 128, h / 256);
    paintBackdrop();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#63e7ff';
    ctx.font = `bold 8px ${MONO}`;
    ctx.fillText('BILIBILI VIDEO', 64, 94);

    const start = (t * 0.005) % (Math.PI * 2);
    ctx.strokeStyle = '#63e7ff';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(64, 126, 17, start, start + Math.PI * 1.25);
    ctx.stroke();

    ctx.fillStyle = '#cfe0ff';
    ctx.font = `8px ${SANS}`;
    ctx.fillText('正在获取视频流…', 64, 166);
    ctx.fillStyle = '#6f84b5';
    ctx.font = `7px ${MONO}`;
    ctx.fillText(bvid || 'DIRECT MP4', 64, 182);
    ctx.restore();
  }

  function drawError() {
    const w = vc.width;
    const h = vc.height;
    ctx.save();
    ctx.scale(w / 128, h / 256);
    paintBackdrop();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fb7299';
    ctx.font = `bold 8px ${MONO}`;
    ctx.fillText('VIDEO UNAVAILABLE', 64, 88);

    ctx.fillStyle = '#ffffff';
    ctx.font = `7.5px ${SANS}`;
    const text = errorDetail || '视频暂时无法播放';
    for (let i = 0, line = 0; i < text.length; i += 9, line += 1) {
      ctx.fillText(text.slice(i, i + 9), 64, 118 + line * 12);
    }

    ctx.fillStyle = '#9bbcff';
    ctx.font = `8px ${SANS}`;
    ctx.fillText('轻点画面重试', 64, 186);
    ctx.fillStyle = '#6f84b5';
    ctx.font = `7px ${MONO}`;
    ctx.fillText('?virtual=1&video=MP4', 64, 202);
    ctx.restore();
  }

  function drawVideo() {
    const w = vc.width;
    const h = vc.height;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    ctx.scale(w / 128, h / 256);

    /* 竖屏/横屏视频统一按 cover 填满 128×256 逻辑屏 */
    const vw = video.videoWidth || 9;
    const vh = video.videoHeight || 16;
    const scale = Math.max(128 / vw, 256 / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    ctx.drawImage(video, (128 - dw) / 2, (256 - dh) / 2, dw, dh);

    /* 暂停遮罩 + 播放图标 */
    if (video.paused) {
      ctx.fillStyle = 'rgba(4, 8, 20, 0.48)';
      ctx.fillRect(0, 0, 128, 256);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.beginPath();
      ctx.arc(64, 128, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#08152f';
      ctx.beginPath();
      ctx.moveTo(58, 117);
      ctx.lineTo(76, 128);
      ctx.lineTo(58, 139);
      ctx.closePath();
      ctx.fill();
    }

    /* 底部渐变 + B 站粉色进度条 + 操作提示 */
    const grad = ctx.createLinearGradient(0, 196, 0, 256);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.76)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 196, 128, 60);

    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const progress = dur ? Math.min(1, Math.max(0, video.currentTime / dur)) : 0;
    const x0 = 12;
    const x1 = 116;
    const py = 238;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.fillRect(x0, py, x1 - x0, 2.5);
    ctx.fillStyle = '#fb7299';
    ctx.fillRect(x0, py, (x1 - x0) * progress, 2.5);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x0 + (x1 - x0) * progress, py + 1.25, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.textBaseline = 'alphabetic';
    ctx.font = `bold 7px ${MONO}`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.fillText('BILIBILI', x0, 228);

    ctx.font = `7px ${SANS}`;
    ctx.fillStyle = '#dbe6ff';
    ctx.textAlign = 'right';
    const hint = video.paused ? '轻点播放' : (video.muted ? '长按开声' : '长按静音');
    ctx.fillText(hint, x1, 228);

    ctx.restore();
  }

  function drawNow(now) {
    if (mode === 'error') drawError();
    else if (mode === 'ready' && video.readyState >= 2 && video.videoWidth) drawVideo();
    else drawLoading(now);
  }

  function frame(now) {
    if (disposed) return;
    requestAnimationFrame(frame);
    if (mode === 'ready' && video.readyState >= 2 && video.videoWidth && !video.paused) {
      /* 视频约 30fps 绘制到虚拟画布，避免在手机上以 60fps 重复跑整条 LED 管线 */
      if (now - lastDrawAt >= 31) {
        lastDrawAt = now;
        drawVideo();
      }
      return;
    }
    if (mode === 'loading') {
      if (now - lastDrawAt >= 110) {
        lastDrawAt = now;
        drawLoading(now);
      }
      return;
    }
    if (needsDraw) {
      needsDraw = false;
      lastDrawAt = now;
      drawNow(now);
    }
  }

  const touch = new TouchPanel(vc.displayCanvas, { width: vc.width, height: vc.height });
  const orbit = bindOrbitDrag(touch, vc.displayCanvas, vc);
  touch.on('tap', () => {
    if (orbit.consumeDrag()) return;
    if (mode === 'error') {
      autoRefreshes = 0;
      if (directVideo) setSource(directVideo);
      else refreshPlayUrl(true);
      return;
    }
    if (mode !== 'ready') return;
    if (video.paused) playSafely();
    else video.pause();
    needsDraw = true;
  });
  touch.on('longPress', () => {
    if (orbit.draggedSincePress()) return;
    if (mode !== 'ready') return;
    video.muted = !video.muted;
    if (!video.muted) playSafely();
    needsDraw = true;
  });

  window.__virtualCanvas = vc;
  window.__biliVideo = video;
  window.__biliTouch = touch;
  window.__biliOrbit = orbit;
  window.__biliState = () => ({
    mode,
    errorDetail,
    bvid,
    directVideo,
    paused: video.paused,
    muted: video.muted,
    currentTime: video.currentTime,
    duration: video.duration,
    readyState: video.readyState,
    videoWidth: video.videoWidth,
    videoHeight: video.videoHeight,
    sourceUrl,
  });

  /* 默认视频先直连 B 站 CDN 的临时直链（首屏最快）；失效时自动走代理刷新 playurl。 */
  if (directVideo) {
    setSource(directVideo);
  } else if (isDefault && BILI_FALLBACK_URL) {
    setSource(BILI_FALLBACK_URL);
  } else {
    refreshPlayUrl();
  }

  touch.setResolution(vc.width, vc.height);
  requestAnimationFrame(frame);
}
