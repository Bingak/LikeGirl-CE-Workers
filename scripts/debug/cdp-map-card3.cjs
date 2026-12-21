// 点「足迹」按钮打开地图，等 AMap 就绪后点相册标记，读弹窗标题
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

  console.log('== 点足迹按钮 ==');
  console.log(await ev(`(() => { const b = document.getElementById('lgMapOpenBtn'); if (!b) return 'no btn'; b.click(); return 'clicked'; })()`));

  // 等地图 overlay 显示并拿到尺寸
  for (let i = 0; i < 12; i += 1) {
    await sleep(1500);
    const st = await ev(`(() => {
      const o = document.getElementById('lgMapOverlay');
      const m = document.querySelector('.lg-map-modal');
      const box = document.querySelector('.lg-map');
      const cs = m ? getComputedStyle(m) : null;
      return JSON.stringify({
        overlay: o ? getComputedStyle(o).display : null,
        modalOpacity: cs ? cs.opacity : null,
        modalW: m ? m.offsetWidth : 0, modalH: m ? m.offsetHeight : 0,
        mapW: box ? box.offsetWidth : 0, mapH: box ? box.offsetHeight : 0,
        markers: document.querySelectorAll('.album-marker').length,
        markerSized: [...document.querySelectorAll('.album-marker')].filter(x => x.getBoundingClientRect().width > 0).length
      });
    })()`);
    console.log('t+' + ((i + 1) * 1.5) + 's', st);
    if (String(st).includes('"markerSized":4')) break;
  }

  console.log('== 切相册模式 ==');
  console.log(await ev(`(() => { const b = document.querySelector('.mode-btn[data-mode="albums"]'); if (!b) return 'no btn'; b.click(); return 'clicked'; })()`));
  await sleep(3000);

  console.log('== 标记状态 ==');
  console.log(await ev(`(() => {
    const ms = [...document.querySelectorAll('.album-marker')];
    return JSON.stringify(ms.map(m => { const r = m.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; }));
  })()`));

  console.log('== 点标记 ==');
  console.log(await ev(`(() => {
    const ms = [...document.querySelectorAll('.album-marker')].filter(m => m.getBoundingClientRect().width > 0);
    if (!ms.length) return 'none visible';
    const m = ms[0]; const r = m.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    m.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: cx, clientY: cy }));
    return JSON.stringify({ cx: Math.round(cx), cy: Math.round(cy) });
  })()`));
  await sleep(3000);

  console.log('== 弹窗卡片 ==');
  console.log(await ev(`(() => {
    const cards = [...document.querySelectorAll('.album-stack-card')];
    return JSON.stringify({
      cards: cards.length,
      titles: cards.map(c => (c.querySelector('.alb-title') || {}).textContent ?? null),
      counts: cards.map(c => (c.querySelector('.alb-count') || {}).textContent ?? null),
      meta: cards.map(c => [...c.querySelectorAll('.alb-text')].map(e => e.textContent)),
      expandBtn: cards.map(c => { const b = c.querySelector('.alb-expand-btn'); return b ? { code: b.dataset.albumCode, name: b.dataset.albumName } : null; })
    }, null, 1);
  })()`));

  ws.close();
})().catch(e => console.log('ERR', e.message));
