// 用 CDP 打开一个空白页，把 .build/cover-35.jpg 画到 canvas 上按目标宽度重采样，
// 再以 JPEG 质量导出写盘。避免为了缩放去装 sharp。
const fs = require('fs');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');

const PORT = Number(process.argv[2] || 9333);
const SRC = path.resolve(process.argv[3] || '.build/cover-35.jpg');
const OUT = path.resolve(process.argv[4] || '.build/cover-35-720.jpg');
const WIDTH = Number(process.argv[5] || 720);
const QUALITY = Number(process.argv[6] || 0.82);
const MIME = process.argv[7] || 'image/jpeg';

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

(async () => {
  const targets = await getJson(`http://127.0.0.1:${PORT}/json/list`);
  const page = targets.find(t => t.type === 'page');
  if (!page) throw new Error('no page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
  let id = 0;
  const pending = new Map();
  ws.on('message', raw => {
    const msg = JSON.parse(raw);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  });
  const send = (method, params = {}) => new Promise(resolve => {
    const myId = ++id;
    pending.set(myId, resolve);
    ws.send(JSON.stringify({ id: myId, method, params }));
  });
  await new Promise(r => ws.on('open', r));
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: 'about:blank' });
  await new Promise(r => setTimeout(r, 600));

  const dataUrl = 'data:image/jpeg;base64,' + fs.readFileSync(SRC).toString('base64');
  const expr = `
    (async () => {
      const img = new Image();
      img.src = ${JSON.stringify(dataUrl)};
      await img.decode();
      const targetW = ${WIDTH};
      const targetH = Math.round(img.naturalHeight * targetW / img.naturalWidth);
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, targetW, targetH);
      return { data: canvas.toDataURL(${JSON.stringify(MIME)}, ${QUALITY}), w: targetW, h: targetH, srcW: img.naturalWidth, srcH: img.naturalHeight };
    })()
  `;
  const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails));
  const value = res.result.result.value;
  const b64 = String(value.data).split(',')[1];
  const buf = Buffer.from(b64, 'base64');
  fs.writeFileSync(OUT, buf);
  console.log(JSON.stringify({ out: OUT, bytes: buf.length, w: value.w, h: value.h, srcW: value.srcW, srcH: value.srcH }));
  ws.close();
})().catch(err => { console.error(err.message); process.exit(1); });
