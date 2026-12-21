// 解析 webm(EBML) 头部结构：打印 Segment / Info / Tracks / Cues 的位置与大小，
// 判断 Segment 是否 unknown-size、Info 里有没有 Duration(0x4489)。
const fs = require('fs');
const buf = fs.readFileSync(process.argv[2]);

function readVint(b, off, keepMarker) {
  const first = b[off];
  if (first === undefined) return null;
  let len = 1;
  for (let mask = 0x80; mask && !(first & mask); mask >>= 1) len++;
  if (len > 8) return null;
  let val = keepMarker ? first : (first & (0xff >> len));
  let allOnes = (first & (0xff >> len)) === (0xff >> len);
  for (let i = 1; i < len; i++) {
    const byte = b[off + i];
    if (byte === undefined) return null;
    val = val * 256 + byte;
    if (byte !== 0xff) allOnes = false;
  }
  return { len, value: val, unknown: allOnes };
}
function readId(b, off) {
  const first = b[off];
  if (first === undefined) return null;
  let len = 1;
  for (let mask = 0x80; mask && !(first & mask); mask >>= 1) len++;
  if (len > 4) return null;
  let val = 0;
  for (let i = 0; i < len; i++) val = val * 256 + b[off + i];
  return { len, value: val, hex: val.toString(16).toUpperCase() };
}

const NAMES = {
  '1A45DFA3': 'EBML',
  '18538067': 'Segment',
  '1549A966': 'Info',
  '2AD7B1': 'TimecodeScale',
  '4489': 'Duration',
  '4D80': 'MuxingApp',
  '5741': 'WritingApp',
  '1654AE6B': 'Tracks',
  'AE': 'TrackEntry',
  'E0': 'Video',
  'B0': 'PixelWidth',
  'BA': 'PixelHeight',
  '1C53BB6B': 'Cues',
  '114D9B74': 'SeekHead',
  '1F43B675': 'Cluster',
  'E7': 'Timecode',
};

function walk(b, start, end, depth, maxDepth) {
  let off = start;
  const out = [];
  while (off < end) {
    const id = readId(b, off);
    if (!id) break;
    const size = readVint(b, off + id.len);
    if (!size) break;
    const dataStart = off + id.len + size.len;
    const name = NAMES[id.hex] || id.hex;
    const isCluster = id.hex === '1F43B675';
    out.push({
      depth, name, hex: id.hex,
      off, dataStart,
      size: size.unknown ? 'unknown' : size.value,
      end: size.unknown ? end : Math.min(end, dataStart + size.value),
    });
    const isMaster = ['18538067', '1549A966', '1654AE6B', 'AE', 'E0', '1C53BB6B', '114D9B74', '1F43B675'].includes(id.hex);
    if (isMaster && depth < maxDepth && size.unknown) {
      out.push(...walk(b, dataStart, end, depth + 1, maxDepth));
      break;
    }
    if (isMaster && depth < maxDepth && size.value > 0 && !isCluster) {
      out.push(...walk(b, dataStart, Math.min(end, dataStart + size.value), depth + 1, maxDepth));
    }
    if (size.unknown) {
      // Cluster 未写 size 时无法线性跳过，直接停
      break;
    }
    off = dataStart + size.value;
  }
  return out;
}

const nodes = walk(buf, 0, buf.length, 0, 3);
for (const n of nodes) {
  console.log(
    ' '.repeat(n.depth * 2) + n.name.padEnd(14) +
    ' off=' + String(n.off).padStart(9) +
    ' data=' + String(n.dataStart).padStart(9) +
    ' size=' + String(n.size).padStart(10) +
    ' end=' + String(n.end).padStart(9)
  );
}
console.log('total bytes', buf.length);

// 找 Duration
const dur = nodes.find(n => n.hex === '4489');
if (dur) {
  const raw = buf.subarray(dur.dataStart, dur.dataStart + (dur.size === 'unknown' ? 0 : dur.size));
  console.log('Duration raw', raw.toString('hex'), 'len', raw.length,
    raw.length === 4 ? raw.readFloatBE(0) : raw.length === 8 ? raw.readDoubleBE(0) : '?');
} else {
  console.log('NO Duration element in Info');
}
