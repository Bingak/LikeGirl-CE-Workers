// 干净环境测试相册媒体点击：真实鼠标点在照片格子中心，看是否打开 ViewImage / VideoModal
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3] || 'https://love.lonelybing.top/albums.php';

(async () => {
  const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return 'THROW: ' + String((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text).slice(0, 400);
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  // 无头 UA 会被 Cloudflare Turnstile 拦成人机挑战页，伪装成普通 Edge 桌面 UA 才能拿到真实 DOM
  await send('Network.enable');
  await send('Network.setUserAgentOverride', {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0',
    acceptLanguage: 'zh-CN,zh;q=0.9,en;q=0.8',
    platform: 'Win32',
  });
  // 全新导航，清掉上一次残留的 ViewImage 覆盖层
  await send('Page.navigate', { url: 'about:blank' });
  await sleep(500);
  await send('Page.navigate', { url: URL_ });
  await sleep(9000);

  console.log('== 环境 ==');
  console.log(await ev(`JSON.stringify({
    boxes: document.querySelectorAll('.lg-photo-box').length,
    vi: typeof (window.ViewImage||{}).display,
    vm: typeof (window.VideoModal||{}).open,
    lgPjax: typeof (window.LGPjax||{}).MasonryManager,
    sticky: !!document.querySelector('.view-image'),
    scrollH: document.documentElement.scrollHeight, vh: innerHeight
  })`));

  // 找到第一个图片格子（非视频、非 overlay），滚动到视口中央
  const info = await ev(`(() => {
    const boxes = [...document.querySelectorAll('.lg-photo-box')].filter(b => !b.classList.contains('is-video'));
    const b = boxes[0];
    if (!b) return JSON.stringify({none:true});
    b.scrollIntoView({block:'center'});
    const r = b.getBoundingClientRect();
    const cx = Math.round(r.left + r.width/2), cy = Math.round(r.top + r.height/2);
    const hit = document.elementFromPoint(cx, cy);
    return JSON.stringify({ cx, cy, w: Math.round(r.width), h: Math.round(r.height),
      hitTag: hit ? hit.tagName : null, hitCls: hit ? String(hit.className) : null,
      inBox: hit ? b.contains(hit) : false,
      imgComplete: (b.querySelector('img')||{}).complete, imgNW: (b.querySelector('img')||{}).naturalWidth,
      opacity: getComputedStyle(b.querySelector('img')||b).opacity });
  })()`);
  console.log('== 目标格子 ==', info);
  const o = JSON.parse(info);
  if (o.none) { ws.close(); return; }
  await sleep(600);

  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: o.cx, y: o.cy });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: o.cx, y: o.cy, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: o.cx, y: o.cy, button: 'left', clickCount: 1 });
  await sleep(2000);

  console.log('== 点击后 ==');
  console.log(await ev(`JSON.stringify({
    href: location.pathname + location.search,
    viewImage: !!document.querySelector('.view-image'),
    viClose: !!document.querySelector('.view-image-close'),
    viImg: (document.querySelector('.view-image img')||{}).src || null,
    dialogs: document.querySelectorAll('dialog.lg-album-media-dialog').length,
    vmActive: (document.querySelector('#videoModal')||{}).className || null
  })`));

  // 再测视频格子
  await ev(`(() => { const b = document.querySelector('.lg-photo-box.is-video'); if (b) b.scrollIntoView({block:'center'}); return 1; })()`);
  await sleep(600);
  const v = JSON.parse(await ev(`(() => {
    const b = document.querySelector('.lg-photo-box.is-video');
    if (!b) return JSON.stringify({none:true});
    const r = b.getBoundingClientRect();
    const cx = Math.round(r.left + r.width/2), cy = Math.round(r.top + r.height/2);
    const hit = document.elementFromPoint(cx, cy);
    return JSON.stringify({ cx, cy, hitTag: hit?hit.tagName:null, hitCls: hit?String(hit.className):null, inBox: hit?b.contains(hit):false,
      imgOpacity: getComputedStyle(b.querySelector('img')||b).opacity, imgComplete: (b.querySelector('img')||{}).complete });
  })()`));
  console.log('== 视频格子 ==', JSON.stringify(v));
  if (!v.none) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: v.cx, y: v.cy });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: v.cx, y: v.cy, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: v.cx, y: v.cy, button: 'left', clickCount: 1 });
    await sleep(4000);
    console.log('== 视频点击后 ==');
    console.log(await ev(`(() => {
      const m = document.querySelector('#videoModal');
      const dp = window.dp || (document.querySelector('.dplayer') ? 'dplayer-dom' : null);
      const vid = document.querySelector('#videoModal video');
      return JSON.stringify({ modal: !!m, cls: m?m.className:null, display: m?getComputedStyle(m).display:null,
        content: !!document.querySelector('.video-modal-content.vm-show'),
        hasVideo: !!vid, dur: vid?String(vid.duration):null, rs: vid?vid.readyState:null,
        seekable: vid && vid.seekable.length ? [vid.seekable.start(0), vid.seekable.end(0)] : [],
        barWrap: !!document.querySelector('.dplayer-bar-wrap') });
    })()`));
  }
  ws.close();
})().catch(e => console.log('ERR', e.message));
