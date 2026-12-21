// 视频格点击 + 进度条拖动（视口内坐标）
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
      logs.push('[EXC] ' + ((d.exception && (d.exception.description || d.exception.value)) || d.text).slice(0, 400));
    }
    if (m.method === 'Runtime.consoleAPICalled' && ['error','warning'].includes(m.params.type)) {
      logs.push('[c.' + m.params.type + '] ' + m.params.args.map(a => a.value !== undefined ? a.value : (a.description || a.type)).join(' ').slice(0, 300));
    }
  };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return { __err: (r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text };
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    const v = JSON.parse(await evalJs(`JSON.stringify({rs:document.readyState,c:document.querySelectorAll('.lg-card').length})`));
    if (v.rs === 'complete' && v.c > 0) break;
  }
  await sleep(2000);

  // 找视频格并滚进视口
  const vc = JSON.parse(await evalJs(`(()=>{
    const b=document.querySelector('.lg-photo-box.is-video');
    if(!b) return JSON.stringify(null);
    b.scrollIntoView({block:'center'});
    return JSON.stringify({found:true});
  })()`));
  console.log('video box found:', JSON.stringify(vc));
  await sleep(900);
  const c = JSON.parse(await evalJs(`(()=>{
    const b=document.querySelector('.lg-photo-box.is-video');
    const r=b.getBoundingClientRect();
    const el=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2);
    return JSON.stringify({x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2),
      rect:[Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)],
      hit: el? el.tagName+'.'+el.className : null});
  })()`));
  console.log('click target:', JSON.stringify(c));

  for (const type of ['mousePressed','mouseReleased']) {
    await send('Input.dispatchMouseEvent', { type, x: c.x, y: c.y, button: 'left', clickCount: 1, buttons: type==='mousePressed'?1:0 });
  }
  // 分阶段观察弹窗状态
  for (const t of [400, 1200, 3000, 6000]) {
    await sleep(t === 400 ? 400 : t - (t === 1200 ? 400 : t === 3000 ? 1200 : 3000));
    console.log(`t+${t}ms:`, await evalJs(`(()=>{
      const m=document.getElementById('videoModal');
      const mc=document.querySelector('.video-modal-content');
      const v=document.querySelector('#dplayer video');
      const bar=document.querySelector('.dplayer-bar-wrap');
      return JSON.stringify({
        modal: !!m, display: m?m.style.display:null, active: m?m.classList.contains('active'):null,
        contentCls: mc?mc.className:null,
        video: !!v, rs: v?v.readyState:null, dur: v&&isFinite(v.duration)?+v.duration.toFixed(2):null,
        cur: v?+v.currentTime.toFixed(2):null, paused: v?v.paused:null,
        bar: !!bar, barRect: bar?(()=>{const r=bar.getBoundingClientRect();return [Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)];})():null,
        seekFix: bar?bar.dataset.seekFix:null
      });
    })()`));
  }

  // 拖动进度条到 70%
  const bar = JSON.parse(await evalJs(`(()=>{
    const b=document.querySelector('.dplayer-bar-wrap'); if(!b) return JSON.stringify(null);
    const r=b.getBoundingClientRect();
    return JSON.stringify({x0:Math.round(r.left)+3, x1:Math.round(r.left+r.width*0.7), y:Math.round(r.top+r.height/2), w:Math.round(r.width)});
  })()`));
  console.log('bar drag plan:', JSON.stringify(bar));
  if (bar) {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: bar.x0, y: bar.y, button: 'left', clickCount: 1, buttons: 1 });
    await sleep(100);
    for (let i = 1; i <= 8; i++) {
      const x = bar.x0 + Math.round((bar.x1 - bar.x0) * i / 8);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: bar.y, button: 'left', buttons: 1 });
      await sleep(80);
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: bar.x1, y: bar.y, button: 'left', clickCount: 1, buttons: 0 });
    await sleep(1500);
    console.log('after drag:', await evalJs(`(()=>{
      const v=document.querySelector('#dplayer video');
      const p=document.querySelector('.dplayer-played');
      const w=document.querySelector('.dplayer-bar-wrap');
      return JSON.stringify({cur: v?+v.currentTime.toFixed(2):null, dur: v&&isFinite(v.duration)?+v.duration.toFixed(2):null,
        playedW: p?p.style.width:null, wrapW: w?Math.round(w.getBoundingClientRect().width):null,
        moveBar: window.__dpMoveBar});
    })()`));
  }

  console.log('=== errors ===');
  console.log(logs.join('\n') || '(none)');
  ws.close();
})().catch(e => console.log('ERR', e.message, e.stack));
