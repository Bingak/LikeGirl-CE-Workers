// 实测：MediaRecorder 能否直出 mp4，以及 mp4 产物是否有 Duration / 可 seek
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej); }); }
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
    if (r.result && r.result.exceptionDetails) return 'THROW: ' + String((r.result.exceptionDetails.exception || {}).description).slice(0, 400);
    return r.result.result.value;
  };

  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: 'about:blank' });
  await sleep(800);

  // 1) isTypeSupported 全表
  console.log('== isTypeSupported ==');
  console.log(await ev(`JSON.stringify([
    'video/mp4',
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=h264',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/x-matroska;codecs=avc1'
  ].map(t => t + ' => ' + MediaRecorder.isTypeSupported(t)), null, 1)`));

  // 2) 真录一段 2 秒 mp4，检查产物 duration / seekable
  const recTest = (mime) => `(async () => {
    const MIME = ${JSON.stringify(mime)};
    if (!MediaRecorder.isTypeSupported(MIME)) return JSON.stringify({mime: MIME, supported: false});
    const c = document.createElement('canvas'); c.width = 640; c.height = 360;
    const ctx = c.getContext('2d');
    let frame = 0;
    const timer = setInterval(() => {
      ctx.fillStyle = 'hsl(' + (frame * 12 % 360) + ',70%,50%)';
      ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = '#fff'; ctx.font = '40px sans-serif';
      ctx.fillText('f' + frame, 40, 200);
      frame++;
    }, 40);
    const stream = c.captureStream(25);
    const chunks = [];
    let rec;
    try { rec = new MediaRecorder(stream, { mimeType: MIME, videoBitsPerSecond: 800000 }); }
    catch (e) { clearInterval(timer); return JSON.stringify({mime: MIME, ctorError: String(e && e.message)}); }
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const done = new Promise(r => rec.onstop = r);
    rec.start(500);
    await new Promise(r => setTimeout(r, 2000));
    rec.stop(); await done; clearInterval(timer);
    stream.getTracks().forEach(t => t.stop());
    const blob = new Blob(chunks, { type: MIME.split(';')[0] });
    const head = new Uint8Array(await blob.slice(0, 32).arrayBuffer());
    const headHex = [...head].map(b => b.toString(16).padStart(2, '0')).join(' ');
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    v.preload = 'metadata'; v.muted = true;
    v.src = url; document.body.appendChild(v);
    await new Promise(r => { v.addEventListener('loadedmetadata', r, {once:true}); v.addEventListener('error', r, {once:true}); setTimeout(r, 6000); });
    const o = { mime: MIME, supported: true, bytes: blob.size, headHex,
      dur: String(v.duration), rs: v.readyState, w: v.videoWidth, h: v.videoHeight,
      seekable: v.seekable.length ? [v.seekable.start(0), v.seekable.end(0)] : [],
      err: v.error ? v.error.code : null };
    if (isFinite(v.duration) && v.duration > 0.5) {
      v.currentTime = v.duration * 0.7;
      await new Promise(r => setTimeout(r, 900));
      o.seek70 = +v.currentTime.toFixed(2);
    }
    v.remove(); URL.revokeObjectURL(url);
    return JSON.stringify(o);
  })()`;

  for (const m of ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9,opus']) {
    console.log('== record ' + m + ' ==');
    console.log(await ev(recTest(m)));
  }
  ws.close();
})().catch(e => console.log('ERR', e.message));
