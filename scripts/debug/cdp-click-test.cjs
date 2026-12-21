// 真实交互测试：相册卡片点击 + 视频弹窗进度条拖动
// 用法: node scripts/debug/cdp-click-test.cjs <port> <url> <outJson>
const http = require('http');
const fs = require('fs');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3];
const OUT = process.argv[4];

(async () => {
  const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  const events = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    else if (m.method === 'Page.frameNavigated') events.push(m.params.frame.url);
  };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return { err: r.result.exceptionDetails.text };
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

  const out = { url: URL_, events: [] };

  // ---------- 1) 点击非 overlay 的照片格（真实鼠标事件） ----------
  const rect = JSON.parse(await evalJs(`(()=>{
    const b=[...document.querySelectorAll('.lg-photo-box')].find(x=>!x.querySelector('.lg-overlay') && !x.classList.contains('is-video'));
    if(!b) return JSON.stringify(null);
    const img=b.querySelector('img');
    const r=img.getBoundingClientRect();
    return JSON.stringify({x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),w:Math.round(r.width),h:Math.round(r.height),tag:img.tagName});
  })()`));
  out.imageBox = rect;
  if (rect) {
    const before = await evalJs('location.href');
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x: rect.x, y: rect.y, button: 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0 });
    }
    await sleep(1200);
    out.imageClick = {
      before,
      after: await evalJs('location.href'),
      viewImageDom: await evalJs(`!!document.querySelector('.view-image, #viewImage, .viewer, .view-image-container')`),
      dialog: await evalJs(`!!document.querySelector('dialog.lg-album-media-dialog')`)
    };
    if (out.imageClick.after !== before) {
      // 已经跳走，回到相册页继续测视频
      await send('Page.navigate', { url: URL_ });
      for (let i = 0; i < 40; i++) { await sleep(1000); const v = JSON.parse(await evalJs(`JSON.stringify({rs:document.readyState,c:document.querySelectorAll('.lg-card').length})`)); if (v.rs === 'complete' && v.c > 0) break; }
      await sleep(1500);
    } else {
      await evalJs(`(document.querySelector('dialog.lg-album-media-dialog')||{close(){}}).close(); document.querySelectorAll('dialog.lg-album-media-dialog').forEach(d=>d.remove());`);
    }
  }

  // ---------- 2) 点击视频封面 → 弹窗 ----------
  const vrect = JSON.parse(await evalJs(`(()=>{
    const b=document.querySelector('.lg-photo-box.is-video');
    if(!b) return JSON.stringify(null);
    const r=b.getBoundingClientRect();
    return JSON.stringify({x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)});
  })()`));
  out.videoBox = vrect;
  if (vrect) {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x: vrect.x, y: vrect.y, button: 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0 });
    }
    await sleep(3500);
    out.videoClick = JSON.parse(await evalJs(`(()=>{
      const m=document.getElementById('videoModal');
      const v=document.querySelector('#dplayer video');
      return JSON.stringify({
        modal: !!m, active: m?m.classList.contains('active'):null,
        contentShown: !!document.querySelector('.video-modal-content.vm-show'),
        video: !!v, dur: v && isFinite(v.duration)?+v.duration.toFixed(2):null,
        cur: v?+v.currentTime.toFixed(2):null,
        barWrap: !!document.querySelector('.dplayer-bar-wrap'),
        barRect: (()=>{const b=document.querySelector('.dplayer-bar-wrap'); if(!b) return null; const r=b.getBoundingClientRect(); return [Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)];})()
      });
    })()`));
  }

  // ---------- 3) 拖动进度条到 70% ----------
  if (out.videoClick && out.videoClick.barRect && out.videoClick.dur) {
    const [bx, by, bw, bh] = out.videoClick.barRect;
    const y = by + Math.round(bh / 2);
    const startX = bx + 4;
    const targetX = bx + Math.round(bw * 0.7);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: startX, y, button: 'left', clickCount: 1, buttons: 1 });
    await sleep(120);
    for (let i = 1; i <= 6; i++) {
      const x = startX + Math.round((targetX - startX) * i / 6);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
      await sleep(90);
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: targetX, y, button: 'left', clickCount: 1, buttons: 0 });
    await sleep(1500);
    out.seek = JSON.parse(await evalJs(`(()=>{
      const v=document.querySelector('#dplayer video');
      const played=document.querySelector('.dplayer-played');
      const wrap=document.querySelector('.dplayer-bar-wrap');
      return JSON.stringify({
        cur: v?+v.currentTime.toFixed(2):null,
        dur: v&&isFinite(v.duration)?+v.duration.toFixed(2):null,
        playedWidth: played?played.style.width:null,
        wrapWidth: wrap?Math.round(wrap.getBoundingClientRect().width):null,
        moveBar: (window.__dp && window.__dp.moveBar)
      });
    })()`));
  }

  fs.writeFileSync(OUT, JSON.stringify(out, null, 1), 'utf8');
  console.log(JSON.stringify(out, null, 1));
  ws.close();
})().catch(e => console.log('ERR', e.message, e.stack));
