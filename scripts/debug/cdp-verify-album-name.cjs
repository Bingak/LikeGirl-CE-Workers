// 用真实 __LG_BOOTSTRAP__.albums 验证 normalizeMapAlbum 的取值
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
  await send('Page.navigate', { url: URL_ });
  await sleep(7000);

  console.log('== bootstrap album 原始字段 ==');
  console.log(await ev(`(() => {
    const a = (window.__LG_BOOTSTRAP__ && window.__LG_BOOTSTRAP__.albums || [])[0];
    return JSON.stringify(a, null, 1);
  })()`));

  console.log('== 模拟 normalizeMapAlbum 后的字段 ==');
  console.log(await ev(`(() => {
    const list = (window.__LG_BOOTSTRAP__ && window.__LG_BOOTSTRAP__.albums) || [];
    const normalize = (album) => {
      if (!album || typeof album !== 'object') return album;
      const cover = album.thumb || album.image || album.cover || '';
      const count = Number(album.photoCount || album.count || 0) || 0;
      return Object.assign({}, album, {
        name: album.name || album.title || '',
        title: album.title || album.name || '',
        thumb: cover, image: cover, photoCount: count, count: count
      });
    };
    return JSON.stringify(list.map(a => {
      const n = normalize(a);
      return { raw_name: a.name ?? null, raw_title: a.title ?? null, name: n.name, count: n.count, cover: String(n.thumb).slice(0, 60), date: n.date, city: n.city, code: n.code };
    }), null, 1);
  })()`));

  console.log('== 旧逻辑（只读 .name）会渲染成什么 ==');
  console.log(await ev(`(() => {
    const list = (window.__LG_BOOTSTRAP__ && window.__LG_BOOTSTRAP__.albums) || [];
    return JSON.stringify(list.map(a => ({ oldRender: String(a.name), newRender: String(a.name || a.title || '') })));
  })()`));

  ws.close();
})().catch(e => console.log('ERR', e.message));
