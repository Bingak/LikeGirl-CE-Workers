const fs = require('fs');
const src = fs.readFileSync('deploy/worker/src/api-data.generated.js', 'utf8');
const start = src.indexOf('"map_all"');
if (start < 0) { console.log('no map_all'); process.exit(0); }
// 找到 map_all 的 JSON 对象边界
const braceStart = src.indexOf('{', start);
let depth = 0, end = -1;
for (let i = braceStart; i < src.length; i += 1) {
  const ch = src[i];
  if (ch === '"') { i += 1; while (i < src.length && src[i] !== '"') { if (src[i] === '\\') i += 1; i += 1; } continue; }
  if (ch === '{') depth += 1;
  else if (ch === '}') { depth -= 1; if (depth === 0) { end = i + 1; break; } }
}
const obj = JSON.parse(src.slice(braceStart, end));
console.log('map_all keys:', Object.keys(obj));
console.log('albums count:', Array.isArray(obj.albums) ? obj.albums.length : 'n/a');
if (Array.isArray(obj.albums) && obj.albums.length) {
  console.log('first album:', JSON.stringify(obj.albums[0], null, 1));
}
