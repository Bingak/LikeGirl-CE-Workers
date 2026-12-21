// 检查 timeline.php 里 page-timeline.js 是否真的执行
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';

(async () => {
  const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
  console.log('targets:', list.map(t => t.type + ':' + (t.url||'').slice(0,80)).join('\n  '));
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
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push('[LOG] ' + String(m.params.entry.text).slice(0,200));
  };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return 'THROW: ' + String((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text).slice(0,300);
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Page.navigate', { url: 'https://love.lonelybing.top/timeline.php' });
  await sleep(25000);

  console.log('=== url ===', await ev('location.href'));
  console.log('=== module ===', await ev(`JSON.stringify({
    LGTimelineModule: typeof window.LGTimelineModule,
    TimelineModule: typeof window.TimelineModule,
    scripts: [...document.scripts].filter(s=>s.src).map(s=>s.src.replace('https://love.lonelybing.top','')).filter(s=>/timeline|wavesurfer|video-modal|DPlayer/i.test(s)),
    container: !!document.getElementById('timeline-container'),
    cards: document.querySelectorAll('.lgnewui-time-line-card').length
  })`));
  console.log('=== try manual load ===');
  console.log(await ev(`(async()=>{ try { const r = await fetch('/services/timeline.php'); const t = await r.text(); return 'len='+t.length+' head='+t.slice(0,60); } catch(e){ return 'FAIL '+e.message; } })()`));
  console.log('=== errors ===');
  console.log(logs.join('\n') || '(none)');
  ws.close();
})().catch(e => console.log('ERR', e.message));
