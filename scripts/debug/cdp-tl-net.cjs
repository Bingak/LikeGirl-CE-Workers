// 抓取 timeline.php 加载时 /services/timeline.php 的真实请求与响应
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';

(async () => {
  const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  const net = []; const bodies = {};
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === 'Network.requestWillBeSent') {
      const u = m.params.request.url;
      if (u.includes('/services/')) net.push({ id: m.params.requestId, url: u.replace('https://love.lonelybing.top',''), method: m.params.request.method, status: null, mime: null, size: null });
    }
    if (m.method === 'Network.responseReceived') {
      const r = net.find(x => x.id === m.params.requestId);
      if (r) { r.status = m.params.response.status; r.mime = m.params.response.mimeType; r.fromSW = m.params.response.fromServiceWorker; r.fromDisk = m.params.response.fromDiskCache; }
    }
    if (m.method === 'Network.loadingFinished') {
      const r = net.find(x => x.id === m.params.requestId);
      if (r) r.size = m.params.encodedDataLength;
    }
  };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return 'THROW: ' + String((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text).slice(0,300);
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Page.navigate', { url: 'https://love.lonelybing.top/timeline.php' });
  await sleep(22000);

  console.log('=== /services requests ===');
  console.log(JSON.stringify(net, null, 1));
  console.log('=== cards ===', await ev(`document.querySelectorAll('.lgnewui-time-line-card').length`));
  console.log('=== SW registrations ===');
  console.log(await ev(`(async()=>{ try{ const rs = await navigator.serviceWorker.getRegistrations(); return JSON.stringify(rs.map(r=>({scope:r.scope, active: r.active&&r.active.scriptURL}))); }catch(e){ return 'ERR '+e.message; } })()`));
  console.log('=== LGTimelineModule state ===');
  console.log(await ev(`JSON.stringify({ hasModule: !!window.LGTimelineModule, cfg: window.TIMELINE_CONFIG ? window.TIMELINE_CONFIG.apiUrl : null, lastErr: window.__tlErr||null })`));

  ws.close();
})().catch(e => console.log('ERR', e.message));
