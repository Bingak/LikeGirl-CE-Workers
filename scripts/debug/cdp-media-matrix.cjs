// 多源对比：webm(跨域 CDN) vs mp4(同源 uploads)，带/不带 crossOrigin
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
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return 'THROW: ' + ((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text);
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: 'https://love.lonelybing.top/albums.php' });
  await sleep(6000);

  const cases = [
    { name: 'webm crossorigin', url: 'https://img.lonelybing.top/file/Love/XiangCe/1797836580778_5c007fb93101.webm', co: true },
    { name: 'webm no-crossorigin', url: 'https://img.lonelybing.top/file/Love/XiangCe/1797836580778_5c007fb93101.webm', co: false },
    { name: 'mp4 same-origin', url: 'https://love.lonelybing.top/uploads/timeline-20221009-autumn-warmth.mp4', co: false },
    { name: 'webm direct-open-obj', url: 'https://img.lonelybing.top/file/Love/XiangCe/1797836580778_5c007fb93101.webm', co: 'objurl' }
  ];

  for (const c of cases) {
    const r = await evalJs(`(async () => {
      const v = document.createElement('video');
      v.preload='metadata'; v.muted=true;
      let src = ${JSON.stringify(c.url)};
      if (${JSON.stringify(c.co)} === true) v.crossOrigin = '';
      const ev=[];
      ['loadedmetadata','loadeddata','canplay','error','stalled','suspend','progress','abort','emptied'].forEach(n=>v.addEventListener(n,()=>ev.push(n)));
      v.src = src; v.style.display='none'; document.body.appendChild(v);
      if (${JSON.stringify(c.co)} === 'objurl') {
        try {
          const resp = await fetch(src);
          const blob = await resp.blob();
          ev.push('fetch:' + resp.status + ':' + blob.size);
          v.src = URL.createObjectURL(blob);
        } catch(e) { ev.push('fetch-fail:' + e.message); }
      }
      await new Promise(r=>setTimeout(r, 8000));
      const out = { ev, rs: v.readyState, ns: v.networkState, dur: String(v.duration), w: v.videoWidth, h: v.videoHeight,
        err: v.error ? v.error.code + ':' + v.error.message : null };
      v.remove();
      return JSON.stringify(out);
    })()`);
    console.log(c.name, '=>', r);
  }
  ws.close();
})().catch(e => console.log('ERR', e.message));
