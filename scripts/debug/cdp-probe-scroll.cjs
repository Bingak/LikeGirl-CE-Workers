// 诊断：为什么 scrollIntoView 后元素仍在视口外；以及哪个 .lg-photo 没拿到 .loaded。
// 用法: node scripts/debug/cdp-probe-scroll.cjs <port> <url>
const http = require('http');

const port = Number(process.argv[2] || 9333);
const url = process.argv[3];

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
  var id = 0; var pending = new Map();
  ws.on('message', function (raw) {
    var msg = JSON.parse(raw);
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
    if (res.exceptionDetails) return { __error: res.exceptionDetails.text };
    return res.result.value;
  }
  var waited = 0;
  while (waited < 40000) {
    var r = await ev("(function(){return {rs:document.readyState,n:document.querySelectorAll('.lg-photo-box').length};})()");
    if (r && r.rs === 'complete' && r.n > 0) break;
    await sleep(1000); waited += 1000;
  }
  await sleep(1500);

  var out = {};
  out.scrollEnv = await ev(`(function(){
    var se = document.scrollingElement;
    var chain = [];
    var el = document.querySelector('.lg-photo-box');
    while (el && el !== document.documentElement) {
      var cs = getComputedStyle(el);
      if (/(auto|scroll|hidden)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 4) {
        chain.push({tag: el.tagName, cls: String(el.className).slice(0,60), oy: cs.overflowY, sh: el.scrollHeight, ch: el.clientHeight});
      }
      el = el.parentElement;
    }
    return {
      innerH: innerHeight,
      scrollingEl: se ? se.tagName : null,
      seScrollTop: se ? se.scrollTop : null,
      seScrollHeight: se ? se.scrollHeight : null,
      bodyOverflow: getComputedStyle(document.body).overflowY,
      htmlOverflow: getComputedStyle(document.documentElement).overflowY,
      scrollContainers: chain
    };
  })()`);

  out.beforeScroll = await ev(`(function(){
    var b = document.querySelectorAll('.lg-photo-box')[1];
    var r = b.getBoundingClientRect();
    return {y: Math.round(r.top), scrollY: window.scrollY, seTop: document.scrollingElement.scrollTop};
  })()`);

  out.afterScrollIntoView = await ev(`(function(){
    var b = document.querySelectorAll('.lg-photo-box')[1];
    b.scrollIntoView({block:'center'});
    var r = b.getBoundingClientRect();
    return {y: Math.round(r.top), scrollY: window.scrollY, seTop: document.scrollingElement.scrollTop, innerH: innerHeight};
  })()`);

  await sleep(500);
  out.afterWait = await ev(`(function(){
    var b = document.querySelectorAll('.lg-photo-box')[1];
    var r = b.getBoundingClientRect();
    var cx = Math.round(r.left + r.width/2), cy = Math.round(r.top + r.height/2);
    var hit = document.elementFromPoint(cx, cy);
    return {y: Math.round(r.top), cx: cx, cy: cy, scrollY: window.scrollY,
      hit: hit ? {tag: hit.tagName, cls: String(hit.className).slice(0,80)} : null};
  })()`);

  out.unloaded = await ev(`(function(){
    var out = [];
    document.querySelectorAll('.lg-photo').forEach(function(img, i){
      if (img.classList.contains('loaded')) return;
      out.push({i: i, tag: img.tagName, src: String(img.currentSrc || img.src || '').slice(-60),
        complete: img.complete, nw: img.naturalWidth, op: getComputedStyle(img).opacity,
        cls: String(img.className), parentCls: String(img.parentElement && img.parentElement.className)});
    });
    return out;
  })()`);

  out.videoBoxes = await ev(`(function(){
    return Array.prototype.map.call(document.querySelectorAll('.lg-photo-box.is-video'), function(b){
      var m = b.querySelector('.lg-photo');
      return {tag: m ? m.tagName : null, cls: m ? String(m.className) : null, loaded: m ? m.classList.contains('loaded') : null,
        vu: b.dataset.videoUrl || '', vc: b.dataset.videoCover || ''};
    });
  })()`);

  console.log(JSON.stringify(out, null, 2));
  ws.close(); process.exit(0);
})().catch(function (e) { console.error('FAILED ' + (e && e.stack || e)); process.exit(1); });
