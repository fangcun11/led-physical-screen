export const DEFAULT_BILI = Object.freeze({
  bvid: 'BV1EyUYzwEtm',
  cid: 44562317437,
  title: '倘若我分别不用笔、墨、纸、砚、手写字呢？',
  author: '千屿安-',
});

/* 静态页无法直接跨域请求 B 站 playurl 接口（Origin/Referer 会被 403），这里通过 CORS 代理获取；
   视频流本身由 *.bilivideo.com 返回反射 Origin 的 CORS 响应，配合 <video crossorigin="anonymous"> 可直接绘制且不污染 canvas。 */
export const BILI_PROXIES = Object.freeze([
  (url) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
]);

export function buildPlayUrlApi(bvid, cid) {
  return 'https://api.bilibili.com/x/player/playurl'
    + `?bvid=${encodeURIComponent(bvid)}&cid=${encodeURIComponent(cid)}`
    + '&qn=32&fnval=0&fnver=0&platform=html5&high_quality=1';
}

export function buildViewApi(bvid) {
  return `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`;
}

export function extractBiliData(json) {
  if (!json || json.code !== 0 || !json.data) {
    throw new Error('Bilibili API error: ' + ((json && json.message) || 'unknown'));
  }
  return json.data;
}

export function extractCid(json) {
  const data = extractBiliData(json);
  if (Number.isFinite(data.cid) && data.cid > 0) return data.cid;
  if (Array.isArray(data.pages) && data.pages[0] && Number.isFinite(data.pages[0].cid)) return data.pages[0].cid;
  throw new Error('Bilibili view missing cid');
}

export function extractPlayUrl(json) {
  const data = extractBiliData(json);
  const durl = data.durl;
  if (!Array.isArray(durl) || !durl[0] || typeof durl[0].url !== 'string' || !durl[0].url) {
    throw new Error('Bilibili playurl missing durl');
  }
  return durl[0].url;
}

export async function fetchJsonWithTimeout(url, timeoutMs, fetchImpl = fetch) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(url, {
      signal: controller ? controller.signal : undefined,
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchBiliJson(apiUrl, { timeoutMs = 9000, fetchImpl = fetch, proxies = BILI_PROXIES } = {}) {
  let lastError = null;
  for (const wrap of proxies) {
    try {
      return await fetchJsonWithTimeout(wrap(apiUrl), timeoutMs, fetchImpl);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Bilibili API unreachable');
}

export async function resolveBiliPlayUrl({
  bvid = DEFAULT_BILI.bvid,
  cid = null,
  fetchImpl = fetch,
  timeoutMs = 9000,
  proxies = BILI_PROXIES,
} = {}) {
  let useCid = cid;
  if (!useCid) {
    const view = await fetchBiliJson(buildViewApi(bvid), { fetchImpl, timeoutMs, proxies });
    useCid = extractCid(view);
  }
  const play = await fetchBiliJson(buildPlayUrlApi(bvid, useCid), { fetchImpl, timeoutMs, proxies });
  return extractPlayUrl(play);
}
