// 深挖：相册照片格点击为何无效 + ViewImage API 探测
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
  const logs = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      logs.push('[EXC] ' + ((d.exception && (d.exception.description || d.exception.value)) || d.text).slice(0, 500));
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type !== 'log') {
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
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL_ });
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    const v = JSON.parse(await evalJs(`JSON.stringify({rs:document.readyState,c:document.querySelectorAll('.lg-card').length})`));
    if (v.rs === 'complete' && v.c > 0) break;
  }
  await sleep(2500);

  console.log('=== ViewImage API ===');
  console.log(await evalJs(`JSON.stringify({ keys: Object.keys(window.ViewImage||{}), displayType: typeof (window.ViewImage||{}).display, src: (document.querySelector('script[src*="view-image"]')||{}).src })`));

  console.log('=== scroll + elementFromPoint retry ===');
  console.log(await evalJs(`(()=>{
    const b=[...document.querySelectorAll('.lg-photo-box')].find(x=>!x.classList.contains('is-video'));
    b.scrollIntoView({block:'center'});
    const img=b.querySelector('img'); const r=img.getBoundingClientRect();
    const x=r.left+r.width/2, y=r.top+r.height/2;
    const el=document.elementFromPoint(x,y);
    return JSON.stringify({x:Math.round(x),y:Math.round(y),hit:el?el.tagName+'.'+el.className:null,
      boxHasListener: !!b.onclick, vp:[innerWidth,innerHeight]});
  })()`));
  await sleep(600);

  console.log('=== call ViewImage.display directly ===');
  console.log(await evalJs(`(()=>{
    try {
      const imgs=[...document.querySelectorAll('.lg-photo-box img.lg-photo')].slice(0,3).map(i=>i.src);
      window.ViewImage.display(imgs, imgs[0]);
      return 'called ok';
    } catch(e){ return 'THROW: '+e.message; }
  })()`));
  await sleep(1200);
  console.log(await evalJs(`JSON.stringify({viDom:!!document.querySelector('.view-image'), anyNew:[...document.body.children].map(e=>e.tagName+'.'+(e.className||'')).slice(-6)})`));

  console.log('=== capture-phase listener trace on real mouse click ===');
  console.log(await evalJs(`(()=>{
    window.__trace=[];
    document.addEventListener('click', function(e){
      window.__trace.push('target='+e.target.tagName+'.'+e.target.className+' defaultPrevented='+e.defaultPrevented);
    }, true);
    return 'armed';
  })()`));
  const rect = JSON.parse(await evalJs(`(()=>{
    const b=[...document.querySelectorAll('.lg-photo-box')].find(x=>!x.classList.contains('is-video'));
    const r=b.getBoundingClientRect();
    return JSON.stringify({x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)});
  })()`));
  for (const type of ['mousePressed','mouseReleased']) {
    await send('Input.dispatchMouseEvent', { type, x: rect.x, y: rect.y, button: 'left', clickCount: 1, buttons: type==='mousePressed'?1:0 });
  }
  await sleep(1500);
  console.log(await evalJs(`JSON.stringify({trace:window.__trace, href:location.href, viDom:!!document.querySelector('.view-image'), dialogs:document.querySelectorAll('dialog').length})`));

  console.log('=== errors ===');
  console.log(logs.join('\n') || '(none)');
  ws.close();
})().catch(e => console.log('ERR', e.message, e.stack));
