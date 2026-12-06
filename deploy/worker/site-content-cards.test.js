import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = fs.readFileSync(path.join(root, 'site/src/site-content.js'), 'utf8');

test('build injects hydrator in homepage and direct subpages', () => {
  const deploy = fs.readFileSync(path.join(root, 'scripts/build_site.py'), 'utf8');
  const helper = deploy.slice(deploy.indexOf('def ensure_site_content_script'), deploy.indexOf('def ensure_engagement_client'));
  assert.ok(helper.includes('page-index.js'));
  assert.ok(helper.includes('site-content.js'));
  assert.ok(deploy.includes("for page in WORK.rglob('*')"));
  const helperMatch = helper.match(/script = '([^']+)'/);
  assert.ok(helperMatch && helperMatch[1].includes('site-content.js'));
  assert.equal(helperMatch[1].endsWith('\\n'), true, 'injected script should end with a newline escape');
  assert.ok(helper.includes("html.replace('</body>'"));
});

function makeDom(selectors) {
  const nodes = new Map();
  function element(selector) {
    if (!nodes.has(selector)) nodes.set(selector, {
      textContent: '', children: [], style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} },
      replaceChildren(...children) { this.children = children; }, appendChild(child) { this.children.push(child); },
      querySelector(selector) { return element(selector); },
      querySelectorAll() { return []; },
      set textContent(value) { this._text = value; },
      get textContent() {
        // 走 .lg-msg-shortcode 占位/文本节点的子节点，兼容 OwO 短码渐近渲染。
        var parts = (this.children || []).map(child => child.textContent != null ? child.textContent : String(child));
        return this._text != null ? this._text : parts.join('');
      },
      getAttribute(name) { return this._attributes && this._attributes[name] || ''; },
      addEventListener() {}, removeEventListener() {},
      setAttribute() {}, removeAttribute() {}, set hidden(value) { this._hidden = value; },
      scrollIntoView() {}, closest(selector) { return selector === '.lgnewui-widget' ? element('.checklist-widget') : null; }, get parentElement() { return element('.parent-widget'); },
      append(value) { this.textContent += value; }, set href(value) { this._href = value; },
    });
    return nodes.get(selector);
  }
  let ready;
  const document = {
    readyState: 'loading',
    querySelector(selector) {
      if (selector === '.lgnewui-lovelist-completed') return element(selector);
      if (selector === '.lgnewui-lovelist-total') return element(selector);
      if (selector === '.lgnewui-num-huge span') return element(selector);
      if (selector === '.lgnewui-progress__bar') return element(selector);
      if (selector === '.lgnewui-progress__label') return element(selector);
      if (selector.includes('lgnewui-loveday-grid')) return element('#loveday-list .lgnewui-loveday-grid');
      if (selector === '.lgnewui-stats-num') return element(this._statValueSelector || '.stat-value-');
      if (selector === '.img-male') return element(selector);
      if (selector === '.img-female') return element(selector);
      return selectors.includes(selector) ? element(selector) : null;
    },
    querySelectorAll() { return []; },
    createElement(tag) { return { tag, children: [], appendChild(child) { this.children.push(child); }, setAttribute() {}, removeAttribute() {}, set textContent(value) { this._text = value; }, get textContent() { return this._text != null ? this._text : this.children.map(c => c.textContent != null ? c.textContent : String(c)).join(''); } }; },
    createTextNode(value) { return { textContent: String(value) }; },
    createDocumentFragment() { return { children: [], appendChild(child) { this.children.push(child); }, get childNodes() { return this.children; } }; },
    addEventListener(name, callback) { if (name === 'DOMContentLoaded') ready = callback; },
    dispatchEvent() {},
  };
  return { nodes, document, runReady(callback) { if (callback) ready = callback; if (ready) ready(); } };
}

