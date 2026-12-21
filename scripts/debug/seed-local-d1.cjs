// 把 site/data/content/*.json 导入本地 D1，用于本地端到端验证。
// 生成 INSERT SQL，再由 wrangler d1 execute --local --file 执行。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const CONTENT_DIR = path.join(ROOT, 'site', 'data', 'content');
const SECTIONS = [
  'site', 'location', 'status', 'moments', 'albums', 'photos', 'messages',
  'events', 'milestones', 'commentSettings', 'timeline', 'articles', 'loveDays',
];

const esc = (s) => String(s).replace(/'/g, "''");
const now = new Date().toISOString();
const lines = ['CREATE TABLE IF NOT EXISTS content (section TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT);'];

let loaded = 0;
for (const section of SECTIONS) {
  const file = path.join(CONTENT_DIR, section + '.json');
  if (!fs.existsSync(file)) { console.log('skip (no file):', section); continue; }
  const raw = fs.readFileSync(file, 'utf8').trim();
  if (!raw) { console.log('skip (empty):', section); continue; }
  let value;
  try { value = JSON.parse(raw); } catch (e) { console.log('skip (bad json):', section, e.message); continue; }
  lines.push(`INSERT INTO content (section,value,updated_at) VALUES ('${esc(section)}','${esc(JSON.stringify(value))}','${now}') ON CONFLICT(section) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at;`);
  loaded += 1;
  const count = Array.isArray(value) ? value.length + ' rows' : 'object';
  console.log('load:', section, '->', count);
}

const out = path.join(ROOT, '.build', 'seed-local-d1.sql');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, lines.join('\n') + '\n', 'utf8');
console.log('---');
console.log('sections loaded:', loaded, '/', SECTIONS.length);
console.log('sql written:', out, fs.statSync(out).size, 'bytes');
