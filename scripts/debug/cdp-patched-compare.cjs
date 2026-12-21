// 对比：原始 webm vs 补 Duration 后的 webm，在带 Range 的同源服务上
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';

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
    if (r.result && r.result.exceptionDetails) return 'THROW: ' + String((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text).slice(0,300);
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:8777/' });
  await sleep(1500);

  const probe = (url, label) => `(async () => {
    const v = document.createElement('video');
    v.preload='metadata'; v.muted=true; v.style.cssText='position:fixed;left:-9999px;width:200px';
    const evs=[]; ['loadedmetadata','loadeddata','canplay','durationchange','error'].forEach(n=>v.addEventListener(n,()=>evs.push(n)));
    v.src=${JSON.stringify(url)}; document.body.appendChild(v);
    await new Promise(r=>{ v.addEventListener('loadedmetadata',r,{once:true}); v.addEventListener('error',r,{once:true}); setTimeout(r,10000); });
    const o={label:${JSON.stringify(label)}, evs, rs:v.readyState, dur:String(v.duration), w:v.videoWidth, h:v.videoHeight,
      seekable: v.seekable.length?[v.seekable.start(0),v.seekable.end(0)]:[], err:v.error?v.error.code:null};
    if (isFinite(v.duration) && v.duration>1) { v.currentTime=v.duration*0.7; await new Promise(r=>setTimeout(r,1200)); o.seek70=+v.currentTime.toFixed(2); }
    v.remove(); return JSON.stringify(o);
  })()`;

  console.log('original :', await ev(probe('http://127.0.0.1:8777/album-video.webm', 'orig')));
  console.log('patched  :', await ev(probe('http://127.0.0.1:8777/album-video-patched.webm', 'patched')));
  ws.close();
})().catch(e => console.log('ERR', e.message));
