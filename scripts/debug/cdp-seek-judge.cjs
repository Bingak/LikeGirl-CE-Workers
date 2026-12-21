// 判定：mp4(同源) 与 webm(CDN) 的 seek 能力与时长，等待更久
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
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return 'THROW: ' + String((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text).slice(0,200);
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: 'https://love.lonelybing.top/albums.php' });
  await sleep(4000);

  const probe = (url, waitMs, label) => `(async () => {
    const v = document.createElement('video');
    v.preload='metadata'; v.muted=true; v.style.cssText='position:fixed;left:-9999px;width:200px';
    const evs=[];
    ['loadedmetadata','loadeddata','canplay','durationchange','error','stalled','suspend','progress'].forEach(n=>v.addEventListener(n,()=>evs.push(n)));
    v.src = ${JSON.stringify(url)};
    document.body.appendChild(v);
    await new Promise(r=>setTimeout(r, ${waitMs}));
    let seekOk = null;
    if (isFinite(v.duration) && v.duration > 1) {
      try { v.currentTime = v.duration * 0.7; await new Promise(r=>setTimeout(r, 1200)); seekOk = +v.currentTime.toFixed(2); } catch(e) { seekOk = 'ERR ' + e.message; }
    }
    const out = { label: ${JSON.stringify(label)}, evs, rs: v.readyState, ns: v.networkState,
      dur: String(v.duration), seekableRanges: v.seekable.length ? [v.seekable.start(0), v.seekable.end(0)] : [],
      w: v.videoWidth, h: v.videoHeight, seekResult: seekOk, err: v.error ? v.error.code : null };
    v.remove();
    return JSON.stringify(out);
  })()`;

  console.log('mp4 (same-origin, 8s):', await ev(probe('https://love.lonelybing.top/uploads/timeline-20221009-autumn-warmth.mp4', 8000, 'mp4')));
  console.log('webm (CDN, 45s):', await ev(probe('https://img.lonelybing.top/file/Love/XiangCe/1797836580778_5c007fb93101.webm', 45000, 'webm')));
  ws.close();
})().catch(e => console.log('ERR', e.message));
