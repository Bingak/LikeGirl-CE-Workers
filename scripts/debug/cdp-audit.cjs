// 审计脚本：连上已开 --remote-debugging-port 的 Edge，抓取线上页面真实渲染状态
// 用法: node scripts/debug/cdp-audit.cjs <port> <url> <outJson>
const http = require('http');
const fs = require('fs');

function get(u) {
  return new Promise((res, rej) => {
    http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej);
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3];
const OUT = process.argv[4];

(async () => {
  const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
  const page = list.find(t => t.type === 'page');
  if (!page) { console.log('no page target'); return; }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => {
    const i = ++id; pend.set(i, r);
    ws.send(JSON.stringify({ id: i, method: m, params: p }));
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Page.navigate', { url: URL_ });
  // 线上页面加载极慢（15s 才渲染完卡片），必须等 readyState=complete 且卡片出现
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    const st = await send('Runtime.evaluate', {
      expression: `JSON.stringify({rs:document.readyState,c:document.querySelectorAll('.lgnewui-time-line-card,.lg-card').length})`,
      returnByValue: true
    });
    const v = JSON.parse(st.result.result.value);
    if (v.rs === 'complete' && v.c > 0) break;
  }
  await sleep(1500);

  const r = await send('Runtime.evaluate', {
    expression: `(async()=>{
      const out = { url: location.href, title: document.title };
      const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));

      // ---- 时间轴 ----
      out.tl = {};
      out.tl.cards = document.querySelectorAll('.lgnewui-time-line-card').length;
      const av = document.querySelector('.lg-author__avatar');
      if (av) {
        const cs = getComputedStyle(av);
        out.tl.avatar = { src: av.getAttribute('src'), complete: av.complete, nw: av.naturalWidth,
          cls: av.className, opacity: cs.opacity, filter: cs.filter, w: cs.width, h: cs.height,
          display: cs.display, rect: (r=>[Math.round(r.width),Math.round(r.height)])(av.getBoundingClientRect()) };
      }
      const sigs = [...document.querySelectorAll('.lgnewui-time-line-signature')].map(e=>({
        text: e.textContent, font: getComputedStyle(e).fontFamily, size: getComputedStyle(e).fontSize }));
      out.tl.signatures = sigs;
      out.tl.footers = document.querySelectorAll('.lgnewui-time-line-card-footer').length;
      out.tl.videoCards = document.querySelectorAll('.lgnewui-time-line-media-container.video-player').length;
      out.tl.videoAttrs = [...document.querySelectorAll('[data-video-url]')].map(e=>({
        url: e.getAttribute('data-video-url'), cover: e.getAttribute('data-video-cover'),
        h: Math.round(e.getBoundingClientRect().height) }));
      out.tl.authors = window.TIMELINE_AUTHORS ? Object.keys(window.TIMELINE_AUTHORS).map(k=>({
        k, name: window.TIMELINE_AUTHORS[k].name, avatar: window.TIMELINE_AUTHORS[k].avatar })) : null;

      // ---- 相册 ----
      out.al = {};
      out.al.cards = document.querySelectorAll('.lg-card').length;
      out.al.photos = document.querySelectorAll('.lg-photo-box').length;
      const boxes = [...document.querySelectorAll('.lg-photo-box')].slice(0, 12);
      out.al.samples = boxes.map(b=>{
        const img = b.querySelector('img.lg-photo');
        const vid = b.querySelector('video.lg-photo');
        const el = img || vid;
        const cs = el ? getComputedStyle(el) : null;
        return {
          isVideo: b.classList.contains('is-video'),
          tag: el ? el.tagName : null,
          src: el ? (el.getAttribute('src')||'').slice(-70) : null,
          complete: el && el.tagName==='IMG' ? el.complete : null,
          nw: el && el.tagName==='IMG' ? el.naturalWidth : null,
          cls: el ? el.className : null,
          opacity: cs ? cs.opacity : null,
          boxRect: (r=>[Math.round(r.width),Math.round(r.height)])(b.getBoundingClientRect()),
          boxBg: getComputedStyle(b).backgroundColor
        };
      });
      out.al.overlays = document.querySelectorAll('.lg-overlay').length;
      out.al.loadedCount = document.querySelectorAll('.lg-photo.loaded').length;
      out.al.viewImage = typeof window.ViewImage;
      out.al.videoModal = typeof window.VideoModal;

      // 点击测试：点第一个非 overlay 的照片格
      const target = [...document.querySelectorAll('.lg-photo-box')].find(b=>!b.querySelector('.lg-overlay'));
      if (target) {
        const before = location.href;
        const img = target.querySelector('img, video');
        const r = img ? img.getBoundingClientRect() : target.getBoundingClientRect();
        const x = Math.round(r.left + r.width/2), y = Math.round(r.top + r.height/2);
        target.dispatchEvent(new MouseEvent('click', {bubbles:true, cancelable:true, clientX:x, clientY:y}));
        await sleep(400);
        out.al.clickTest = { before, after: location.href, changed: before !== location.href,
          dialogOpen: !!document.querySelector('dialog.lg-album-media-dialog'),
          viewImageOpen: !!document.querySelector('.view-image, #viewImage') };
      }
      return JSON.stringify(out);
    })()`,
    returnByValue: true, awaitPromise: true
  });

  const raw = r.result && r.result.result && r.result.result.value;
  if (typeof raw !== 'string') {
    console.log('EVAL FAIL', JSON.stringify(r).slice(0, 600));
  } else {
    fs.writeFileSync(OUT, raw, 'utf8');
    console.log('OK ->', OUT, raw.length);
  }
  ws.close();
})().catch(e => console.log('ERR', e.message));
