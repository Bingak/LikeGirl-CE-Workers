// 看页面到底加载了什么（挑战页 or 真页面）
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3] || 'https://love.lonelybing.top/albums.php';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0';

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
    if (r.result && r.result.exceptionDetails) return 'THROW: ' + String((r.result.exceptionDetails.exception || {}).description).slice(0,300);
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Network.setUserAgentOverride', { userAgent: UA, acceptLanguage: 'zh-CN,zh;q=0.9', platform: 'Win32' });
  await send('Page.navigate', { url: 'about:blank' });
  await sleep(300);
  await send('Page.navigate', { url: URL_ });

  for (const t of [3000, 5000, 8000, 12000]) {
    await sleep(t === 3000 ? 3000 : 2000 + (t - 3000));
    console.log(t + 'ms:', await ev(`JSON.stringify({
      url: location.href, title: document.title,
      htmlLen: document.documentElement.outerHTML.length,
      bodyStart: (document.body ? document.body.innerText : '').slice(0, 120).replace(/\\s+/g,' '),
      boxes: document.querySelectorAll('.lg-photo-box').length,
      scripts: [...document.scripts].map(s=>s.src.split('/').pop()).filter(Boolean).slice(0,10),
      hasTurnstile: !!document.querySelector('iframe[src*="challenges.cloudflare"]'),
      readyState: document.readyState
    })`));
  }
  ws.close();
})().catch(e => console.log('ERR', e.message));
