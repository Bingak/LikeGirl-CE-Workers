// 遍历 EBML（支持 unknown-size Segment/Cluster），检查 Duration(0x4489)
const fs = require('fs');
const buf = fs.readFileSync(process.argv[2]);
console.log('size', buf.length);

function readVint(b, off, stripMarker) {
  const first = b[off];
  if (first === undefined) return null;
  let len = 1;
  for (let i = 0; i < 8; i++) { if (first & (0x80 >> i)) { len = i + 1; break; } }
  if (len > 8) return null;
  let val = stripMarker ? (first & (0xFF >> len)) : first;
  let unknown = stripMarker && (first & (0xFF >> len)) === (0xFF >> len);
  for (let i = 1; i < len; i++) { val = val * 256 + b[off + i]; if (b[off + i] !== 0xFF) unknown = false; }
  return { len, val, unknown };
}

const NAMES = {
  0x1A45DFA3:'EBML',0x18538067:'Segment',0x1549A966:'Info',0x4489:'Duration',0x2AD7B1:'TimecodeScale',
  0x4D80:'MuxingApp',0x5741:'WritingApp',0x1F43B675:'Cluster',0xE7:'Timecode',0x1654AE6B:'Tracks',
  0xAE:'TrackEntry',0x86:'CodecID',0x63A2:'CodecPrivate',0xE0:'Video',0xB0:'PixelWidth',0xBA:'PixelHeight',
  0xE1:'Audio',0xB5:'SamplingFrequency',0x9F:'Channels',0x114D9B74:'SeekHead',0x4DBB:'Seek',
  0x53AB:'SeekID',0x53AC:'SeekPosition',0x1254C367:'Tags',0x1C53BB6B:'Cues',0xEC:'Void',0xBF:'CRC-32',
};
const CONTAINERS = new Set([0x1A45DFA3,0x18538067,0x1549A966,0x1F43B675,0x1654AE6B,0xAE,0xE0,0xE1,0x114D9B74,0x4DBB,0x1254C367,0x1C53BB6B]);

const found = { duration: null, timecodeScale: null, clusters: 0, unknownCluster: 0, seekHead: false, cues: false, codecs: [] };

function walk(start, end, depth) {
  let off = start;
  while (off < end) {
    const id = readVint(buf, off, false);
    if (!id) return;
    const idEnd = off + id.len;
    const size = readVint(buf, idEnd, true);
    if (!size) return;
    const dataStart = idEnd + size.len;
    const name = NAMES[id.val] || ('0x' + id.val.toString(16).toUpperCase());
    if (id.val === 0x4489) {
      let val = null;
      if (size.val === 4) val = buf.readFloatBE(dataStart);
      else if (size.val === 8) val = buf.readDoubleBE(dataStart);
      found.duration = val;
      console.log('Duration found at', off, '=', val, '(size', size.val + ')');
    }
    if (id.val === 0x2AD7B1) { let v = 0; for (let i = 0; i < size.val; i++) v = v * 256 + buf[dataStart + i]; found.timecodeScale = v; }
    if (id.val === 0x86) { found.codecs.push(buf.slice(dataStart, dataStart + size.val).toString('ascii')); }
    if (id.val === 0x114D9B74) found.seekHead = true;
    if (id.val === 0x1C53BB6B) found.cues = true;
    if (id.val === 0x1F43B675) { found.clusters++; if (size.unknown) found.unknownCluster++; }

    if (CONTAINERS.has(id.val)) {
      if (size.unknown) {
        // unknown-size: 只对 Segment 深入（Cluster 内部结构不影响结论）
        if (id.val === 0x18538067) { walk(dataStart, end, depth + 1); return; }
        if (id.val === 0x1F43B675) { return; } // 未知长度 Cluster 后面无法可靠定位，直接停
        return;
      }
      if (depth < 4) walk(dataStart, Math.min(dataStart + size.val, end), depth + 1);
    }
    if (size.unknown) return;
    off = dataStart + size.val;
  }
}

walk(0, buf.length, 0);
console.log(JSON.stringify(found));
