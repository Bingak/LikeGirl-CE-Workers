// 验证：给 webm 的 Info 里插入/覆写 Duration(0x4489) 后，浏览器是否拿到 duration + 可 seek
const http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';

const PATCH_LIB = `
function patchWebmDuration(buf, durationMs) {
  var dv = new DataView(buf);
  function readVint(off, stripMarker) {
    var first = dv.getUint8(off), len = 1;
    for (var i = 0; i < 8; i++) { if (first & (0x80 >> i)) { len = i + 1; break; } }
    var val = stripMarker ? (first & (0xFF >> len)) : first;
    var unknown = stripMarker && (first & (0xFF >> len)) === (0xFF >> len);
    for (var j = 1; j < len; j++) { var b = dv.getUint8(off + j); val = val * 256 + b; if (b !== 0xFF) unknown = false; }
    return { len: len, val: val, unknown: unknown };
  }
  function encodeVintSize(value, minLen) {
    var len = 1;
    while (len < 8 && value >= Math.pow(2, 7 * len) - 1) len++;
    if (minLen && len < minLen) len = minLen;
    var out = new Uint8Array(len);
    var v = value;
    for (var i = len - 1; i >= 0; i--) { out[i] = v & 0xFF; v = Math.floor(v / 256); }
    out[0] |= (0x80 >> (len - 1));
    return out;
  }
  // 找 Info(0x1549A966)
  var segStart = -1, infoStart = -1, infoSizeStart = -1, infoSizeLen = 0, infoDataStart = -1, infoDataEnd = -1;
  var off = 0, guard = 0;
  while (off < buf.byteLength - 4 && guard++ < 200000) {
    var id = readVint(off, false);
    if (!id) break;
    var idEnd = off + id.len;
    var size = readVint(idEnd, true);
    if (!size) break;
    var ds = idEnd + size.len;
    if (id.val === 0x18538067) { segStart = off; off = ds; continue; } // Segment unknown size
    if (id.val === 0x1549A966) {
      infoStart = off; infoSizeStart = idEnd; infoSizeLen = size.len;
      infoDataStart = ds; infoDataEnd = ds + size.val;
      break;
    }
    if (size.unknown) { off = ds; continue; }
    off = ds + size.val;
  }
  if (infoStart < 0) return null;

  // 检查 Info 里是否已有 Duration
  var p = infoDataStart, existing = -1, existingSizeLen = 0, existingSizeVal = 0;
  while (p < infoDataEnd) {
    var cid = readVint(p, false); if (!cid) break;
    var csz = readVint(p + cid.len, true); if (!csz) break;
    if (cid.val === 0x4489) { existing = p; existingSizeLen = csz.len; existingSizeVal = csz.val; break; }
    p = p + cid.len + csz.len + csz.val;
  }

  var durationEl;
  if (existing >= 0) {
    // 覆写：Duration 通常是 float64(8B) 或 float32(4B)
    durationEl = new Uint8Array(2 + existingSizeLen + existingSizeVal);
    durationEl[0] = 0x44; durationEl[1] = 0x89;
    durationEl.set(encodeVintSize(existingSizeVal, existingSizeLen), 2);
    var ddv = new DataView(durationEl.buffer);
    if (existingSizeVal === 8) ddv.setFloat64(2 + existingSizeLen, durationMs, false);
    else if (existingSizeVal === 4) ddv.setFloat32(2 + existingSizeLen, durationMs, false);
    else return null;
    var out1 = new Uint8Array(buf.byteLength);
    out1.set(new Uint8Array(buf, 0, existing), 0);
    out1.set(durationEl, existing);
    out1.set(new Uint8Array(buf, existing + 2 + existingSizeLen + existingSizeVal), existing + durationEl.length);
    return out1;
  }
  // 插入：Duration = float64 8 字节，插入到 Info 数据区开头
  durationEl = new Uint8Array(2 + 1 + 8);
  durationEl[0] = 0x44; durationEl[1] = 0x89; durationEl[2] = 0x88; // size vint 1 byte = 8
  new DataView(durationEl.buffer).setFloat64(3, durationMs, false);

  var newInfoSizeVal = (infoDataEnd - infoDataStart) + durationEl.length;
  var newSizeBytes = encodeVintSize(newInfoSizeVal, infoSizeLen);
  var head = new Uint8Array(buf, 0, infoSizeStart);
  var tail = new Uint8Array(buf, infoDataStart);
  var rest = new Uint8Array(buf, infoDataEnd);

  var total = head.length + newSizeBytes.length + durationEl.length + tail.length + rest.length;
  var out = new Uint8Array(total);
  var o = 0;
  out.set(head, o); o += head.length;
  out.set(newSizeBytes, o); o += newSizeBytes.length;
  out.set(durationEl, o); o += durationEl.length;
  out.set(tail, o); o += tail.length;
  out.set(rest, o);
  return out;
}
`;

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
  await send('Page.navigate', { url: 'https://love.lonelybing.top/albums.php' });
  await sleep(5000);

  const script = `(async () => {
    ${PATCH_LIB}
    const TOTAL = 6650041, CHUNK = 1024 * 1024;
    const parts = []; let off = 0;
    const t0 = performance.now();
    while (off < TOTAL) {
      const end = Math.min(off + CHUNK - 1, TOTAL - 1);
      const r = await fetch('https://love.lonelybing.top/services/proxy-media?u=' + encodeURIComponent('https://img.lonelybing.top/file/Love/XiangCe/1797836580778_5c007fb93101.webm') + '&r=' + off + '-' + end).catch(e => null);
      if (!r) return JSON.stringify({ stage: 'fetch-fail (no proxy yet)', off });
      parts.push(new Uint8Array(await r.arrayBuffer()));
      off = end + 1;
    }
    const fetchMs = Math.round(performance.now() - t0);
    const total = parts.reduce((n,p)=>n+p.length,0);
    const merged = new Uint8Array(total); let cur = 0;
    for (const p of parts) { merged.set(p, cur); cur += p.length; }
    const patched = patchWebmDuration(merged.buffer, 17000);
    if (!patched) return JSON.stringify({ stage: 'patch-failed', fetchMs, total });
    const url = URL.createObjectURL(new Blob([patched], { type: 'video/webm' }));
    const v = document.createElement('video');
    v.preload = 'metadata'; v.muted = true; v.style.cssText = 'position:fixed;left:-9999px;width:200px';
    v.src = url; document.body.appendChild(v);
    await new Promise(r => { v.addEventListener('loadedmetadata', r, {once:true}); v.addEventListener('error', r, {once:true}); setTimeout(r, 8000); });
    const meta = { fetchMs, bytes: total, patchedBytes: patched.byteLength, dur: String(v.duration), rs: v.readyState, w: v.videoWidth, h: v.videoHeight };
    let seekRes = null;
    if (isFinite(v.duration) && v.duration > 1) { v.currentTime = v.duration * 0.7; await new Promise(r=>setTimeout(r,1200)); seekRes = +v.currentTime.toFixed(2); }
    meta.seekResult = seekRes;
    v.remove(); URL.revokeObjectURL(url);
    return JSON.stringify(meta);
  })()`;

  console.log(await ev(script));
  ws.close();
})().catch(e => console.log('ERR', e.message));
