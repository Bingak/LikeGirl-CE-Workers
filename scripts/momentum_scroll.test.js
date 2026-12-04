import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../deploy/admin-ui/momentum-scroll.js', import.meta.url), 'utf8');

// 高德搜索结果列表靠 LGMomentumScroll 做滚轮惯性滚动；这个测试守住两件事：
// 1) 滚轮事件必须真的让 scrollTop 变大（曾经 start() 里 velocity 被清零，滚轮完全没反应）；
// 2) 搜索结果逐条 appendChild 触发 MutationObserver 时不能把 scrollTop 拉回顶部。
function makeHarness(options = {}) {
  const listeners = {};
  const frames = [];
  const element = {
    scrollTop: 0,
    clientHeight: 200,
    scrollHeight: options.scrollHeight === undefined ? 900 : options.scrollHeight,
    addEventListener(type, handler) { listeners[type] = handler; },
  };
  const window = {
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame(fn) { frames.push(fn); return frames.length; },
    cancelAnimationFrame() {},
    MutationObserver: class {
      constructor(callback) { this.callback = callback; window.__mutationObservers.push(this); }
      observe() {}
    },
    __mutationObservers: [],
  };
  vm.runInNewContext(source, {
    window,
    console,
    Math,
    Number,
    MutationObserver: window.MutationObserver,
  });
  window.LGMomentumScroll.attach(element, { damping: 0.92, minVelocity: 0.02 });
  return {
    element,
    listeners,
    observers: window.__mutationObservers,
    tick(times = 1) {
      for (let i = 0; i < times; i += 1) {
        const frame = frames.shift();
        if (!frame) return;
        frame();
      }
    },
  };
}

function wheel(harness, deltaY, extra = {}) {
  let prevented = false;
  harness.listeners.wheel({
    deltaY,
    deltaMode: 0,
    preventDefault() { prevented = true; },
    ...extra,
  });
  return prevented;
}

test('wheel scrolling actually moves the results list', () => {
  const harness = makeHarness();
  assert.equal(wheel(harness, 120), true, 'in-range wheel should be captured');
  harness.tick(1);
  assert.ok(harness.element.scrollTop > 0, 'scrollTop must increase after a wheel tick');
});

test('repeated wheel ticks accumulate instead of resetting to zero', () => {
  const harness = makeHarness();
  wheel(harness, 120);
  wheel(harness, 120);
  wheel(harness, 120);
  harness.tick(3);
  assert.ok(harness.element.scrollTop >= 60, `expected a multi-tick scroll, got ${harness.element.scrollTop}`);
});

test('wheel at the very top going up is left to the page', () => {
  const harness = makeHarness();
  assert.equal(wheel(harness, -120), false);
  assert.equal(harness.element.scrollTop, 0);
});

test('wheel at the very bottom going down is left to the page', () => {
  const harness = makeHarness({ scrollHeight: 200 });
  assert.equal(wheel(harness, 120), false);
});

test('appending results keeps the current scroll position', () => {
  const harness = makeHarness();
  wheel(harness, 120);
  harness.tick(2);
  const reached = harness.element.scrollTop;
  assert.ok(reached > 0);
  harness.observers.forEach(observer => observer.callback([{ type: 'childList' }]));
  assert.equal(harness.element.scrollTop, reached, 'MutationObserver must not reset scrollTop');
});
