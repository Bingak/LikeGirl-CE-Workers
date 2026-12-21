// 本地 albums.php：真实鼠标点击相册图片格 / 视频格，判定媒体是否打开
const http = require('http');

function get(u) {
  return new Promise((res, rej) => {
    http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej);
  });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3] || 'http://127.0.0.1:8787/albums.php';

const EXPR_SKELETON = [
  'JSON.stringify({',
  '  url: location.href,',
  '  cards: document.querySelectorAll(".lg-card").length,',
  '  boxes: document.querySelectorAll(".lg-photo-box").length,',
  '  loadedPhotos: document.querySelectorAll(".lg-photo.loaded").length,',
  '  videoBoxes: document.querySelectorAll(".lg-photo-box.is-video").length,',
  '  overlays: document.querySelectorAll(".lg-overlay").length,',
  '  hasViewImage: typeof window.ViewImage,',
  '  hasVideoModal: typeof window.VideoModal,',
  '  hasMasonry: typeof window.Masonry,',
  '  cols: document.querySelectorAll(".lg-masonry-col").length,',
  '  vw: innerWidth, vh: innerHeight',
  '})'
].join('\n');

const EXPR_GEOM = [
  '(() => {',
  '  const boxes = [...document.querySelectorAll(".lg-photo-box:not(.is-video)")];',
  '  return JSON.stringify(boxes.slice(0, 4).map(b => {',
  '    const r = b.getBoundingClientRect();',
  '    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;',
  '    const hit = document.elementFromPoint(cx, cy);',
  '    return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height),',
  '      cx: Math.round(cx), cy: Math.round(cy),',
  '      hit: hit ? hit.tagName + "." + String(hit.className).slice(0, 40) : null,',
  '      inBox: hit ? b.contains(hit) : false };',
  '  }), null, 1);',
  '})()'
].join('\n');

const EXPR_TARGET = [
  '(() => {',
  '  const boxes = [...document.querySelectorAll(".lg-photo-box:not(.is-video)")];',
  '  for (const b of boxes) {',
  '    const r = b.getBoundingClientRect();',
  '    if (r.top > 100 && r.top < 700 && r.width > 40) {',
  '      const cx = Math.round(r.left + r.width / 2), cy = Math.round(r.top + r.height / 2);',
  '      const hit = document.elementFromPoint(cx, cy);',
  '      if (hit && !hit.closest(".lg-overlay")) {',
  '        return JSON.stringify({ cx: cx, cy: cy, w: Math.round(r.width), h: Math.round(r.height), hit: hit.tagName + "." + String(hit.className).slice(0, 40) });',
  '      }',
  '    }',
  '  }',
  '  return "none";',
  '})()'
].join('\n');

const EXPR_AFTER_CLICK = [
  'JSON.stringify({',
  '  href: location.href,',
  '  viewImageDom: !!document.querySelector(".view-image"),',
  '  viewImageImgs: document.querySelectorAll(".view-image img").length,',
  '  dialogs: document.querySelectorAll("dialog.lg-album-media-dialog").length,',
  '  dialogOpen: [...document.querySelectorAll("dialog")].filter(d => d.open).length',
  '})'
].join('\n');

const EXPR_VIDEO = [
  '(() => {',
  '  const v = [...document.querySelectorAll(".lg-photo-box.is-video")];',
  '  return JSON.stringify(v.map(b => {',
  '    const img = b.querySelector("img.lg-photo");',
  '    const r = b.getBoundingClientRect();',
  '    return { w: Math.round(r.width), h: Math.round(r.height),',
  '      hasImg: !!img, cls: img ? img.className : null,',
  '      complete: img ? img.complete : null, nw: img ? img.naturalWidth : null,',
  '      op: img ? getComputedStyle(img).opacity : null, src: img ? img.getAttribute("src") : null };',
  '  }), null, 1);',
  '})()'
].join('\n');

(async () => {
  const list = JSON.parse(await get('http://127.0.0.1:' + PORT + '/json/list'));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  const logs = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') {
      logs.push('EXC:' + String(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300));
    }
  };
  await new Promise(r => { ws.onopen = r; });
  const send = (m, p) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) {
      return 'THROW: ' + String(r.result.exceptionDetails.exception?.description || '').slice(0, 400);
    }
    return r.result?.result?.value;
  };
  const click = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await sleep(60);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL_ });
  await sleep(9000);

  console.log('== 页面骨架 ==');
  console.log(await ev(EXPR_SKELETON));

  console.log('== 图片格几何与命中 ==');
  console.log(await ev(EXPR_GEOM));

  const target = await ev(EXPR_TARGET);
  console.log('== 目标 ==', target);

  if (target && target !== 'none') {
    const t = JSON.parse(target);
    console.log('== 真实鼠标点击 ==');
    await click(t.cx, t.cy);
    await sleep(2500);
    console.log(await ev(EXPR_AFTER_CLICK));
  }

  console.log('== 视频格状态 ==');
  console.log(await ev(EXPR_VIDEO));

  if (logs.length) {
    console.log('== exceptions ==');
    console.log(logs.slice(0, 10).join('\n'));
  }
  ws.close();
})().catch(e => console.log('ERR', e.message));
