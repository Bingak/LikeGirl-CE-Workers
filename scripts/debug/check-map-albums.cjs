// 校验 map_all.albums 的字段是否满足 lg-map.js 的读取需求
const fs = require('fs');
const raw = fs.readFileSync(process.argv[2], 'utf8');
const data = JSON.parse(raw);
const albums = data.albums || [];
console.log('albums:', albums.length);
const need = ['name', 'code', 'thumb', 'image', 'count', 'photoCount', 'city', 'coords', 'date'];
for (const [i, a] of albums.entries()) {
  const missing = need.filter((k) => a[k] === undefined || a[k] === '' || a[k] === null);
  console.log(`[${i}] name=${JSON.stringify(a.name)} title=${JSON.stringify(a.title)} code=${a.code} count=${a.count} photoCount=${a.photoCount} city=${JSON.stringify(a.city)}`);
  if (missing.length) console.log('    MISSING/EMPTY:', missing.join(', '));
  const bad = need.filter((k) => a[k] === undefined);
  if (bad.length) console.log('    ABSENT KEY:', bad.join(', '));
}
