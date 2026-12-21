// 遍历 EBML，检查 Duration(0x4489) 与 Cluster 长度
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
  0x1A45DFA3: 'EBML', 0x18538067: 'Segment', 0x1549A966: 'Info', 0x4489: 'Duration',
  0x2AD7B1: 'TimecodeScale', 0x4D80: 'MuxingApp', 0x5741: 'WritingApp',
  0x1F43B675: 'Cluster', 0xE7: 'Timecode', 0x1654AE6B: 'Tracks', 0xAE: 'TrackEntry',
  0x86: 'CodecID', 0x63A2: 'CodecPrivate', 0xE0: 'Video', 0xB0: 'PixelWidth', 0xBA: 'PixelHeight',
  0xE1: 'Audio', 0xB5: 'SamplingFrequency', 0x9F: 'Channels',
  0x114D9B74: 'SeekHead', 0x4DBB: 'Seek', 0x53AB: 'SeekID', 0x53AC: 'SeekPosition',
  0x1254C367: 'Tags', 0x1C53BB6B: 'Cues', 0xEC: 'Void', 0xBF: 'CRC-32',
};

function walk(b, start, end, depth, out) {
  let off = start;
  while (off < end) {
    const id = readVint(b, off, false);
    if (!id) break;
    const idEnd = off + id.len;
    const size = readVint(b, idEnd, true);
    if (!size) break;
    const dataStart = idEnd + size.len;
    let dataEnd = size.unknown ? end : Math.min(dataStart + size.val, end);
    const name = NAMES[id.val] || ('0x' + id.val.toString(16).toUpperCase());
    if (depth <= 2) out.push({ depth, name, off, sizeVal: size.val, unknown: size.unknown, dataStart, dataEnd });
    if (id.val === 0x4489) {
      const f = b.readDoubleBE ? null : null;
      let val = null;
      if (size.val === 4) val = b.readFloatBE(dataStart);
      else if (size.val === 8) val = b.readDoubleBE(dataStart);
      out.push({ depth, name: 'DurationVALUE', off, val });
    }
    const container = [0x1A45DFA3, 0x18538067, 0x1549A966, 0x1F43B675, 0x1654AE6B, 0xAE, 0xE0, 0xE1, 0x114D9B74, 0x4DBB, 0x1254C367, 0x1C53BB6B].includes(id.val);
    if (container && !size.unknown && depth < 4) walk(b, dataStart, dataEnd, depth + 1, out);
    if (size.unknown) {
      if (depth <= 2) out.push({ depth, note: 'unknown-size element, stop' });
      break;
    }
    off = dataEnd;
  }
  return out;
}

const out = walk(buf, 0, buf.length, 0, []);
for (const r of out.slice(0, 60)) console.log(JSON.stringify(r));

// Cluster 计数与前若干 cluster 的 size 是否 unknown
const clusters = out.filter(r => r.name === 'Cluster');
console.log('clusters listed:', clusters.length, 'first3:', JSON.stringify(clusters.slice(0,3)));
