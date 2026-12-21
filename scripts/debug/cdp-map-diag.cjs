// 诊断：AMap 是否真的初始化（canvas/tile），marker 为什么是 0 尺寸
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej); }); }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3] || 'http://127.0.0.1:8787/about.php';

(async () => {
  const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) return 'THROW: ' + String(r.result.exceptionDetails.exception?.description || '').slice(0, 400);
    return r.result?.result?.value;
  };

  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL_ });
  await sleep(8000);

  console.log('== WebGL ==');
  console.log(await ev(`(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
    return JSON.stringify({ webgl: !!gl, renderer: gl ? gl.getParameter(gl.RENDERER) : null });
  })()`));

  console.log('== AMap 状态 ==');
  console.log(await ev(`JSON.stringify({ AMap: typeof window.AMap, ver: window.AMap && window.AMap.version })`));

  await ev(`(() => { const b = document.getElementById('lgMapOpenBtn'); if (b) b.click(); return 1; })()`);
  await sleep(8000);

  console.log('== 地图内部 DOM ==');
  console.log(await ev(`(() => {
    const wrap = document.querySelector('.lg-map');
    if (!wrap) return 'no .lg-map';
    const kids = [...wrap.children].map(c => ({ tag: c.tagName, cls: String(c.className).slice(0, 50), w: c.offsetWidth, h: c.offsetHeight }));
    const amapC = document.querySelector('.amap-container');
    const canv = document.querySelectorAll('.lg-map canvas').length;
    const tiles = document.querySelectorAll('.amap-tile, .amap-layer img, .amap-maps').length;
    return JSON.stringify({ wrapKids: kids, amapContainer: !!amapC, amapW: amapC ? amapC.offsetWidth : 0, canvases: canv, tiles,
      markerParent: (() => { const m = document.querySelector('.album-marker'); return m ? { pcls: String(m.parentElement.className).slice(0,60), pw: m.parentElement.offsetWidth, ph: m.parentElement.offsetHeight, cs: getComputedStyle(m.parentElement).display } : null; })()
    }, null, 1);
  })()`));

  console.log('== 强制给 marker 尺寸后读 innerHTML ==');
  console.log(await ev(`(() => {
    const ms = [...document.querySelectorAll('.album-marker')];
    if (!ms.length) return 'no markers';
    // 直接调用页面里 info window 生成链：通过模拟 AMap 的 open 来触发
    return JSON.stringify({ count: ms.length, firstHTML: ms[0].innerHTML.slice(0, 200), parentStyle: getComputedStyle(ms[0].parentElement).cssText ? 'has' : '' });
  })()`));

  ws.close();
})().catch(e => console.log('ERR', e.message));
