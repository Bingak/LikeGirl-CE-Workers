// 复验时间轴：签章节点数、video 卡片是否有 footer、字体、天气图标、头像。
// 用法: node scripts/debug/cdp-timeline-check.cjs <port> <url> [outJson]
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
      errors.push('EXC ' + ((d.exception && d.exception.description) || d.text));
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
    var r = await ev("(function(){return {rs:document.readyState,n:document.querySelectorAll('.lgnewui-time-line-card').length};})()");
    if (r && r.rs === 'complete' && r.n > 0) break;
    await sleep(1000); waited += 1000;
  }
  await sleep(2500);

  var out = { url: url, waitedMs: waited };
  out.cards = await ev(`(function(){
    return Array.prototype.map.call(document.querySelectorAll('.lgnewui-time-line-card'), function(card, i){
      var sig = card.querySelector('.lgnewui-time-line-signature');
      var avatar = card.querySelector('.lg-author__avatar');
      var wIcon = card.querySelector('[class*="ph-"]');
      var meta = card.querySelector('.lgnewui-tl-media-meta');
      var footer = card.querySelector('.lgnewui-time-line-card-footer');
      var videoEl = card.querySelector('[data-video-url]');
      var sigCs = sig ? getComputedStyle(sig) : null;
      return {
        i: i,
        hasFooter: !!footer,
        sigText: sig ? sig.textContent.trim() : null,
        sigFont: sigCs ? sigCs.fontFamily : null,
        sigSize: sigCs ? sigCs.fontSize : null,
        sigOpacity: sigCs ? sigCs.opacity : null,
        avatar: avatar ? {src: String(avatar.getAttribute('src') || '').slice(-40), loaded: avatar.classList.contains('loaded'), op: getComputedStyle(avatar).opacity, nw: avatar.naturalWidth} : null,
        weatherIconCls: wIcon ? String(wIcon.className) : null,
        hasMediaMeta: !!meta,
        mediaMetaText: meta ? meta.textContent.trim().replace(/\\s+/g, ' ').slice(0, 80) : null,
        videoUrl: videoEl ? String(videoEl.getAttribute('data-video-url')).slice(-50) : null
      };
    });
  })()`);

  out.counts = await ev(`(function(){
    return {
      cards: document.querySelectorAll('.lgnewui-time-line-card').length,
      footers: document.querySelectorAll('.lgnewui-time-line-card-footer').length,
      sigs: document.querySelectorAll('.lgnewui-time-line-signature').length,
      avatars: document.querySelectorAll('.lg-author__avatar').length,
      avatarsLoaded: document.querySelectorAll('.lg-author__avatar.loaded').length,
      videoCards: document.querySelectorAll('.videoCards').length
    };
  })()`);

  out.byText = await ev(`(function(){
    var m = document.body.innerHTML.match(/.{0,40}By .{0,40}/g);
    return m ? m.slice(0, 4) : [];
  })()`);

  out.errors = errors.slice(0, 10);
  var text = JSON.stringify(out, null, 2);
  if (outJson) fs.writeFileSync(outJson, text);
  console.log(text);
  ws.close(); process.exit(0);
})().catch(function (e) { console.error('FAILED ' + (e && e.stack || e)); process.exit(1); });
