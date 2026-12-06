import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';

const root = path.resolve('deploy/worker/assets');
const edgeCandidates = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
const edge = edgeCandidates.find(fs.existsSync);
const fixtures = JSON.parse(fs.readFileSync(path.resolve('site/data/site-content.json'), 'utf8'));
const mapFixture = {
  lovers: [{ id: 'bing', name: 'Bing', coords: [114.5391, 36.6256] }],
  moments: [{ id: 'smoke-moment', title: 'smoke moment', date: '2026-12-01', coords: [114.54, 36.62], image: '' }],
  messages: [{ id: 'smoke-message', text: 'smoke message', timestamp: '2026-12-01T00:00:00Z', coords: [114.55, 36.63] }],
  albums: [{ id: 'smoke-album', code: 'smoke', title: 'smoke album', coords: [114.56, 36.64] }],
  events: [{ id: 'smoke-event', eventname: 'smoke event', done: true, coords: [114.57, 36.65] }],
  milestones: [{ id: 'smoke-milestone', title: 'smoke milestone', date: '2026-11-30', coords: [114.59, 36.67] }],
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
async function availablePort() {
  const probe = net.createServer();
  await new Promise((resolve, reject) => probe.listen(0, '127.0.0.1', error => error ? reject(error) : resolve()));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  return port;
}
function makeServer() {
  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/services/access-beacon.php') return send(res, 204, '');
    if (u.pathname === '/services/lovelist-search.php') return send(res, 200, { code: 200, data: [] });
    if (u.pathname === '/services/random_quote.php') return send(res, 200, { code: 200, data: { text: 'Browser smoke quote' }, text: 'Browser smoke quote' });
    if (u.pathname === '/services/info-service.php') return send(res, 200, { code: 200, data: 'Browser smoke quote', text: 'Browser smoke quote' });
    if (u.pathname === '/services/weather.php') return send(res, 200, { code: 200, data: { city: '南阳', temperature: 20, text: '晴', obsTime: '2026-12-01T00:00:00Z' }, city: '南阳' });
    if (u.pathname === '/api/site-content') return send(res, 200, fixtures);
    if (u.pathname === '/assets/map-api.php') return send(res, 200, mapFixture);
    if (u.pathname === '/services/message-list.php') return send(res, 200, { code: 200, msg: '查询成功', data: { items: [], pagination: { total: 0, page: 1, limit: 10, totalPages: 0 } } });
    if (u.pathname === '/services/moments.php') return send(res, 200, { code: 200, data: [] });
    // Album detail snapshots hydrate counts through interaction.php and the
    // photo rail through photo-list.php; answer both so the shared comment UI
    // and photo rail hydrate without console 404s.
    if (u.pathname === '/services/interaction.php') return send(res, 200, { code: 200, data: { likes: 0, views: 0, comments: [], total: 0 } });
    if (u.pathname === '/services/photo-list.php') return send(res, 200, { code: 200, data: { photos: [], counts: { total: 0 }, pagination: { has_more: false, page: 1, limit: 20, total: 0 } } });
    // Engagement (likes/comments) is served by the worker Durable Object; the
    // offline smoke run answers with an empty, successful envelope so the
    // reader UI hydrates instead of logging a 404 console error.
    if (u.pathname === '/api/engagement') return send(res, 200, { code: 200, ok: true, data: { liked: false, likeCount: 0, comments: [], total: 0 } });
    // lg-perf.js bundles the DisableDevtool anti-debug guard. It detects the CDP
    // session and blocks the page, so the smoke run serves an inert stub: the
    // guard is unrelated to the public behaviour asserted here.
    if (u.pathname === '/assets/js/lg-perf.js') return send(res, 200, '/* anti-debug stub for CDP smoke runs */\n', 'text/javascript; charset=utf-8');
    let pathname;
    try { pathname = decodeURIComponent(u.pathname); } catch { return send(res, 400, 'Bad path', 'text/plain'); }
    const target = path.resolve(root, `.${pathname}`);
    if (!target.startsWith(root + path.sep) && target !== root) return send(res, 403, 'Forbidden', 'text/plain');
    let file = target;
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { missingResources.push(u.pathname); return send(res, 404, 'Not found in offline site', 'text/plain'); }
    const ext = path.extname(file).toLowerCase();
    const mime = ({ '.php': 'text/html; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ttf': 'font/ttf' })[ext] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': mime, 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
}

let server, browser, profile, baseUrl, ws, cdpId = 0, pending = new Map(), events = [], missingResources = [];
async function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++cdpId;
    pending.set(id, message => message.error ? reject(new Error(message.error.message)) : resolve(message.result));
    ws.send(JSON.stringify({ id, method, params }));
    const timer = setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`CDP timeout: ${method} id=${id} readyState=${ws?.readyState} events=${events.slice(-12).join(' | ')} missing=${missingResources.slice(-20).join(',')}`)); } }, 8000);
    const done = pending.get(id);
    pending.set(id, message => { clearTimeout(timer); done(message); });
  });
}
async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}
async function openPage(pathname) {
  // Reuse the browser's first page target: targets created through /json/new
  // can be replaced by Edge's own first-run surfaces on this host, which closes
  // the WebSocket mid-run and makes Runtime.evaluate hang.
  const targets = await (await fetch(`http://127.0.0.1:${browserPort}/json/list`)).json();
  const target = targets.find(item => item.type === 'page' && item.webSocketDebuggerUrl);
  assert.ok(target, 'headless Edge exposes a page target');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error('CDP connection timeout')), 5000); ws.onopen = () => { clearTimeout(t); resolve(); }; ws.onerror = reject; });
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id && message.error) events.push(`cdp:${message.id}:${message.error.message}`);
    if (message.id && pending.has(message.id)) { const complete = pending.get(message.id); pending.delete(message.id); complete(message); }
    if (message.method === 'Runtime.exceptionThrown') events.push(`page-error:${message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text}`);
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') events.push(`console:${message.params.entry.text}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
  await cdp('Page.navigate', { url: baseUrl + pathname });
  await delay(3500);
  return target;
}
let browserPort;

