// 诊断：捕获页面 console / 异常，并检查点击命中元素与监听器
// 用法: node scripts/debug/cdp-diag.cjs <port> <url>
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
    if (m.method === 'Runtime.consoleAPICalled') {
      logs.push('[console.' + m.params.type + '] ' + m.params.args.map(a => a.value !== undefined ? a.value : (a.description || a.type)).join(' ').slice(0, 300));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      logs.push('[EXC] ' + (d.exception && (d.exception.description || d.exception.value) || d.text).slice(0, 400));
    }
    if (m.method === 'Log.entryAdded') {
      logs.push('[log.' + m.params.entry.level + '] ' + String(m.params.entry.text).slice(0, 300));
    }
  };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return { __err: (r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text };
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Page.navigate', { url: URL_ });
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    const v = JSON.parse(await evalJs(`JSON.stringify({rs:document.readyState,c:document.querySelectorAll('.lg-card').length})`));
    if (v.rs === 'complete' && v.c > 0) break;
  }
  await sleep(2500);

  console.log('=== page errors so far ===');
  console.log(logs.slice(-25).join('\n') || '(none)');

  // 检查站点内容模块与卡片结构
  console.log('=== module presence ===');
  console.log(await evalJs(`JSON.stringify({
    siteContent: typeof window.LGSiteContent, lgpjax: typeof window.LGPjax,
    pageAlbums: typeof window.LGPageAlbums, viewImage: typeof window.ViewImage, videoModal: typeof window.VideoModal,
    jq: typeof window.jQuery
  })`));

  // 卡片内第一个非视频照片格的结构
  console.log('=== first image box html ===');
  console.log(String(await evalJs(`(()=>{const b=[...document.querySelectorAll('.lg-photo-box')].find(x=>!x.classList.contains('is-video'));return b?b.outerHTML.slice(0,900):'none';})()`)));

  // elementFromPoint 命中
  console.log('=== elementFromPoint at image center ===');
  console.log(await evalJs(`(()=>{
    const b=[...document.querySelectorAll('.lg-photo-box')].find(x=>!x.classList.contains('is-video'));
    const img=b.querySelector('img'); const r=img.getBoundingClientRect();
    const x=r.left+r.width/2, y=r.top+r.height/2;
    const el=document.elementFromPoint(x,y);
    return JSON.stringify({x:Math.round(x),y:Math.round(y),hit:el?el.tagName+'.'+el.className:null, insideBox:b.contains(el)});
  })()`));

  // 直接派发 click 看是否有异常
  console.log('=== dispatch synthetic click on img ===');
  console.log(await evalJs(`(()=>{
    const b=[...document.querySelectorAll('.lg-photo-box')].find(x=>!x.classList.contains('is-video'));
    const img=b.querySelector('img');
    try { img.click(); } catch(e){ return 'THROW: '+e.message; }
    return 'ok, dialog=' + !!document.querySelector('dialog.lg-album-media-dialog') + ' href=' + location.href;
  })()`));
  await sleep(1200);
  console.log(await evalJs(`JSON.stringify({href:location.href, dialogs:document.querySelectorAll('dialog').length, vi:!!document.querySelector('.view-image')})`));

  console.log('=== new errors after click ===');
  console.log(logs.slice(-15).join('\n') || '(none)');

  ws.close();
})().catch(e => console.log('ERR', e.message, e.stack));
