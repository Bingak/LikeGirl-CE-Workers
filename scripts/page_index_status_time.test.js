import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const pageIndexPath = new URL('../site/public/assets/js/page-index.js', import.meta.url);
const source = fs.readFileSync(pageIndexPath, 'utf8');
const window = {
  LGApp: { register() {} },
  LG_CONFIG: {},
  addEventListener() {},
  removeEventListener() {},
};
const document = {
  addEventListener() {},
  removeEventListener() {},
};
vm.runInNewContext(source, {
  window,
  document,
  jQuery: () => ({ off() {}, on() {} }),
  URL,
  Date,
  console,
  setTimeout,
  clearTimeout,
  requestAnimationFrame() {},
  cancelAnimationFrame() {},
});

const render = window.LGIndexModule._renderWeatherLastUpdated;
const now = new Date('2026-12-01T12:00:00.000Z');

function renderedLabel(timestamp, target = {}) {
  render(target, timestamp, now);
  return target.textContent;
}

test('last-updated shows a human relative label for updates under 24 hours', () => {
  assert.equal(renderedLabel('2026-12-01T11:30:00.000Z'), '30分钟前');
  assert.equal(renderedLabel('2026-12-01T06:00:00.000Z'), '6小时前');
  assert.equal(renderedLabel('2026-12-01T11:59:30.000Z'), '刚刚');
});

test('last-updated switches to offline at 24 hours and beyond', () => {
  assert.equal(renderedLabel('2026-11-30T12:00:00.000Z'), '离线');
  assert.equal(renderedLabel('2026-11-30T11:59:59.000Z'), '离线');
});

test('last-updated renders the placeholder for malformed, missing, or future timestamps', () => {
  assert.equal(renderedLabel('not-a-date'), '--');
  assert.equal(renderedLabel(undefined), '--');
  assert.equal(renderedLabel(null), '--');
  assert.equal(renderedLabel('2026-12-01T12:00:01.000Z'), '--');
});

test('last-updated display safely tolerates an absent element', () => {
  assert.doesNotThrow(() => render(null, '2026-12-01T11:00:00.000Z', now));
});
