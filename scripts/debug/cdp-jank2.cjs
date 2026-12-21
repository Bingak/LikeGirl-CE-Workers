// 滚动卡顿定量测量 v2：CPU 4x 降速 + Performance 指标差值 + 首次滚入未加载图片时的渐显开销。
// 用法: node scripts/debug/cdp-jank2.cjs <port> <url> [outJson]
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

const CANDIDATE_CSS = `
.lg-photo, .lg-author__avatar {
  opacity: 0;
  filter: none !important;
  transform: none !important;
  will-change: auto !important;
  transition: opacity .5s ease-out !important;
}
.lg-photo.loaded, .lg-author__avatar.loaded {
  opacity: 1;
  filter: none !important;
  transition: opacity .5s ease-out, transform .5s cubic-bezier(.25,1,.5,1) !important;
}
.lg-overlay {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  background: rgba(0,0,0,.45) !important;
}
`;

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
  await send('Page.enable'); await send('Runtime.enable'); await send('Performance.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await send('Page.navigate', { url: url });

  async function ev(expr) {
    var res = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) return { __error: (res.exceptionDetails.exception && res.exceptionDetails.exception.description) || res.exceptionDetails.text };
    return res.result.value;
  }
  async function metrics() {
    var m = await send('Performance.getMetrics');
    var o = {};
    m.metrics.forEach(function (x) { o[x.name] = x.value; });
    return o;
  }
  function delta(a, b, keys) {
    var o = {};
    keys.forEach(function (k) { o[k] = +((b[k] || 0) - (a[k] || 0)).toFixed(4); });
    return o;
  }

  var waited = 0;
  while (waited < 60000) {
    var r = await ev("(function(){return {rs:document.readyState,n:document.querySelectorAll('.lg-photo-box').length};})()");
    if (r && r.rs === 'complete' && r.n > 0) break;
    await sleep(1000); waited += 1000;
  }
  await sleep(3000);

  var out = { url: url, waitedMs: waited, cpuThrottle: 4 };

  out.layerBaseline = await ev(`(function(){
    var n = document.querySelectorAll('.lg-photo, .lg-author__avatar');
    var promoted = 0, blurred = 0, overlayBlur = 0;
    n.forEach(function(el){ var cs = getComputedStyle(el);
      if (cs.willChange !== 'auto') promoted++;
      if (cs.filter && cs.filter !== 'none') blurred++;
    });
    document.querySelectorAll('.lg-overlay').forEach(function(el){
      var cs = getComputedStyle(el);
      if ((cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== 'none')) overlayBlur++;
    });
    return {imgs: n.length, promoted: promoted, blurred: blurred, overlays: document.querySelectorAll('.lg-overlay').length, overlayBlur: overlayBlur,
      loaded: document.querySelectorAll('.lg-photo.loaded').length};
  })()`);

  // 回到顶部并把已加载状态重置：清掉 .loaded，让下次滚入重新触发渐显
  await ev(`(function(){
    window.scrollTo(0,0);
    document.querySelectorAll('.lg-photo, .lg-author__avatar').forEach(function(el){ el.classList.remove('loaded'); });
    return true;
  })()`);
  await sleep(500);

  var SCROLL = `(async function(){
    function run(durationMs, dir) {
      return new Promise(function (resolve) {
        var times = []; var longTasks = 0; var po = null;
        try { po = new PerformanceObserver(function (l) { longTasks += l.getEntries().length; }); po.observe({ entryTypes: ['longtask'] }); } catch (e) {}
        var start = performance.now(); var last = start;
        function step(now) {
          var dt = now - last; last = now; times.push(dt);
          window.scrollBy(0, dir * 60);
          if (now - start < durationMs) requestAnimationFrame(step);
          else { if (po) po.disconnect(); resolve({ times: times, longTasks: longTasks }); }
        }
        requestAnimationFrame(step);
      });
    }
    function sum(o) {
      var t = o.times.slice(2).sort(function(a,b){return a-b;});
      if (!t.length) return null;
      var pick = function(q){ return +t[Math.min(t.length-1, Math.floor(t.length*q))].toFixed(1); };
      return { frames: t.length, p50: pick(.5), p90: pick(.9), p99: pick(.99), max: +t[t.length-1].toFixed(1),
        over33: t.filter(function(v){return v>33;}).length, over50: t.filter(function(v){return v>50;}).length,
        longTasks: o.longTasks, loadedNow: document.querySelectorAll('.lg-photo.loaded').length };
    }
    var down = await run(2000, 1);
    await new Promise(function(r){ setTimeout(r, 250); });
    var up = await run(2000, -1);
    return { down: sum(down), up: sum(up) };
  })()`;

  var m0 = await metrics();
  out.baselineScroll = await ev(SCROLL);
  var m1 = await metrics();
  out.baselineCost = delta(m0, m1, ['TaskDuration', 'LayoutDuration', 'RecalcStyleDuration', 'ScriptDuration', 'LayoutCount', 'RecalcStyleCount']);

  // 注入候选 CSS 后重测
  await sleep(400);
  await ev(`(function(){
    window.scrollTo(0,0);
    document.querySelectorAll('.lg-photo, .lg-author__avatar').forEach(function(el){ el.classList.remove('loaded'); });
    var s = document.createElement('style'); s.id = 'jank-candidate';
    s.textContent = ${JSON.stringify(CANDIDATE_CSS)};
    document.head.appendChild(s);
    return true;
  })()`);
  await sleep(900);

  var m2 = await metrics();
  out.candidateScroll = await ev(SCROLL);
  var m3 = await metrics();
  out.candidateCost = delta(m2, m3, ['TaskDuration', 'LayoutDuration', 'RecalcStyleDuration', 'ScriptDuration', 'LayoutCount', 'RecalcStyleCount']);

  out.layerAfter = await ev(`(function(){
    var n = document.querySelectorAll('.lg-photo, .lg-author__avatar');
    var promoted = 0, blurred = 0;
    n.forEach(function(el){ var cs = getComputedStyle(el);
      if (cs.willChange !== 'auto') promoted++;
      if (cs.filter && cs.filter !== 'none') blurred++;
    });
    return {imgs: n.length, promoted: promoted, blurred: blurred};
  })()`);

  var text = JSON.stringify(out, null, 2);
  if (outJson) fs.writeFileSync(outJson, text);
  console.log(text);
  await send('Emulation.setCPUThrottlingRate', { rate: 1 });
  ws.close(); process.exit(0);
})().catch(function (e) { console.error('FAILED ' + (e && e.stack || e)); process.exit(1); });
