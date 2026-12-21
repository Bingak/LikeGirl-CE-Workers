// 本地 albums.php：滚动进视口后真实鼠标点击，判定媒体是否打开
const http = require('http');

function get(u) {
  return new Promise((res, rej) => {
    http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej);
  });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3] || 'http://127.0.0.1:8787/albums.php';

const EXPR_SCROLL_FIRST = [
  '(() => {',
  '  const boxes = [...document.querySelectorAll(".lg-photo-box:not(.is-video)")];',
  '  const b = boxes[0];',
  '  if (!b) return "no box";',
  '  b.scrollIntoView({ block: "center" });',
  '  return "scrolled";',
  '})()'
].join('\n');

const EXPR_TARGET = [
  '(() => {',
  '  const boxes = [...document.querySelectorAll(".lg-photo-box:not(.is-video)")];',
  '  for (const b of boxes) {',
  '    const r = b.getBoundingClientRect();',
  '    if (r.top > 120 && r.bottom < 860 && r.width > 40) {',
  '      const cx = Math.round(r.left + r.width / 2), cy = Math.round(r.top + r.height / 2);',
  '      const hit = document.elementFromPoint(cx, cy);',
  '      if (!hit) continue;',
  '      return JSON.stringify({',
  '        cx: cx, cy: cy,',
  '        w: Math.round(r.width), h: Math.round(r.height),',
  '        hitTag: hit.tagName,',
  '        hitCls: String(hit.className).slice(0, 60),',
  '        isOverlay: !!hit.closest(".lg-overlay"),',
  '        inBox: b.contains(hit),',
  '        boxIsVideo: b.classList.contains("is-video")',
  '      });',
  '    }',
  '  }',
  '  return "none";',
  '})()'
].join('\n');

const EXPR_STATE = [
  'JSON.stringify({',
  '  href: location.href,',
  '  viewImageDom: !!document.querySelector(".view-image"),',
  '  viewImageImgs: document.querySelectorAll(".view-image img").length,',
  '  dialogCount: document.querySelectorAll("dialog.lg-album-media-dialog").length,',
  '  dialogOpen: [...document.querySelectorAll("dialog")].filter(d => d.open).length,',
  '  videoModalActive: (() => { const m = document.getElementById("videoModal"); return m ? m.classList.contains("active") : null; })()',
  '})'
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
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await sleep(80);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await sleep(70);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL_ });
  await sleep(9000);

  console.log('== 滚动第一个图片格进视口 ==');
  console.log(await ev(EXPR_SCROLL_FIRST));
  await sleep(900);

  const target = await ev(EXPR_TARGET);
  console.log('== 目标 ==');
  console.log(target);

  if (target && target !== 'none') {
    const t = JSON.parse(target);
    console.log('== 点击前状态 ==');
    console.log(await ev(EXPR_STATE));
    console.log('== 真实鼠标点击 (' + t.cx + ',' + t.cy + ') ==');
    await click(t.cx, t.cy);
    await sleep(2500);
    console.log('== 点击后状态 ==');
    console.log(await ev(EXPR_STATE));
    if (logs.length) {
      console.log('== exceptions ==');
      console.log(logs.slice(0, 10).join('\n'));
    }
  }

  ws.close();
})().catch(e => console.log('ERR', e.message));
