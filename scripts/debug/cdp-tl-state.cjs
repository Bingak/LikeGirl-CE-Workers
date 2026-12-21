// 稳健版：不抛错，逐步输出时间轴页状态
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3];

(async () => {
  const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map(); const logs = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      logs.push('[EXC] ' + String((d.exception && (d.exception.description || d.exception.value)) || d.text).slice(0, 300));
    }
  };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return 'THROW: ' + String((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text).slice(0,200);
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  for (let i = 0; i < 45; i++) {
    await sleep(1000);
    const s = await ev(`document.querySelectorAll('.lgnewui-time-line-card').length + '|' + document.readyState + '|' + document.querySelectorAll('[data-video-url]').length`);
    if (i % 5 === 0) console.log(`t+${i+1}s`, s);
    if (typeof s === 'string' && s.startsWith('3|complete')) break;
  }
  await sleep(3000);

  console.log('=== structure ===');
  console.log(await ev(`JSON.stringify({
    cards: document.querySelectorAll('.lgnewui-time-line-card').length,
    videoTriggers: document.querySelectorAll('[data-video-url]').length,
    videoPlayers: document.querySelectorAll('.video-player').length,
    containers: document.querySelectorAll('.lgnewui-time-line-media-container').length,
    footers: document.querySelectorAll('.lgnewui-time-line-card-footer').length,
    containerHTML: (document.querySelector('#timeline-container, .timeline-container, .lgnewui-time-line-list') || {id:'none'}).id || 'none'
  })`));

  console.log('=== list of cards with class + type hints ===');
  console.log(await ev(`JSON.stringify([...document.querySelectorAll('.lgnewui-time-line-card')].map((c,i)=>({
    i, cls: c.className, hasVideoAttr: c.innerHTML.indexOf('data-video-url') >= 0,
    imgs: c.querySelectorAll('img').length, video: c.querySelectorAll('video').length
  })))`));

  console.log('=== fetch service directly in page ===');
  console.log(await ev(`(async()=>{ try{ const r = await fetch('/services/timeline.php',{cache:'no-store'}); const j = await r.json(); return JSON.stringify({n: (j.data||j.list||j||[]).length, types: (j.data||j.list||j||[]).map(x=>x.type+':'+(x.mediaUrl?'m':'')+(x.videoUrl?'v':'')) }); }catch(e){ return 'FAIL '+e.message; } })()`));

  console.log('=== errors ===');
  console.log(logs.join('\n') || '(none)');
  ws.close();
})().catch(e => console.log('ERR', e.message));
