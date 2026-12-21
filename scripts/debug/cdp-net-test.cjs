// 网络 + 媒体元素深度诊断
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';
const URL_ = process.argv[3];

(async () => {
  const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  const reqs = []; const fails = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === 'Network.requestWillBeSent') {
      const u = m.params.request.url;
      if (/\.(webm|mp4|m3u8|mov)(\?|$)/i.test(u)) reqs.push({ id: m.params.requestId, url: u.slice(-60), status: null, type: m.params.type });
    }
    if (m.method === 'Network.responseReceived') {
      const r = reqs.find(x => x.id === m.params.requestId);
      if (r) { r.status = m.params.response.status; r.ct = m.params.response.headers['Content-Type'] || m.params.response.headers['content-type']; }
    }
    if (m.method === 'Network.loadingFailed') {
      const r = reqs.find(x => x.id === m.params.requestId);
      if (r) fails.push({ url: r.url, err: m.params.errorText, blocked: m.params.blockedReason });
    }
  };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return { __err: (r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text };
    return r.result.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Page.navigate', { url: URL_ });
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    const v = JSON.parse(await evalJs(`JSON.stringify({rs:document.readyState,c:document.querySelectorAll('.lg-card').length})`));
    if (v.rs === 'complete' && v.c > 0) break;
  }
  await sleep(2000);
  reqs.length = 0;

  const c = JSON.parse(await evalJs(`(()=>{
    const b=document.querySelector('.lg-photo-box.is-video');
    b.scrollIntoView({block:'center'});
    const r=b.getBoundingClientRect();
    return JSON.stringify({x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2)});
  })()`));
  await sleep(700);
  const c2 = JSON.parse(await evalJs(`(()=>{
    const b=document.querySelector('.lg-photo-box.is-video'); const r=b.getBoundingClientRect();
    return JSON.stringify({x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2)});
  })()`));
  for (const type of ['mousePressed','mouseReleased']) {
    await send('Input.dispatchMouseEvent', { type, x: c2.x, y: c2.y, button: 'left', clickCount: 1, buttons: type==='mousePressed'?1:0 });
  }
  await sleep(7000);

  console.log('=== video/audio requests ===');
  console.log(JSON.stringify(reqs, null, 1));
  console.log('=== failures ===');
  console.log(JSON.stringify(fails, null, 1));
  console.log('=== media element detail ===');
  console.log(await evalJs(`(()=>{
    const v=document.querySelector('#dplayer video');
    if(!v) return 'no video';
    return JSON.stringify({
      currentSrc: v.currentSrc, src: v.src, readyState: v.readyState, networkState: v.networkState,
      duration: String(v.duration), error: v.error? {code:v.error.code, message:v.error.message} : null,
      preload: v.preload, muted: v.muted, paused: v.paused, autoplay: v.autoplay,
      videoWidth: v.videoWidth, videoHeight: v.videoHeight,
      canPlayWebm: v.canPlayType('video/webm; codecs="vp9"'), canPlayMp4: v.canPlayType('video/mp4; codecs="avc1.42E01E"')
    });
  })()`));
  console.log('=== DPlayer instance ===');
  console.log(await evalJs(`(()=>{
    const v=document.querySelector('#dplayer video');
    const p=v && v.closest('.dplayer');
    return JSON.stringify({ hasDp: !!window.__lgDp, bar: !!document.querySelector('.dplayer-bar-wrap'),
      playedW: (document.querySelector('.dplayer-played')||{}).style ? document.querySelector('.dplayer-played').style.width : null,
      total: (()=>{try{return String(window.__lgDp? window.__lgDp.video.duration : 'n/a');}catch(e){return e.message;}})() });
  })()`));

  ws.close();
})().catch(e => console.log('ERR', e.message, e.stack));
