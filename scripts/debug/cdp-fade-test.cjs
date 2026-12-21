// 相册页：滚动后检查 .loaded 状态与视频封面显影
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
      logs.push('[EXC] ' + String((d.exception && (d.exception.description || d.exception.value)) || d.text).slice(0, 250));
    }
  };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return 'THROW: ' + String((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text).slice(0,250);
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    const s = await ev(`document.querySelectorAll('.lg-card').length + '|' + document.readyState`);
    if (s === '4|complete' || (typeof s === 'string' && s.endsWith('|complete') && parseInt(s) > 0)) break;
  }
  await sleep(2500);

  const snap = `JSON.stringify([...document.querySelectorAll('.lg-photo-box')].map((b,i)=>{
    const img=b.querySelector('img.lg-photo'), vid=b.querySelector('video.lg-photo');
    const el=img||vid;
    const cs=el?getComputedStyle(el):null;
    return {i, isVideo:b.classList.contains('is-video'), tag:el?el.tagName:null,
      loaded:el?el.classList.contains('loaded'):null,
      complete:el&&el.tagName==='IMG'?el.complete:null,
      nw:el&&el.tagName==='IMG'?el.naturalWidth:null,
      opacity:cs?cs.opacity:null, blur:cs?cs.filter:null,
      src:(el&&(el.currentSrc||el.src)||'').slice(-42)};
  }))`;

  console.log('=== BEFORE scroll (all 23 boxes) ===');
  const before = JSON.parse(await ev(snap));
  console.log(JSON.stringify(before.filter(x => !x.loaded), null, 1));
  console.log('loaded count:', before.filter(x => x.loaded).length, '/', before.length);

  // 逐段滚动到底
  console.log('=== scrolling through page ===');
  for (let step = 0; step < 12; step++) {
    await ev(`window.scrollBy(0, 400)`);
    await sleep(450);
  }
  await sleep(2500);

  console.log('=== AFTER scroll ===');
  const after = JSON.parse(await ev(snap));
  console.log(JSON.stringify(after.filter(x => !x.loaded), null, 1));
  console.log('loaded count:', after.filter(x => x.loaded).length, '/', after.length);

  console.log('=== video box detail ===');
  console.log(await ev(`(()=>{
    const b=document.querySelector('.lg-photo-box.is-video');
    if(!b) return 'none';
    const el=b.querySelector('img,video');
    return JSON.stringify({tag:el.tagName, cls:el.className, src:el.currentSrc||el.src,
      complete: el.tagName==='IMG'?el.complete:null, nw: el.tagName==='IMG'?el.naturalWidth:null,
      opacity:getComputedStyle(el).opacity, filter:getComputedStyle(el).filter,
      boxRect: (()=>{const r=b.getBoundingClientRect(); return [Math.round(r.top),Math.round(r.height)];})(),
      loading: el.getAttribute('loading')});
  })()`));

  console.log('=== errors ===');
  console.log(logs.join('\n') || '(none)');
  ws.close();
})().catch(e => console.log('ERR', e.message));
