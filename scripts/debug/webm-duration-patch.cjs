// 给 MediaRecorder 产出的 webm 补写 EBML Duration(0x4489)，让浏览器能算出总时长、进度条可拖。
// 用法: node webm-duration-patch.cjs <in.webm> <out.webm>
const fs = require('fs');

function readVint(b, off, stripMarker) {
  const first = b[off];
  if (first === undefined) return null;
  let len = 1;
  for (let i = 0; i < 8; i++) { if (first & (0x80 >> i)) { len = i + 1; break; } }
  if (len > 8) return null;
  let val = stripMarker ? (first & (0xFF >> len)) : first;
  let unknown = stripMarker && (first & (0xFF >> len)) === (0xFF >> len);
  for (let i = 1; i < len; i++) { const c = b[off + i]; val = val * 256 + c; if (c !== 0xFF) unknown = false; }
  return { len, val, unknown };
}

function encodeSize(value, minLen) {
  let len = 1;
  while (len < 8 && value >= Math.pow(2, 7 * len) - 1) len++;
  if (minLen && len < minLen) len = minLen;
  const out = Buffer.alloc(len);
  let v = value;
  for (let i = len - 1; i >= 0; i--) { out[i] = v & 0xFF; v = Math.floor(v / 256); }
  out[0] |= (0x80 >> (len - 1));
  return out;
}

/** 扫描所有 Cluster 的 Timecode(0xE7)，取最大值作为真实时长参考。 */
function maxClusterTimecode(b) {
  let max = 0, clusters = 0, off = 0, guard = 0;
  while (off < b.length - 4 && guard++ < 5_000_000) {
    const id = readVint(b, off, false);
    if (!id) break;
    const idEnd = off + id.len;
    const size = readVint(b, idEnd, true);
    if (!size) break;
    const ds = idEnd + size.len;
    if (id.val === 0x1F43B675) {
      clusters++;
      // Cluster 内部第一个子元素通常就是 Timecode
      const cid = readVint(b, ds, false);
      if (cid && cid.val === 0xE7) {
        const csz = readVint(b, ds + cid.len, true);
        if (csz && !csz.unknown) {
          let t = 0;
          for (let i = 0; i < csz.val; i++) t = t * 256 + b[ds + cid.len + csz.len + i];
          if (t > max) max = t;
        }
      }
    }
    if (size.unknown) { off = ds; continue; }
    off = ds + size.val;
  }
  return { max, clusters };
}

function patch(inBuf, durationMs) {
  const b = inBuf;
  let infoStart = -1, infoSizeStart = -1, infoSizeLen = 0, infoDataStart = -1, infoDataEnd = -1;
  let off = 0, guard = 0;
  while (off < b.length - 4 && guard++ < 200000) {
    const id = readVint(b, off, false);
    if (!id) break;
    const idEnd = off + id.len;
    const size = readVint(b, idEnd, true);
    if (!size) break;
    const ds = idEnd + size.len;
    if (id.val === 0x1549A966) { infoStart = off; infoSizeStart = idEnd; infoSizeLen = size.len; infoDataStart = ds; infoDataEnd = ds + size.val; break; }
    if (size.unknown) { off = ds; continue; }
    off = ds + size.val;
  }
  if (infoStart < 0) return { error: 'Info element not found' };

  let p = infoDataStart, existing = -1, existingSizeLen = 0, existingSizeVal = 0;
  while (p < infoDataEnd) {
    const cid = readVint(b, p, false); if (!cid) break;
    const csz = readVint(b, p + cid.len, true); if (!csz) break;
    if (cid.val === 0x4489) { existing = p; existingSizeLen = csz.len; existingSizeVal = csz.val; break; }
    p = p + cid.len + csz.len + csz.val;
  }

  if (existing >= 0) {
    const el = Buffer.alloc(2 + existingSizeLen + existingSizeVal);
    el[0] = 0x44; el[1] = 0x89;
    encodeSize(existingSizeVal, existingSizeLen).copy(el, 2);
    if (existingSizeVal === 8) el.writeDoubleBE(durationMs, 2 + existingSizeLen);
    else if (existingSizeVal === 4) el.writeFloatBE(durationMs, 2 + existingSizeLen);
    else return { error: 'unexpected Duration size ' + existingSizeVal };
    const out = Buffer.concat([b.slice(0, existing), el, b.slice(existing + 2 + existingSizeLen + existingSizeVal)]);
    return { buffer: out, mode: 'overwrite' };
  }

  const el = Buffer.alloc(11);
  el[0] = 0x44; el[1] = 0x89; el[2] = 0x88;
  el.writeDoubleBE(durationMs, 3);
  const newInfoSize = (infoDataEnd - infoDataStart) + el.length;
  const sizeBytes = encodeSize(newInfoSize, infoSizeLen);
  const out = Buffer.concat([
    b.slice(0, infoSizeStart),
    sizeBytes,
    el,
    b.slice(infoDataStart, infoDataEnd),
    b.slice(infoDataEnd),
  ]);
  return { buffer: out, mode: 'insert' };
}

const inPath = process.argv[2], outPath = process.argv[3];
const buf = fs.readFileSync(inPath);
const tc = maxClusterTimecode(buf);
// TimecodeScale 默认 1e6 ns = 1ms，Timecode 单位即毫秒
const durationMs = tc.max > 0 ? tc.max : (Number(process.argv[4]) || 0);
console.log('input', buf.length, 'clusters', tc.clusters, 'maxTimecode', tc.max, '→ durationMs', durationMs);
const res = patch(buf, durationMs);
if (res.error) { console.log('PATCH ERROR:', res.error); process.exit(1); }
fs.writeFileSync(outPath, res.buffer);
console.log('mode', res.mode, 'output', res.buffer.length, 'delta', res.buffer.length - buf.length);

// 回读校验
const check = fs.readFileSync(outPath);
let p2 = -1, q = 0;
while (q < check.length - 4) {
  const id = readVint(check, q, false); if (!id) break;
  const size = readVint(check, q + id.len, true); if (!size) break;
  const ds = q + id.len + size.len;
  if (id.val === 0x1549A966) { p2 = ds; break; }
  if (size.unknown) { q = ds; continue; }
  q = ds + size.val;
}
if (p2 >= 0) {
  let r = p2, end = p2 + readVint(check, p2 - 1, true)?.val;
  while (r < check.length) {
    const cid = readVint(check, r, false); if (!cid) break;
    const csz = readVint(check, r + cid.len, true); if (!csz) break;
    if (cid.val === 0x4489) {
      const v = csz.val === 8 ? check.readDoubleBE(r + cid.len + csz.len) : check.readFloatBE(r + cid.len + csz.len);
      console.log('VERIFY Duration =', v, '(expected', durationMs + ')');
      break;
    }
    r = r + cid.len + csz.len + csz.val;
  }
}
