// 打开 about.php，切到「相册模式」，点标记，读弹窗卡片里的标题
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej); }); }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3] || 'http://127.0.0.1:8787/about.php';

(async () => {
  const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map(); const logs = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.consoleAPICalled') logs.push('console:' + m.params.type + ':' + (m.params.args || []).map(a => String(a.value ?? a.description ?? '')).join(' ').slice(0, 200));
    if (m.method === 'Runtime.exceptionThrown') logs.push('EXC:' + String(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300));
  };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) return 'THROW: ' + String(r.result.exceptionDetails.exception?.description || '').slice(0, 300);
    return r.result?.result?.value;
  };

  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL_ });
  await sleep(9000);

  console.log('== 数据通路 ==');
  console.log(await ev(`JSON.stringify({
    bootstrapAlbums: (window.__LG_BOOTSTRAP__ && window.__LG_BOOTSTRAP__.albums || []).length,
    configAlbums: (window.LGMAP_CONFIG && window.LGMAP_CONFIG.albums || []).length,
    firstConfigAlbum: (window.LGMAP_CONFIG && window.LGMAP_CONFIG.albums || [])[0] || null,
    hasLGMap: typeof window.LGMap,
    modeBtns: document.querySelectorAll('.mode-btn').length
  })`));

  // 打开地图
  console.log('== 打开地图 ==');
  console.log(await ev(`(async () => {
    const btn = document.querySelector('[data-map-trigger], .map-entry, #open-map, [data-action="open-map"]');
    if (window.LGMap && typeof window.LGMap.open === 'function') { try { window.LGMap.open({ mode: 'albums' }); return 'LGMap.open ok'; } catch (e) { return 'LGMap.open threw: ' + e.message; } }
    return 'no LGMap.open; trigger=' + (btn ? btn.className : 'none');
  })()`));
  await sleep(5000);

  console.log('== 地图 DOM ==');
  console.log(await ev(`JSON.stringify({
    mapVisible: !!document.querySelector('#map-container, .map-container, #lg-map'),
    markers: document.querySelectorAll('.album-marker').length,
    modeBtns: [...document.querySelectorAll('.mode-btn')].map(b => b.dataset.mode)
  })`));

  // 切到相册模式
  console.log('== 切相册模式 ==');
  console.log(await ev(`(() => {
    const b = document.querySelector('.mode-btn[data-mode="albums"]');
    if (!b) return 'no albums mode btn';
    b.click();
    return 'clicked';
  })()`));
  await sleep(2500);
  console.log(await ev(`JSON.stringify({ markersAfter: document.querySelectorAll('.album-marker').length })`));

  // 点第一个相册标记
  console.log('== 点标记 ==');
  console.log(await ev(`(() => {
    const m = document.querySelector('.album-marker');
    if (!m) return 'no marker';
    const r = m.getBoundingClientRect();
    m.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width/2, clientY: r.top + r.height/2 }));
    return 'dispatched at ' + Math.round(r.left) + ',' + Math.round(r.top);
  })()`));
  await sleep(2000);

  console.log('== 弹窗内容 ==');
  console.log(await ev(`(() => {
    const cards = [...document.querySelectorAll('.album-stack-card')];
    return JSON.stringify({
      cards: cards.length,
      titles: cards.map(c => { const t = c.querySelector('.alb-title'); return t ? t.textContent : null; }),
      counts: cards.map(c => { const t = c.querySelector('.alb-count'); return t ? t.textContent : null; }),
      meta: cards.map(c => [...c.querySelectorAll('.alb-text')].map(e => e.textContent)),
      cover: cards.map(c => { const e = c.querySelector('.alb-cover'); return e ? (e.style.backgroundImage || '').slice(0, 120) : null; })
    });
  })()`));

  if (logs.length) { console.log('== console/exceptions =='); console.log(logs.slice(0, 20).join('\n')); }
  ws.close();
})().catch(e => console.log('ERR', e.message));
