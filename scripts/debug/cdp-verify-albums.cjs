// 严格复验：设置视口 → 滚动入视 → 真实鼠标点击相册媒体格子 → 校验 ViewImage / VideoModal。
// 用法: node scripts/debug/cdp-verify-albums.cjs <port> <url> <outJson>
const http = require('http');
const fs = require('fs');

const port = Number(process.argv[2] || 9333);
const url = process.argv[3];
const outPath = process.argv[4] || '.build/verify-albums.json';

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

(async function main() {
  var targets = await httpJson('/json/list');
  var page = targets.find(function (t) { return t.type === 'page'; });
  if (!page) throw new Error('no page target');

  var WebSocket;
  try { WebSocket = require('ws'); } catch (e) { WebSocket = require('D:/Programing/LikeGirl/node_modules/ws'); }
  var ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
  var id = 0;
  var pending = new Map();
  var events = [];

  ws.on('message', function (raw) {
    var msg = JSON.parse(raw);
    if (msg.id && pending.has(msg.id)) {
      var entry = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)));
      else entry.resolve(msg.result);
      return;
    }
    events.push(msg);
  });

  function send(method, params) {
    return new Promise(function (resolve, reject) {
      var mid = ++id;
      pending.set(mid, { resolve: resolve, reject: reject });
      ws.send(JSON.stringify({ id: mid, method: method, params: params || {} }));
    });
  }

  await new Promise(function (r, j) { ws.on('open', r); ws.on('error', j); });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false
  });

  await send('Page.navigate', { url: url });

  async function evaluate(expr) {
    var res = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) return { __error: res.exceptionDetails.text };
    return res.result.value;
  }

  // 等到 .lg-photo-box 出现且 masonry 布局完成
  var waited = 0;
  while (waited < 40000) {
    var ready = await evaluate("(function(){var n=document.querySelectorAll('.lg-photo-box').length;return {rs:document.readyState,n:n,w:innerWidth,h:innerHeight};})()");
    if (ready && ready.rs === 'complete' && ready.n > 0) break;
    await sleep(1000); waited += 1000;
  }

  var report = { url: url, waitedMs: waited };

  report.env = await evaluate("(function(){return {w:innerWidth,h:innerHeight,boxes:document.querySelectorAll('.lg-photo-box').length,loaded:document.querySelectorAll('.lg-photo.loaded').length,vi:typeof (window.ViewImage&&window.ViewImage.display),vm:typeof (window.VideoModal&&window.VideoModal.open)};})()");

  // 选一个非视频、非 +N 遮罩的图片格子，滚到视口中间
  var pick = await evaluate(`(function(){
    var boxes = Array.prototype.slice.call(document.querySelectorAll('.lg-photo-box'));
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      if (b.classList.contains('is-video')) continue;
      var img = b.querySelector('img');
      if (!img) continue;
      b.scrollIntoView({block:'center'});
      var r = b.getBoundingClientRect();
      if (r.width > 20 && r.height > 20) return {index:i, x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2), w:Math.round(r.width), h:Math.round(r.height), cls:b.className};
    }
    return null;
  })()`);
  report.pick = pick;

  await sleep(600);

  if (pick) {
    report.hit = await evaluate("(function(){var el=document.elementFromPoint(" + pick.x + "," + pick.y + ");return el?{tag:el.tagName,cls:String(el.className).slice(0,90),inBox:!!el.closest('.lg-photo-box')}:null;})()");

    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pick.x, y: pick.y, button: 'none', clickCount: 0 });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pick.x, y: pick.y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pick.x, y: pick.y, button: 'left', clickCount: 1 });
    await sleep(1500);

    report.afterImageClick = await evaluate("(function(){return {href:location.href,vi:!!document.querySelector('.view-image'),viImg:document.querySelectorAll('.view-image img').length,dialogs:document.querySelectorAll('dialog.lg-album-media-dialog').length};})()");

    // 关掉 view-image，避免污染后续点击
    await evaluate("(function(){var c=document.querySelector('.view-image-close');if(c)c.click();return true;})()");
    await sleep(800);
  }

  // 视频格子：滚到视口，真实点击
  var vpick = await evaluate(`(function(){
    var b = document.querySelector('.lg-photo-box.is-video');
    if (!b) return null;
    b.scrollIntoView({block:'center'});
    var r = b.getBoundingClientRect();
    return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2), w:Math.round(r.width), h:Math.round(r.height), vu:b.dataset.videoUrl||'', vc:b.dataset.videoCover||''};
  })()`);
  report.videoPick = vpick;
  await sleep(600);

  if (vpick) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: vpick.x, y: vpick.y, button: 'none', clickCount: 0 });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: vpick.x, y: vpick.y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: vpick.x, y: vpick.y, button: 'left', clickCount: 1 });
    await sleep(4000);

    report.afterVideoClick = await evaluate(`(function(){
      var m = document.getElementById('videoModal');
      var c = m && m.querySelector('.video-modal-content');
      var v = document.querySelector('#dplayer video');
      var bar = document.querySelector('#dplayer .dplayer-bar-wrap');
      return {
        modal: !!m,
        active: !!(m && m.classList.contains('active')),
        shown: !!(c && c.classList.contains('vm-show')),
        video: !!v,
        duration: v ? v.duration : null,
        currentTime: v ? v.currentTime : null,
        seekable: v && v.seekable && v.seekable.length ? [v.seekable.start(0), v.seekable.end(0)] : null,
        barWrap: bar ? {w: Math.round(bar.getBoundingClientRect().width), x: Math.round(bar.getBoundingClientRect().left), y: Math.round(bar.getBoundingClientRect().top), h: Math.round(bar.getBoundingClientRect().height)} : null,
        paused: v ? v.paused : null
      };
    })()`);

    // 拖动进度条到 70%
    var bar = report.afterVideoClick && report.afterVideoClick.barWrap;
    if (bar && bar.w > 40) {
      var targetX = bar.x + Math.round(bar.w * 0.7);
      var targetY = bar.y + Math.round(bar.h / 2);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: bar.x + 5, y: targetY, button: 'none', clickCount: 0 });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: bar.x + 5, y: targetY, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: targetX, y: targetY, button: 'left', clickCount: 0 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: targetX, y: targetY, button: 'left', clickCount: 1 });
      await sleep(2500);
      report.afterDrag = await evaluate(`(function(){
        var v = document.querySelector('#dplayer video');
        var played = document.querySelector('#dplayer .dplayer-played');
        return {currentTime: v ? v.currentTime : null, duration: v ? v.duration : null, playedWidth: played ? played.style.width : null};
      })()`);
    }
  }

  report.errors = events.filter(function (e) {
    return e.method === 'Runtime.exceptionThrown' ||
      (e.method === 'Runtime.consoleAPICalled' && e.params && e.params.type === 'error') ||
      (e.method === 'Log.entryAdded' && e.params && e.params.entry && e.params.entry.level === 'error');
  }).map(function (e) {
    if (e.method === 'Runtime.exceptionThrown') return 'EXC ' + (e.params.exceptionDetails.exception && e.params.exceptionDetails.exception.description || e.params.exceptionDetails.text);
    if (e.method === 'Log.entryAdded') return 'LOG ' + e.params.entry.text;
    return 'CONSOLE ' + (e.params.args || []).map(function (a) { return a.value || a.description || ''; }).join(' ');
  }).slice(0, 20);

  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify(report, null, 2));
  ws.close();
  process.exit(0);
})().catch(function (e) { console.error('FAILED: ' + (e && e.stack || e)); process.exit(1); });
