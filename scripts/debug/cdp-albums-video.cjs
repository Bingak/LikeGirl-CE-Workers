// 本地 albums.php：点视频格 → 视频弹层；点箭头 → 相册详情；点非媒体区 → 详情
const http = require('http');

function get(u) {
  return new Promise((res, rej) => {
    http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej);
  });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3] || 'http://127.0.0.1:8787/albums.php';

const EXPR_VIDEO_TARGET = [
  '(() => {',
  '  const boxes = [...document.querySelectorAll(".lg-photo-box.is-video")];',
  '  if (!boxes.length) return "none";',
  '  const b = boxes[0];',
  '  b.scrollIntoView({ block: "center" });',
  '  return "ok";',
  '})()'
].join('\n');

const EXPR_VIDEO_POINT = [
  '(() => {',
  '  const b = document.querySelector(".lg-photo-box.is-video");',
  '  if (!b) return "none";',
  '  const r = b.getBoundingClientRect();',
  '  const cx = Math.round(r.left + r.width / 2), cy = Math.round(r.top + r.height / 2);',
  '  const hit = document.elementFromPoint(cx, cy);',
  '  return JSON.stringify({ cx: cx, cy: cy, hit: hit ? hit.tagName + "." + String(hit.className).slice(0, 40) : null });',
  '})()'
].join('\n');

const EXPR_MODAL = [
  'JSON.stringify({',
  '  href: location.href,',
  '  hasModal: !!document.getElementById("videoModal"),',
  '  active: (() => { const m = document.getElementById("videoModal"); return m ? m.classList.contains("active") : null; })(),',
  '  contentShown: (() => { const c = document.querySelector(".video-modal-content"); return c ? c.classList.contains("vm-show") : null; })(),',
  '  videoEl: document.querySelectorAll("#dplayer video").length,',
  '  barWrap: document.querySelectorAll(".dplayer-bar-wrap").length,',
  '  duration: (() => { const v = document.querySelector("#dplayer video"); return v ? v.duration : null; })(),',
  '  seekable: (() => { const v = document.querySelector("#dplayer video"); if (!v || !v.seekable || !v.seekable.length) return null; return [v.seekable.start(0), v.seekable.end(0)]; })()',
  '})'
].join('\n');

const EXPR_ARROW = [
  '(() => {',
  '  const a = document.querySelector(".lg-header-action");',
  '  if (!a) return "no-arrow";',
  '  const r = a.getBoundingClientRect();',
  '  return JSON.stringify({ href: a.getAttribute("href"), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), visible: r.width > 0 });',
  '})()'
].join('\n');

(async () => {
  const list = JSON.parse(await get('http://127.0.0.1:' + PORT + '/json/list'));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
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
  await sleep(10000);

  console.log('== 滚到视频格 ==');
  console.log(await ev(EXPR_VIDEO_TARGET));
  await sleep(1200);
  const vp = await ev(EXPR_VIDEO_POINT);
  console.log('== 视频格点击点 ==');
  console.log(vp);

  if (vp && vp !== 'none') {
    const p = JSON.parse(vp);
    console.log('== 点击视频格 ==');
    await click(p.cx, p.cy);
    await sleep(4000);
    console.log(await ev(EXPR_MODAL));

    console.log('== 拖动进度条到 70% ==');
    const bar = await ev([
      '(() => {',
      '  const w = document.querySelector(".dplayer-bar-wrap");',
      '  if (!w) return "no-bar";',
      '  const r = w.getBoundingClientRect();',
      '  return JSON.stringify({ x1: Math.round(r.left + 5), y: Math.round(r.top + r.height / 2), x2: Math.round(r.left + r.width * 0.7) });',
      '})()'
    ].join('\n'));
    console.log(bar);
    if (bar && bar !== 'no-bar') {
      const b = JSON.parse(bar);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: b.x1, y: b.y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: b.x1, y: b.y, button: 'left', clickCount: 1 });
      await sleep(120);
      for (let i = 1; i <= 6; i++) {
        const x = Math.round(b.x1 + (b.x2 - b.x1) * i / 6);
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: b.y, button: 'left' });
        await sleep(70);
      }
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x2, y: b.y, button: 'left', clickCount: 1 });
      await sleep(1500);
      console.log(await ev([
        '(() => {',
        '  const v = document.querySelector("#dplayer video");',
        '  const played = document.querySelector(".dplayer-played");',
        '  return JSON.stringify({',
        '    currentTime: v ? Number(v.currentTime.toFixed(3)) : null,',
        '    duration: v ? (Number.isFinite(v.duration) ? Number(v.duration.toFixed(3)) : String(v.duration)) : null,',
        '    playedWidth: played ? played.style.width : null',
        '  });',
        '})()'
      ].join('\n')));
    }
  }

  console.log('== 关闭弹层后测箭头 ==');
  await ev('window.VideoModal && window.VideoModal.close && window.VideoModal.close(); "closed"');
  await sleep(800);
  const arrow = await ev(EXPR_ARROW);
  console.log(arrow);

  ws.close();
})().catch(e => console.log('ERR', e.message));
