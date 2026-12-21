// 隔离测试：直接在页面里创建 <video> 加载该 URL，看元数据能否就绪
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3];
const MEDIA = process.argv[4];

(async () => {
  const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return 'THROW: ' + ((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text);
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  await sleep(5000);

  console.log('=== isolated <video> metadata probe ===');
  const out = await evalJs(`(async () => {
    const url = ${JSON.stringify(MEDIA)};
    const v = document.createElement('video');
    v.preload = 'metadata'; v.muted = true; v.crossOrigin = '';
    const events = [];
    ['loadedmetadata','loadeddata','canplay','error','stalled','suspend','abort','progress'].forEach(n =>
      v.addEventListener(n, () => events.push(n + (n==='error' && v.error ? '(' + v.error.code + ':' + v.error.message + ')' : ''))));
    v.src = url;
    document.body.appendChild(v);
    await new Promise(r => setTimeout(r, 9000));
    return JSON.stringify({
      events,
      readyState: v.readyState, networkState: v.networkState,
      duration: String(v.duration), videoWidth: v.videoWidth, videoHeight: v.videoHeight,
      error: v.error ? { code: v.error.code, message: v.error.message } : null,
      currentSrc: v.currentSrc.slice(0, 120),
      buffered: v.buffered.length ? [v.buffered.start(0), v.buffered.end(0)] : []
    }, null, 1);
  })()`);
  console.log(out);

  ws.close();
})().catch(e => console.log('ERR', e.message));
