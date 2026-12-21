// 诊断滚动容器 + 视口内真实点击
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

  console.log('=== scroll container analysis ===');
  console.log(await evalJs(`JSON.stringify({
    vp:[innerWidth,innerHeight],
    docScrollTop: document.scrollingElement.scrollTop,
    bodyOverflow: getComputedStyle(document.body).overflow,
    bodyHeight: document.body.scrollHeight,
    htmlOverflow: getComputedStyle(document.documentElement).overflow,
    scrollLockCls: document.documentElement.className + ' | ' + document.body.className
  })`));

  // 找出真正可滚动的祖先
  console.log('=== scrollable ancestors of grid ===');
  console.log(await evalJs(`(()=>{
    const g=document.querySelector('.lg-masonry-grid'); if(!g) return 'no grid';
    const out=[]; let n=g;
    while(n && n!==document.documentElement){
      const cs=getComputedStyle(n);
      if(/auto|scroll/.test(cs.overflowY)) out.push(n.tagName+'.'+n.className+' sh='+n.scrollHeight+' ch='+n.clientHeight+' ovf='+cs.overflowY);
      n=n.parentElement;
    }
    return JSON.stringify(out);
  })()`));

  // 用 scrollIntoView 把第一个非视频图片格滚到视口内
  console.log('=== scroll target into view then measure ===');
  console.log(await evalJs(`(()=>{
    const b=[...document.querySelectorAll('.lg-photo-box')].find(x=>!x.classList.contains('is-video'));
    b.scrollIntoView({block:'center'});
    const r=b.getBoundingClientRect();
    return JSON.stringify({rect:[Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)],
      inViewport: r.top>0 && r.bottom<innerHeight,
      scrollY: window.scrollY, docTop: document.scrollingElement.scrollTop});
  })()`));
  await sleep(800);
  console.log('after 800ms:', await evalJs(`(()=>{
    const b=[...document.querySelectorAll('.lg-photo-box')].find(x=>!x.classList.contains('is-video'));
    const r=b.getBoundingClientRect();
    const cx=r.left+r.width/2, cy=r.top+r.height/2;
    const el=document.elementFromPoint(cx,cy);
    return JSON.stringify({rect:[Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)],
      scrollY:Math.round(window.scrollY), hit: el? el.tagName+'.'+el.className : null, hitInsideBox: el? b.contains(el):null});
  })()`));

  // 真实鼠标点击（坐标已确认在视口内）
  const c = JSON.parse(await evalJs(`(()=>{
    const b=[...document.querySelectorAll('.lg-photo-box')].find(x=>!x.classList.contains('is-video'));
    const r=b.getBoundingClientRect();
    return JSON.stringify({x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2)});
  })()`));
  console.log('=== real mouse click at', c, '===');
  for (const type of ['mousePressed','mouseReleased']) {
    await send('Input.dispatchMouseEvent', { type, x: c.x, y: c.y, button: 'left', clickCount: 1, buttons: type==='mousePressed'?1:0 });
  }
  await sleep(1500);
  console.log(await evalJs(`JSON.stringify({href:location.href, viewImage:!!document.querySelector('.view-image'), viVisible: (()=>{const v=document.querySelector('.view-image'); if(!v) return null; const cs=getComputedStyle(v); return cs.display+'/'+cs.visibility+'/'+cs.opacity;})(), dialogs:document.querySelectorAll('dialog').length})`));

  console.log('=== errors ===');
  console.log(logs.join('\n') || '(none)');
  ws.close();
})().catch(e => console.log('ERR', e.message, e.stack));
