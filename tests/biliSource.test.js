import { describe, it, expect, vi } from 'vitest';
import {
  buildPlayUrlApi,
  buildViewApi,
  extractCid,
  extractPlayUrl,
  fetchBiliJson,
  resolveBiliPlayUrl,
} from '../src/demo/biliSource.js';

function jsonResponse(body, ok = true, status = 200) {
  return Promise.resolve({ ok, status, json: () => Promise.resolve(body) });
}

describe('Bilibili source helpers', () => {
  it('builds html5 progressive playurl and view endpoints', () => {
    const play = buildPlayUrlApi('BV1EyUYzwEtm', 44562317437);
    expect(play).toContain('bvid=BV1EyUYzwEtm');
    expect(play).toContain('cid=44562317437');
    expect(play).toContain('qn=32');
    expect(play).toContain('fnval=0');
    expect(play).toContain('platform=html5');
    expect(buildViewApi('BV1test')).toBe('https://api.bilibili.com/x/web-interface/view?bvid=BV1test');
  });

  it('extracts play URL and cid, rejecting malformed payloads', () => {
    expect(extractPlayUrl({ code: 0, data: { durl: [{ url: 'https://cdn/x.mp4' }] } })).toBe('https://cdn/x.mp4');
    expect(() => extractPlayUrl({ code: 0, data: {} })).toThrow(/durl/);
    expect(() => extractPlayUrl({ code: -403, message: 'blocked' })).toThrow(/blocked/);
    expect(extractCid({ code: 0, data: { cid: 123 } })).toBe(123);
    expect(extractCid({ code: 0, data: { cid: 0, pages: [{ cid: 456 }] } })).toBe(456);
    expect(() => extractCid({ code: 0, data: {} })).toThrow(/cid/);
  });

  it('falls back to the next CORS proxy when one fails', async () => {
    const calls = [];
    const fetchImpl = vi.fn((url) => {
      calls.push(url);
      if (calls.length === 1) return Promise.reject(new Error('proxy down'));
      return jsonResponse({ code: 0, data: { durl: [{ url: 'https://cdn/ok.mp4' }] } });
    });
    const proxies = [
      (u) => `https://p1/?u=${encodeURIComponent(u)}`,
      (u) => `https://p2/?u=${encodeURIComponent(u)}`,
    ];
    const url = await resolveBiliPlayUrl({
      bvid: 'BV1EyUYzwEtm',
      cid: 44562317437,
      fetchImpl,
      proxies,
    });
    expect(url).toBe('https://cdn/ok.mp4');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(calls[0].startsWith('https://p1/?u=')).toBe(true);
    expect(calls[1].startsWith('https://p2/?u=')).toBe(true);
    expect(fetchImpl.mock.calls[0][1].referrerPolicy).toBe('no-referrer');
  });

  it('resolves cid from view API first when only bvid is known', async () => {
    const seen = [];
    const fetchImpl = vi.fn((url) => {
      seen.push(url);
      if (seen.length === 1) return jsonResponse({ code: 0, data: { cid: 0, pages: [{ cid: 777 }] } });
      return jsonResponse({ code: 0, data: { durl: [{ url: 'https://cdn/777.mp4' }] } });
    });
    const url = await resolveBiliPlayUrl({
      bvid: 'BV1custom',
      cid: null,
      fetchImpl,
      proxies: [(u) => u],
    });
    expect(url).toBe('https://cdn/777.mp4');
    expect(seen[0]).toContain('/x/web-interface/view');
    expect(seen[1]).toContain('cid=777');
  });

  it('throws when HTTP fails or all proxies fail', async () => {
    await expect(fetchBiliJson('https://api', {
      proxies: [(u) => u],
      fetchImpl: () => jsonResponse({}, false, 503),
    })).rejects.toThrow(/HTTP 503/);
    await expect(resolveBiliPlayUrl({
      bvid: 'BV1',
      cid: 1,
      proxies: [(u) => u],
      fetchImpl: () => Promise.reject(new Error('network')),
    })).rejects.toThrow(/network/);
  });
});
