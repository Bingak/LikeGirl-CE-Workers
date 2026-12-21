// 让地图真正可见后再点相册标记，读弹窗标题
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej); }); }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3] || 'http://127.0.0.1:8787/about.php';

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
    if (r.result?.exceptionDetails) return 'THROW: ' + String(r.result.exceptionDetails.exception?.description || '').slice(0, 400);
    return r.result?.result?.value;
  };

  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL_ });
  await sleep(9000);

  // 找地图容器与开启入口
  console.log('== 地图容器结构 ==');
  console.log(await ev(`(() => {
    const cands = [...document.querySelectorAll('div')].filter(d => /map/i.test(d.id + ' ' + d.className));
    return JSON.stringify(cands.slice(0, 14).map(d => ({ id: d.id, cls: String(d.className).slice(0, 60), disp: getComputedStyle(d).display, vis: getComputedStyle(d).visibility, op: getComputedStyle(d).opacity, w: d.offsetWidth, h: d.offsetHeight })), null, 1);
  })()`));

  console.log('== 打开地图的入口按钮 ==');
  console.log(await ev(`(() => {
    const btns = [...document.querySelectorAll('button, a, [role=button]')].filter(b => /地图|map/i.test(b.id + ' ' + b.className + ' ' + (b.title || '') + ' ' + (b.getAttribute('aria-label') || '')));
    return JSON.stringify(btns.slice(0, 12).map(b => ({ tag: b.tagName, id: b.id, cls: String(b.className).slice(0, 50), txt: (b.textContent || '').trim().slice(0, 20), title: b.title })));
  })()`));

  // 直接调 open 并强制可见
  console.log('== 强制显示地图 ==');
  console.log(await ev(`(() => {
    try { window.LGMap.open({ mode: 'albums' }); } catch (e) {}
    const box = document.querySelector('#map-container, .map-container, #lg-map, #amap-container');
    if (!box) return 'no map box';
    box.style.display = 'block'; box.style.visibility = 'visible'; box.style.opacity = '1';
    let p = box.parentElement, depth = 0;
    while (p && depth < 5) {
      const cs = getComputedStyle(p);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') {
        p.style.display = 'block'; p.style.visibility = 'visible'; p.style.opacity = '1';
      }
      p = p.parentElement; depth += 1;
    }
    const r = box.getBoundingClientRect();
    return JSON.stringify({ id: box.id, cls: String(box.className).slice(0, 50), w: box.offsetWidth, h: box.offsetHeight, rect: [r.left, r.top, r.width, r.height] });
  })()`));
  await sleep(3000);

  console.log('== 相册标记位置 ==');
  console.log(await ev(`(() => {
    const ms = [...document.querySelectorAll('.album-marker')];
    return JSON.stringify(ms.map(m => { const r = m.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), vis: getComputedStyle(m).visibility }; }));
  })()`));

  console.log('== 点标记 ==');
  console.log(await ev(`(() => {
    const ms = [...document.querySelectorAll('.album-marker')].filter(m => m.getBoundingClientRect().width > 0);
    if (!ms.length) return 'no visible marker';
    const m = ms[0];
    const r = m.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    m.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: cx, clientY: cy }));
    return JSON.stringify({ cx: Math.round(cx), cy: Math.round(cy), hitTag: hit ? hit.tagName + '.' + String(hit.className).slice(0, 40) : null });
  })()`));
  await sleep(2500);

  console.log('== 弹窗卡片 ==');
  console.log(await ev(`(() => {
    const cards = [...document.querySelectorAll('.album-stack-card')];
    const win = document.querySelectorAll('.amap-info-content, .amap-info, .amap-info-wrap');
    return JSON.stringify({
      infoWindows: win.length,
      cards: cards.length,
      titles: cards.map(c => (c.querySelector('.alb-title') || {}).textContent ?? null),
      counts: cards.map(c => (c.querySelector('.alb-count') || {}).textContent ?? null),
      meta: cards.map(c => [...c.querySelectorAll('.alb-text')].map(e => e.textContent)),
      covers: cards.map(c => { const e = c.querySelector('.alb-cover'); return e ? (e.style.backgroundImage || '').slice(0, 90) : null; }),
      expandBtn: cards.map(c => { const b = c.querySelector('.alb-expand-btn'); return b ? { code: b.dataset.albumCode, name: b.dataset.albumName } : null; })
    }, null, 1);
  })()`));

  ws.close();
})().catch(e => console.log('ERR', e.message));
