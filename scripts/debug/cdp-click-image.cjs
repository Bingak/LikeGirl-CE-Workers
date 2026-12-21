// 复验相册页图片格子点击：先真实滚动（BODY 是滚动容器），再真实鼠标点击。
// 用法: node scripts/debug/cdp-click-image.cjs <port> <url> [outJson]
const http = require('http');
const fs = require('fs');

const port = Number(process.argv[2] || 9333);
const url = process.argv[3];
const outJson = process.argv[4] || '';

function httpJson(path) {
  return new Promise(function (resolve, reject) {
    http.get({ host: '127.0.0.1', port: port, path: path }, function (res) {
      var body = '';
      res.setEncoding('utf8');
      res.on('data', function (c) { body += c; });
      res.on('end', function () { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

(async function () {
  var targets = await httpJson('/json/list');
  var page = targets.find(function (t) { return t.type === 'page'; });
  var WebSocket = require('D:/Programing/LikeGirl/node_modules/ws');
  var ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
  var id = 0; var pending = new Map(); var errors = [];
  ws.on('message', function (raw) {
    var msg = JSON.parse(raw);
    if (msg.method === 'Runtime.exceptionThrown') {
      var d = msg.params.exceptionDetails;
      errors.push('EXC ' + (d.exception && d.exception.description || d.text));
    }
    if (msg.id && pending.has(msg.id)) { var e = pending.get(msg.id); pending.delete(msg.id); msg.error ? e.reject(new Error(JSON.stringify(msg.error))) : e.resolve(msg.result); }
  });
  function send(method, params) {
    return new Promise(function (resolve, reject) { var mid = ++id; pending.set(mid, { resolve: resolve, reject: reject }); ws.send(JSON.stringify({ id: mid, method: method, params: params || {} })); });
  }
  await new Promise(function (r, j) { ws.on('open', r); ws.on('error', j); });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: url });

  async function ev(expr) {
    var res = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) return { __error: (res.exceptionDetails.exception && res.exceptionDetails.exception.description) || res.exceptionDetails.text };
    return res.result.value;
  }
  var waited = 0;
  while (waited < 45000) {
    var r = await ev("(function(){return {rs:document.readyState,n:document.querySelectorAll('.lg-photo-box').length};})()");
    if (r && r.rs === 'complete' && r.n > 0) break;
    await sleep(1000); waited += 1000;
  }
  await sleep(2500);

  var out = { url: url, waitedMs: waited };

  // 1) 滚动到第 2 个非视频格子（BODY 滚动容器，用 window.scrollBy 配合 rect）
  out.scroll = await ev(`(function(){
    var boxes = Array.prototype.filter.call(document.querySelectorAll('.lg-photo-box'), function(b){ return !b.classList.contains('is-video'); });
    var b = boxes[Math.min(1, boxes.length - 1)];
    var r0 = b.getBoundingClientRect();
    window.scrollBy(0, r0.top - 300);
    var r = b.getBoundingClientRect();
    return {beforeTop: Math.round(r0.top), afterTop: Math.round(r.top), scrollY: Math.round(window.scrollY), h: Math.round(r.height), w: Math.round(r.width)};
  })()`);
  await sleep(600);

  // 2) 取中心点 + elementFromPoint
  var pt = await ev(`(function(){
    var boxes = Array.prototype.filter.call(document.querySelectorAll('.lg-photo-box'), function(b){ return !b.classList.contains('is-video'); });
    var b = boxes[Math.min(1, boxes.length - 1)];
    var r = b.getBoundingClientRect();
    var cx = Math.round(r.left + r.width / 2), cy = Math.round(r.top + r.height / 2);
    var hit = document.elementFromPoint(cx, cy);
    return {cx: cx, cy: cy, hit: hit ? {tag: hit.tagName, cls: String(hit.className).slice(0, 90)} : null,
      hasViewImage: typeof window.ViewImage === 'object' && typeof window.ViewImage.display === 'function'};
  })()`);
  out.point = pt;

  if (!pt || pt.__error || !pt.hit) { out.aborted = 'no hit point'; console.log(JSON.stringify(out, null, 2)); ws.close(); return; }

  // 3) 真实鼠标点击
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.cx, y: pt.cy, button: 'none', clickCount: 0 });
  await sleep(80);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.cx, y: pt.cy, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(60);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.cx, y: pt.cy, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(1600);

  out.afterImageClick = await ev(`(function(){
    var vi = document.querySelector('.view-image');
    var imgs = vi ? vi.querySelectorAll('img') : [];
    return {href: location.href, viDom: !!vi,
      viVisible: vi ? getComputedStyle(vi).display + '/' + getComputedStyle(vi).opacity : null,
      viImgs: imgs.length,
      viImgSrc: imgs.length ? String(imgs[0].getAttribute('src') || '').slice(-70) : '',
      viLoaded: imgs.length ? imgs[0].complete : null,
      dialogs: document.querySelectorAll('dialog.lg-album-media-dialog').length};
  })()`);

  // 4) 关闭图片查看器
  await ev(`(function(){ var c = document.querySelector('.view-image-close'); if (c) c.click(); return true; })()`);
  await sleep(800);
  out.afterClose = await ev(`(function(){ return {viDom: !!document.querySelector('.view-image'), href: location.href}; })()`);

  out.errors = errors.slice(0, 12);
  var text = JSON.stringify(out, null, 2);
  if (outJson) fs.writeFileSync(outJson, text);
  console.log(text);
  ws.close(); process.exit(0);
})().catch(function (e) { console.error('FAILED ' + (e && e.stack || e)); process.exit(1); });
