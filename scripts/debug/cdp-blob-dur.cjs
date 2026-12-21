// 用 Range 分块抓全量 webm → Blob URL，测 duration / seekable / seek
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';

(async () => {
  const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async (expr, timeout) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return 'THROW: ' + String((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text).slice(0,300);
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: 'https://love.lonelybing.top/albums.php' });
  await sleep(5000);

  const script = `(async () => {
    const URL_ = 'https://img.lonelybing.top/file/Love/XiangCe/1797836580778_5c007fb93101.webm';
    const TOTAL = 6650041;
    const CHUNK = 512 * 1024;
    const t0 = performance.now();
    const parts = [];
    let off = 0;
    while (off < TOTAL) {
      const end = Math.min(off + CHUNK - 1, TOTAL - 1);
      const r = await fetch(URL_, { headers: { Range: 'bytes=' + off + '-' + end } });
      if (!r.ok && r.status !== 206) return JSON.stringify({ fail: 'status ' + r.status, off });
      parts.push(new Uint8Array(await r.arrayBuffer()));
      off = end + 1;
    }
    const total = parts.reduce((n, p) => n + p.length, 0);
    const merged = new Uint8Array(total);
    let cur = 0;
    for (const p of parts) { merged.set(p, cur); cur += p.length; }
    const fetchMs = Math.round(performance.now() - t0);
    const blob = new Blob([merged], { type: 'video/webm' });
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    v.preload = 'metadata'; v.muted = true; v.style.cssText = 'position:fixed;left:-9999px;width:200px';
    v.src = url;
    document.body.appendChild(v);
    await new Promise(r => { v.addEventListener('loadedmetadata', r, {once:true}); v.addEventListener('error', r, {once:true}); setTimeout(r, 8000); });
    const meta = { fetchMs, bytes: total, dur: String(v.duration), rs: v.readyState, w: v.videoWidth, h: v.videoHeight,
      seekable: v.seekable.length ? [v.seekable.start(0), v.seekable.end(0)] : [], buffered: v.buffered.length ? [v.buffered.start(0), v.buffered.end(0)] : [] };
    // 尝试 seek 到 70%
    let seekRes = null;
    if (isFinite(v.duration) && v.duration > 1) {
      try { v.currentTime = v.duration * 0.7; await new Promise(r => setTimeout(r, 1500)); seekRes = +v.currentTime.toFixed(2); } catch (e) { seekRes = 'ERR ' + e.message; }
    } else if (v.seekable.length && isFinite(v.seekable.end(0))) {
      try { v.currentTime = v.seekable.end(0) * 0.7; await new Promise(r => setTimeout(r, 1500)); seekRes = +v.currentTime.toFixed(2); } catch (e) { seekRes = 'ERR ' + e.message; }
    }
    meta.seekResult = seekRes;
    v.remove(); URL.revokeObjectURL(url);
    return JSON.stringify(meta);
  })()`;

  console.log('blob-from-range:', await ev(script));
  ws.close();
})().catch(e => console.log('ERR', e.message));
