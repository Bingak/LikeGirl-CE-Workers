// 快速探针：检查页面加载状态
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3];
(async () => {
  const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  for (const t of [3000, 6000, 10000, 15000]) {
    await sleep(t === 3000 ? 3000 : 4000);
    const r = await send('Runtime.evaluate', { expression: `JSON.stringify({href:location.href,rs:document.readyState,t:document.title,bodyLen:document.body?document.body.innerHTML.length:-1,cards:document.querySelectorAll('.lgnewui-time-line-card').length,err:window.__err||null})`, returnByValue: true });
    console.log('t+' + t, r.result.result.value);
  }
  ws.close();
})().catch(e => console.log('ERR', e.message));