test('public smoke: A3 no-results + refresh, B1 quote reset, B4/C1/C2 page hydration', { timeout: 90000 }, async t => {
  assert.ok(edge, 'Microsoft Edge executable must be installed');
  assert.ok(fs.existsSync(path.join(root, 'lovelist.php')), 'generated lovelist.php must exist');
  server = makeServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', error => error ? reject(error) : resolve()));
  const port = server.address().port; baseUrl = `http://127.0.0.1:${port}`;
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'likegirl-edge-smoke-'));
  browserPort = await availablePort();
  // Edge 158 opens an edge://sync-confirmation-dialog page on first run, which
  // replaces the debugging page target and leaves Runtime.evaluate unanswered.
  // Suppressing sync/first-run surfaces keeps the CDP target on about:blank.
  browser = spawn(edge, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-features=msEdgeSyncConfirmation,EdgeSyncPromo,msEdgeFirstRunExperience', '--remote-allow-origins=*', `--user-data-dir=${profile}`, `--remote-debugging-port=${browserPort}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  // Edge's launcher process hands off to a child and exits 0 immediately; only a
  // non-zero exit is a real browser failure worth reporting.
  browser.on('exit', (code, signal) => { if (code) events.push(`browser-exit:${code}:${signal}`); });
  browser.on('error', error => events.push(`browser-error:${error.message}`));
  t.after(async () => {
    try { ws?.close(); } catch {}
    if (browser && !browser.killed) {
      try { spawn('taskkill', ['/pid', String(browser.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch {}
      browser.kill(); await delay(1500);
    }
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    // A surviving Edge helper can still hold the profile; the temp dir is
    // disposable, so a locked file must not fail the smoke run.
    for (let attempt = 0; attempt < 4; attempt++) {
      try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { await delay(600); }
    }
  });
  let ready = false;
  for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${browserPort}/json/version`); ready = true; break; } catch { await delay(250); } }
  assert.ok(ready, 'headless Edge CDP should start');

  await openPage('/lovelist.php');
  const page = await evaluate(`({title:document.title,search:!!document.querySelector('#search'),searchButton:!!document.querySelector('#search_btn'),firstCard:document.querySelector('#list_data .love-card .event-name')?.textContent||'',cardCount:document.querySelectorAll('#list_data .love-card').length})`);
  const doneEvents = Array.isArray(fixtures.events) ? fixtures.events.filter(e => e && e.done && Array.isArray(e.coords)) : [];
  // 内容数据被清空后清单页本来就没有卡片，这里只验证页面骨架，有已完成事件时才要求渲染出卡片。
  assert.ok(page.search && page.searchButton, `lovelist shell rendered: ${JSON.stringify(page)}`);
  if (doneEvents.length) assert.ok(page.cardCount > 0, `lovelist rendered: ${JSON.stringify(page)}`);
  await evaluate(`(()=>{const i=document.querySelector('#search');i.value='__not-a-real-item__';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#search_btn').click()})()`);
  await delay(500);
  const noResults = await evaluate(`(()=>({text:document.querySelector('.query_data')?.innerText||'',shown:!!document.querySelector('.query_data .lgnewui-no-data--search'),cardsHidden:getComputedStyle(document.querySelector('#list_data')).display==='none'}))()`);
  assert.ok(noResults.shown && /没有找到匹配的内容/.test(noResults.text) && noResults.cardsHidden, `A3 no-results state: ${JSON.stringify(noResults)}`);
  await cdp('Page.reload'); await delay(2500);
  const refreshed = await evaluate(`({cards:document.querySelectorAll('#list_data .love-card').length,search:!!document.querySelector('#search')})`);
  assert.ok(refreshed.search, `A3 direct refresh restored page: ${JSON.stringify(refreshed)}`);
  if (doneEvents.length) assert.ok(refreshed.cards > 0, `A3 direct refresh restored cards: ${JSON.stringify(refreshed)}`);

  await cdp('Page.navigate', { url: `${baseUrl}/messages.php` }); await delay(2500);
  const quoteButton = await evaluate(`(()=>{const b=document.querySelector('#lgmsgBtnQuote');return b?{text:b.innerText,html:b.innerHTML}:null})()`);
  assert.ok(quoteButton, 'B1 random-quote button exists');
  await evaluate(`document.querySelector('#lgmsgBtnQuote').click()`); await delay(3500);
  const quote = await evaluate(`(()=>({button:document.querySelector('#lgmsgBtnQuote')?.innerText||'',disabled:!!document.querySelector('#lgmsgBtnQuote')?.disabled,body:document.body.innerText.includes('Browser smoke quote'),dialogs:[...document.querySelectorAll('[role=dialog]')].map(x=>x.innerText)}))()`);
  assert.ok(!quote.disabled && !/加载中|查询中/.test(quote.button), `B1 button exits loading: ${JSON.stringify(quote)}`);

  await cdp('Page.navigate', { url: `${baseUrl}/index.php` }); await delay(2500);
  const home = await evaluate(`(()=>({title:document.title,weather:[...document.querySelectorAll('.lgnewui-home-weather-text-city')].map(e=>e.textContent.trim()),stats:[...document.querySelectorAll('.lgnewui-stats-num')].map(e=>e.textContent.trim()),statuses:[...document.querySelectorAll('.lgewui-head-avatar-status-text em')].map(e=>e.textContent.trim()),mapConfig:window.LGMAP_CONFIG?Object.keys(window.LGMAP_CONFIG):[]}))()`);
  assert.ok(home.title && home.mapConfig.length > 0, `homepage and map config loaded: ${JSON.stringify(home)}`);
  assert.ok(home.mapConfig.includes('messages'), `B4 map config includes messages: ${JSON.stringify(home.mapConfig)}`);
  const mapModes = await evaluate(`(()=>[...document.querySelectorAll('[data-map-mode],.lg-map-mode-btn,[class*=map-mode],.mode-btn[data-mode]')].map(e=>e.getAttribute('data-map-mode')||e.getAttribute('data-mode')||e.innerText.trim()).filter(Boolean))()`);
  assert.ok(mapModes.length > 0, 'B4 map mode controls are present');
  assert.ok(home.weather.some(Boolean), `C1 weather city is rendered: ${JSON.stringify(home.weather)}`);
  // 文章详情改为独立整页 page.php?id=xxx，articles.php 上不再有浮层弹窗。
  const articleSurface = await evaluate(`(()=>({
    overlay:!!document.querySelector('.lg-article-view'),
    scripts:[...document.querySelectorAll('script[src*=lg-article-view]')].map(s=>s.getAttribute('src')),
    styles:[...document.querySelectorAll('link[href*=lg-article-view]')].map(l=>l.getAttribute('href')),
    cards:[...document.querySelectorAll('a.lgnewui-article-card-base')].slice(0,1).map(a=>a.getAttribute('href'))
  }))()`);
  assert.ok(!articleSurface.overlay && articleSurface.scripts.length === 0 && articleSurface.styles.length === 0, `G1 article overlay is removed: ${JSON.stringify(articleSurface)}`);
  assert.ok(articleSurface.cards.every(href => /(^|\/)page\.php\?id=/.test(href)), `G1 article cards link to the full page: ${JSON.stringify(articleSurface.cards)}`);
  // Stale per-album snapshot pages (album-detail.php__code=<old>.html) are removed
  // at build time because they bake old album data; users hit the generic page
  // with ?code=, which the runtime hydrates from the API. Assert against that route.
  await cdp('Page.navigate', { url: `${baseUrl}/album-detail.php?code=1777794111252` }); await delay(3000);
  const albumComments = await evaluate(`(()=>({section:!!document.querySelector('.lg-album-comments'),composer:!!document.querySelector('.lg-album-comments__input'),scripts:[...document.querySelectorAll('script[src*=lg-album-comments]')].length}))()`);
  assert.ok(!albumComments.section && !albumComments.composer && albumComments.scripts === 0, `album detail has no comment UI: ${JSON.stringify(albumComments)}`);
  assert.ok(events.length === 0, `no uncaught browser errors: ${events.join(' | ')} missing=${missingResources.join(',')}`);
  console.log(JSON.stringify({ port, page, noResults, refreshed, quote, home, mapModes, albumComments, browserErrors: events }));
});
test('map module: album/list taps keep the info card and lovers panel shows weather', () => {
  const source = fs.readFileSync(path.resolve('site/public/assets/js/lg-map.js'), 'utf8');
  // 标记点击后紧跟着的地图 click 会立刻关掉刚打开的卡片，必须有一个短暂保护窗口。
  assert.match(source, /let mapCardTapGuardUntil = 0;/);
  assert.match(source, /mapCardTapGuardUntil = Date\.now\(\) \+ 450;/);
  assert.ok((source.match(/noteMapCardTap\(\);/g) || []).length >= 5, 'love, message, album, event and moment markers all note the tap');
  assert.ok((source.match(/if \(mapCardTapBlocked\(\)\) return;/g) || []).length >= 5, 'every mode keeps its map click guard');
  // 顶部天气改用站点天气接口，不再依赖高德 Weather 插件回调。
  assert.match(source, /services\/weather\.php/);
  assert.match(source, /url\.searchParams\.set\('mode', 'ip'\)/);
  assert.match(source, /'qi-' \+ \(data\.icon \|\| '999'\) \+ '-fill'/);
  assert.doesNotMatch(source, /AMap\.Weather/);
  // 只配了一个人的坐标时也要有天气：面板数据来自实时 site-content，不依赖“两个人都有坐标”。
  assert.match(source, /const hydrateLoversWeather = \(\) => \{/);
  assert.match(source, /fetch\(new URL\(base \+ 'api\/site-content'/);
  assert.match(source, /hydrateLoversWeather\(\);/);
  assert.match(source, /if \(nameEl\) nameEl\.textContent = person\.name \|\| defaultName\(side\);/);
  assert.match(source, /avatarEl\.src = person\.avatar \|\| defaultAvatar\(side\);/);
  assert.match(source, /locEl\.textContent = '还没填写位置';/);
});
