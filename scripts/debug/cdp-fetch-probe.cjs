// 浏览器内 fetch 探针：区分 CORS / Range / MIME 问题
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

  console.log(await evalJs(`(async () => {
    const out = [];
    const url = 'https://img.lonelybing.top/file/Love/XiangCe/1797836580778_5c007fb93101.webm';
    // 1) 无 Range
    try {
      const r = await fetch(url, { mode: 'cors' });
      const b = await r.blob();
      out.push('plain: status=' + r.status + ' type=' + r.type + ' size=' + b.size + ' ct=' + r.headers.get('content-type'));
    } catch (e) { out.push('plain FAIL: ' + e.message); }
    // 2) 带 Range
    try {
      const r = await fetch(url, { mode: 'cors', headers: { Range: 'bytes=0-1023' } });
      const b = await r.blob();
      out.push('range: status=' + r.status + ' size=' + b.size + ' cr=' + r.headers.get('content-range'));
    } catch (e) { out.push('range FAIL: ' + e.message); }
    // 3) no-cors
    try {
      const r = await fetch(url, { mode: 'no-cors' });
      out.push('no-cors: status=' + r.status + ' type=' + r.type);
    } catch (e) { out.push('no-cors FAIL: ' + e.message); }
    // 4) 同源 mp4 对照
    try {
      const r = await fetch('https://love.lonelybing.top/uploads/timeline-20221009-autumn-warmth.mp4', { headers: { Range: 'bytes=0-1023' } });
      out.push('mp4 range: status=' + r.status + ' cr=' + r.headers.get('content-range'));
    } catch (e) { out.push('mp4 FAIL: ' + e.message); }
    return out.join('\\n');
  })()`));

  console.log('=== resource timing for the webm ===');
  console.log(await evalJs(`JSON.stringify(performance.getEntriesByType('resource').filter(e=>/\\.(webm|mp4)/.test(e.name)).map(e=>({n:e.name.slice(-50), dur:Math.round(e.duration), size:e.transferSize, rs:e.responseStatus, init:e.initiatorType})))`));

  ws.close();
})().catch(e => console.log('ERR', e.message));