function boot(data, selectors) {
  const dom = makeDom(selectors);
  const window = {
    LG_CONFIG: { siteBase: '/', siteId: 'test' },
    location: { origin: 'https://example.test', pathname: '/', search: '', hash: '' },
    URL, CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
    fetch: async () => ({ ok: true, json: async () => data }), addEventListener() {}, console,
  };
  vm.runInNewContext(source, { window, document: dom.document, URL, console });
  dom.runReady();
  return { ...dom, window };
}

const baseData = {
  site: {}, location: {}, status: [], albums: [], moments: [], milestones: [], loveDays: [],
  events: [
    { id: 1, name: 'Done', done: true },
    { id: 2, name: 'Pending', done: false },
    { id: 3, name: 'Legacy done', done: true },
  ],
};

test('hydrator derives homepage checklist counts from canonical events', async () => {
  const selectors = ['.lgnewui-lovelist-completed', '.lgnewui-lovelist-total', '.lgnewui-num-huge span', '.lgnewui-progress__bar', '.lgnewui-num-suffix'];
  const { nodes, window } = boot(baseData, selectors);
  await window.LGSiteContent.ready;
  assert.equal(nodes.get('.lgnewui-lovelist-completed').textContent, '2');
  assert.equal(nodes.get('.lgnewui-lovelist-total').textContent, '3');
  assert.equal(nodes.get('.lgnewui-num-huge span').textContent, '67');
  assert.equal(nodes.get('.lgnewui-progress__bar').style.width, '67%');
  assert.equal(nodes.get('.lgnewui-num-suffix').textContent, '%');
});

test('hydrator updates stat cards from live counts and message total (点滴 counts articles, not the retired moments feed)', async () => {
  const selectors = ['.lgnewui-stats-title[data-lg-tip]', '.lgnewui-stats-num'];
  const { nodes, window, document } = boot({ ...baseData, articles: [{ id: 1 }], moments: [{ id: 1 }, { id: 2 }, { id: 3 }], albums: [{ code: 'a' }, { code: 'b' }], messages: [{ id: 1 }], stats: { messages: { total: 42 } }, timeline: [{ id: 1 }, { id: 2 }, { id: 3 }] }, selectors);
  const labels = ['点滴', '相册', '留言', '轨迹'];
  const titleNodes = [];
  labels.forEach((label, index) => {
    const title = { getAttribute: () => label, closest: () => ({ querySelector: () => nodes.get('.stat-value-' + label) }) };
    nodes.set('.stat-title-' + label, title);
    titleNodes.push(title);
    title.getAttribute = () => label;
    title.closest = () => ({ querySelector: () => nodes.get('.stat-value-' + label) });
    nodes.set('.stat-value-' + label, { textContent: '', dataset: {} });
  });
  const originalQuerySelector = document.querySelector;
  document.querySelector = function (selector) {
    if (selector === '.lgnewui-stats-num') return nodes.get('.stat-value-点滴');
    return originalQuerySelector.call(this, selector);
  };
  document.querySelectorAll = function (selector) { return selector === '.lgnewui-stats-title[data-lg-tip]' ? titleNodes : []; };
  await window.LGSiteContent.ready;
  assert.deepEqual(labels.map(label => nodes.get('.stat-value-' + label).textContent), ['1', '2', '42', '3']);
});

