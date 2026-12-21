const fs = require('fs');
const p = 'scripts/debug/cdp-albums-click-local.cjs';
const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
let n = 0;
for (let i = 0; i < lines.length; i++) {
  if (/^\s*\]\.join\('\\n'\)\)\);$/.test(lines[i])) {
    lines[i] = lines[i].replace(/\)\);$/, ');');
    n++;
  }
}
fs.writeFileSync(p, lines.join('\n'));
console.log('fixed', n);
