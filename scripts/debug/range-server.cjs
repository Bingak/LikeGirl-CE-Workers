// 本地静态服务器（带 Range），用于验证打补丁后的 webm
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = process.argv[2] || '.build';
const PORT = Number(process.argv[3] || 8777);

const MIME = { '.webm': 'video/webm', '.mp4': 'video/mp4', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript' };

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const file = path.join(ROOT, decodeURIComponent(u.pathname).replace(/^\/+/, ''));
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found');
  }
  const size = fs.statSync(file).size;
  const ct = MIME[path.extname(file)] || 'application/octet-stream';
  const range = req.headers.range;
  const base = {
    'Content-Type': ct,
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Range',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
  };
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (m) {
      let start = m[1] === '' ? size - Number(m[2]) : Number(m[1]);
      let end = m[1] === '' ? size - 1 : (m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1));
      if (!Number.isFinite(start) || start >= size) {
        res.writeHead(416, { ...base, 'Content-Range': `bytes */${size}`, 'Content-Length': '0' }); return res.end();
      }
      const len = end - start + 1;
      res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(len) });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
  }
  res.writeHead(200, { ...base, 'Content-Length': String(size) });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log('serving', ROOT, 'on', PORT));