test('trajectory statistic counts timeline rows and ignores legacy footprint items', async () => {
  const selectors = ['.lgnewui-stats-title[data-lg-tip]', '.lgnewui-stats-num'];
  const data = { ...baseData, moments: [], albums: [], messages: [], milestones: [{ title: '纪念日' }, { title: '站点周年' }], timeline: [] };
  const { nodes, window, document } = boot(data, selectors);
  const title = { getAttribute: () => '轨迹', closest: () => ({ querySelector: () => nodes.get('.stat-value-轨迹') }) };
  const value = { textContent: '', dataset: {} };
  nodes.set('.stat-value-轨迹', value);
  document.querySelector = selector => selector === '.lgnewui-stats-num' ? value : null;
  document.querySelectorAll = selector => selector === '.lgnewui-stats-title[data-lg-tip]' ? [title] : [];
  await window.LGSiteContent.ready;
  assert.equal(value.textContent, '0');

  const withTimeline = { ...baseData, moments: [], albums: [], messages: [], milestones: [], timeline: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }] };
  const second = boot(withTimeline, selectors);
  const secondTitle = { getAttribute: () => '轨迹', closest: () => ({ querySelector: () => second.nodes.get('.stat-value-轨迹') }) };
  const secondValue = { textContent: '', dataset: {} };
  second.nodes.set('.stat-value-轨迹', secondValue);
  second.document.querySelector = selector => selector === '.lgnewui-stats-num' ? secondValue : null;
  second.document.querySelectorAll = selector => selector === '.lgnewui-stats-title[data-lg-tip]' ? [secondTitle] : [];
  await second.window.LGSiteContent.ready;
  assert.equal(secondValue.textContent, '4');
});

test('hydrator preserves server-rendered status when runtime status is absent and formats elapsed timestamps', async () => {
  const selectors = ['.img-male', '.img-female'];
  const dom = makeDom(selectors);
  const male = dom.document.querySelector('.img-male');
  const maleStatus = { textContent: '1天前', classList: { toggle() {} } };
  male.querySelector = selector => selector === '.lgewui-head-avatar-status-text em' ? maleStatus : null;
  const female = dom.document.querySelector('.img-female');
  const femaleStatus = { textContent: '离线', classList: { toggle() {} } };
  female.querySelector = selector => selector === '.lgewui-head-avatar-status-text em' ? femaleStatus : selector === '.lgewui-head-avatar-status-text' ? { classList: { toggle() {} } } : null;
  const window = {
    LG_CONFIG: { siteBase: '/', siteId: 'test' }, location: { origin: 'https://example.test', pathname: '/', search: '', hash: '' },
    URL, CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
    fetch: async () => ({ ok: true, json: async () => ({ ...baseData, site: { boy: 'Bing', girl: 'Yoren' }, location: { boy: {}, girl: {} }, status: [{ role: 'bing', updated_at: Date.now() - 25 * 60 * 60 * 1000 }, { role: 'yoren', text: '离线', offline: true }] }) }),
    addEventListener() {}, console,
  };
  vm.runInNewContext(source, { window, document: dom.document, URL, console });
  dom.runReady();
  await window.LGSiteContent.ready;
  assert.equal(maleStatus.textContent, '1天前');
  assert.equal(femaleStatus.textContent, '离线');
});

test('hydrator consumes direct location shape and keeps Love Days separate from milestones', async () => {
  const selectors = ['#loveday-list .lgnewui-loveday-grid', '#love-distance-text', '#love-distance-text-panel'];
  const data = { ...baseData, events: [], location: { boy: { name: 'Bing', coords: [0, 0] }, girl: { name: 'Yoren', coords: [1, 0] }, distanceKm: 111.2 }, milestones: [{ title: '建站啦', date: '2026-11-30' }], loveDays: [] };
  const { nodes, window } = boot(data, selectors);
  await window.LGSiteContent.ready;
  assert.equal(nodes.get('#love-distance-text').textContent, '111.2 km');
  const loveDayGrid = nodes.get('#loveday-list .lgnewui-loveday-grid');
  assert.equal(loveDayGrid.children[0].children[0].textContent, '暂无纪念日');
});

