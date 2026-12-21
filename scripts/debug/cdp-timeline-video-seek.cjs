// 本地 timeline.php：点视频卡 → 弹层 → 拖进度条到 70%，验证 mp4 可 seek
const http = require('http');

function get(u) {
  return new Promise((res, rej) => {
    http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej);
  });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3] || 'http://127.0.0.1:8787/timeline.php';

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
  await sleep(11000);

  const pt = await ev([
    '(() => {',
    '  const v = document.querySelector(".video-player[data-video-url]");',
    '  if (!v) return "no-video";',
    '  v.scrollIntoView({ block: "center" });',
    '  const r = v.getBoundingClientRect();',
    '  return JSON.stringify({ cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2), url: v.getAttribute("data-video-url") });',
    '})()'
  ].join('\n'));
  console.log('== 视频卡 ==', pt);
  if (pt && pt !== 'no-video') {
    await sleep(600);
    const p = JSON.parse(pt);
    const pt2 = await ev([
      '(() => {',
      '  const v = document.querySelector(".video-player[data-video-url]");',
      '  const r = v.getBoundingClientRect();',
      '  const cx = Math.round(r.left + r.width / 2), cy = Math.round(r.top + r.height / 2);',
      '  const hit = document.elementFromPoint(cx, cy);',
      '  return JSON.stringify({ cx: cx, cy: cy, hit: hit ? hit.tagName + "." + String(hit.className).slice(0, 40) : null });',
      '})()'
    ].join('\n'));
    console.log('== 命中 ==', pt2);
    const q = JSON.parse(pt2);
    await click(q.cx, q.cy);
    await sleep(4500);
    console.log('== 弹层状态 ==');
    console.log(await ev([
      'JSON.stringify({',
      '  active: (() => { const m = document.getElementById("videoModal"); return m ? m.classList.contains("active") : null; })(),',
      '  videoEl: document.querySelectorAll("#dplayer video").length,',
      '  duration: (() => { const v = document.querySelector("#dplayer video"); return v ? (Number.isFinite(v.duration) ? Number(v.duration.toFixed(3)) : String(v.duration)) : null; })(),',
      '  seekableEnd: (() => { const v = document.querySelector("#dplayer video"); if (!v || !v.seekable.length) return null; const e = v.seekable.end(0); return Number.isFinite(e) ? Number(e.toFixed(3)) : String(e); })()',
      '})'
    ].join('\n')));

    const bar = await ev([
      '(() => {',
      '  const w = document.querySelector(".dplayer-bar-wrap");',
      '  if (!w) return "no-bar";',
      '  const r = w.getBoundingClientRect();',
      '  return JSON.stringify({ x1: Math.round(r.left + 5), y: Math.round(r.top + r.height / 2), x2: Math.round(r.left + r.width * 0.7) });',
      '})()'
    ].join('\n'));
    console.log('== 进度条 ==', bar);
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
      await sleep(1800);
      console.log('== 拖动结果 ==');
      console.log(await ev([
        '(() => {',
        '  const v = document.querySelector("#dplayer video");',
        '  const played = document.querySelector(".dplayer-played");',
        '  const d = v ? v.duration : null;',
        '  return JSON.stringify({',
        '    currentTime: v ? Number(v.currentTime.toFixed(3)) : null,',
        '    duration: Number.isFinite(d) ? Number(d.toFixed(3)) : String(d),',
        '    ratio: (v && Number.isFinite(d) && d > 0) ? Number((v.currentTime / d).toFixed(3)) : null,',
        '    playedWidth: played ? played.style.width : null',
        '  });',
        '})()'
      ].join('\n')));
    }
  }
  ws.close();
})().catch(e => console.log('ERR', e.message));