test('homepage message cards hydrate from live Durable Object message-list data', async () => {
  let refreshed = 0, event = null;
  const track = { children: [], replaceChildren(...children) { this.children = children; }, appendChild(child) { this.children.push(child); } };
  const dom = makeDom([]);
  dom.document.querySelector = selector => selector === '.lgnewui-home-message-track' ? track : null;
  dom.document.dispatchEvent = e => { if (e.type === 'lg:site-content:messages') { event = e; refreshed++; } };
  const content = { ...baseData, messages: [] };
  const liveMessage = { id: 'live-1', text: 'live visitor note', name: 'Visitor', timeStr: 'now', qq: '2705079980' };
  const fetchUrls = [];
  const window = {
    LG_CONFIG: { siteBase: '/', siteId: 'test', anonymousAvatar: '/uploads/me_bing.jpg' },
    location: { origin: 'https://example.test', pathname: '/', search: '' }, URL,
    CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
    fetch: async url => {
      fetchUrls.push(String(url));
      const isMessageList = String(url).includes('/services/message-list.php');
      return { ok: true, json: async () => isMessageList
        ? { code: 200, data: { items: [liveMessage], pagination: { total: 1 } } }
        : content };
    },
    addEventListener() {}, console,
  };
  vm.runInNewContext(source, { window, document: dom.document, URL, console });
  dom.runReady();
  const hydrated = await window.LGSiteContent.ready;
  // 三次请求：站点内容、DO 留言列表、OwO 表情表（loadShortcodes 用 window.fetch）。
  assert.equal(fetchUrls.length, 3, 'fetches content, the DO-backed public message list, and the emoji map');
  assert.ok(fetchUrls.some(url => url.includes('/services/message-list.php')));
  assert.ok(fetchUrls.some(url => url.includes('emoji.json')));
  assert.equal(track.children.length, 1);
  // 正文在 .lgnewui-home-message-content 子节点里（卡片后面还有 divider/footer）。
  const card = track.children[0];
  const bodyNode = card.children.find(c => String(c.className || '').includes('lgnewui-home-message-content'));
  assert.ok(bodyNode, 'card renders a message content node');
  assert.equal(bodyNode.textContent, 'live visitor note');
  // 头像规则跟留言页一致：有 QQ 号走 qlogo，匿名/无 QQ 用后台默认头像。
  const headerNode = card.children.find(c => String(c.className || '').includes('lgnewui-home-message-header'));
  assert.ok(headerNode, 'card renders a message header node');
  const avatarNode = headerNode.children.find(c => String(c.className || '').includes('lgnewui-home-message-avatar'));
  assert.ok(avatarNode, 'card renders an avatar even when the message has none');
  assert.equal(avatarNode.src, 'https://q1.qlogo.cn/g?b=qq&nk=2705079980&s=100');
  assert.equal(avatarNode.alt, 'Visitor');

  // 改动后再跑一次 hydrate：匿名留言仍回退到后台默认头像（与留言页 anonAvatar 一致）。
  const anonMessage = { id: 'live-2', text: 'anonymous note', name: '匿名', timeStr: 'now', qq: 'anon' };
  const anonWindow = {
    LG_CONFIG: { siteBase: '/', siteId: 'test', anonymousAvatar: '/uploads/me_bing.jpg', anonAvatars: ['/uploads/anon.webp'] },
    location: { origin: 'https://example.test', pathname: '/', search: '' }, URL,
    CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
    fetch: async url => ({ ok: true, json: async () => String(url).includes('/services/message-list.php')
      ? { code: 200, data: { items: [anonMessage], pagination: { total: 1 } } } : content }),
    addEventListener() {}, console,
  };
  vm.runInNewContext(source, { window: anonWindow, document: dom.document, URL, console });
  dom.runReady();
  await anonWindow.LGSiteContent.ready;
  const anonCard = track.children[0];
  const anonAvatar = anonCard.children.find(c => String(c.className || '').includes('lgnewui-home-message-header'))
    .children.find(c => String(c.className || '').includes('lgnewui-home-message-avatar'));
  assert.equal(anonAvatar.src, 'https://example.test/uploads/anon.webp');

  // 第二次 hydrate 覆盖 track：计数/事件按最后一次（匿名留言）为准。
  assert.equal(hydrated.stats.messages.total, 1);
  assert.equal(refreshed, 2);
  assert.deepEqual(Array.from(event.detail), [anonMessage]);
});
