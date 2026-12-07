import test from 'node:test';
import assert from 'node:assert/strict';
import '../deploy/admin-ui/admin-search-date.js';
const helpers = globalThis.AdminSearchDate;

test('normalizes date-only and timestamp values without timezone shifts', () => {
  assert.equal(helpers.normalizeDateInput('2024-02-29'), '2024-02-29');
  assert.equal(helpers.normalizeDateInput('2024-02-29T23:30:00-08:00'), '2024-02-29');
  assert.equal(helpers.normalizeDateInput('  2023-01-05  '), '2023-01-05');
});

test('rejects invalid, incomplete, and non-string shooting dates', () => {
  for (const value of ['2023-02-29', '2024-13-01', '2024-00-01', '2024-04-31', '2024/02/29', '', null, 0]) {
    assert.equal(helpers.normalizeDateInput(value), '', `expected invalid date ${String(value)} to be empty`);
  }
});

test('validates shooting dates and allows clearing or future dates', () => {
  assert.equal(helpers.validateShootingDate('2024-03-01'), '2024-03-01');
  assert.equal(helpers.validateShootingDate(''), '');
  // 后台允许填写将来的日期（例如计划中的拍摄），只校验日期本身有效。
  assert.equal(helpers.validateShootingDate('2030-01-01'), '2030-01-01');
  assert.equal(helpers.validateShootingDate('2023-02-29'), null);
});

test('formats local date for a date input without UTC day rollover', () => {
  assert.equal(helpers.localDateString(new Date(2024, 0, 1, 0, 5)), '2024-01-01');
});

test('admin UI renders shooting date fields as validated date controls', async () => {
  const fs = await import('node:fs/promises');
  const app = await fs.readFile(new URL('../deploy/admin-ui/app.js', import.meta.url), 'utf8');
  assert.ok(app.includes("key === 'photo_date'"));
  // 原生 date 控件被自绘日历替换，仅在 date-picker.js 缺席时回退。
  assert.ok(app.includes("window.LGDatePicker.attach(input, { max: dateMax })"));
  assert.ok(app.includes("input.type = 'date'"));
  assert.ok(app.includes("var dateMax = '';"));
  assert.ok(app.includes('validateShootingDate(input.value)'));
  assert.ok(app.includes('拍摄日期必须是有效日期'));
  assert.match(app, /拍摄日期/);
});

test('custom date picker replaces the native control and stays keyboard reachable', async () => {
  const fs = await import('node:fs/promises');
  const picker = await fs.readFile(new URL('../deploy/admin-ui/date-picker.js', import.meta.url), 'utf8');
  const html = await fs.readFile(new URL('../deploy/admin-ui/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('<script src="/admin/date-picker.js" defer></script>'));
  assert.ok(html.indexOf('/admin/date-picker.js') < html.indexOf('/admin/app.js'));
  assert.ok(picker.includes("input.type = 'text'"));
  assert.ok(picker.includes('date-picker-popup'));
  assert.ok(picker.includes("event.key === 'Escape'"));
  assert.ok(picker.includes('is-selected'));
  assert.ok(picker.includes('picker.max'));
  assert.ok(picker.includes("dispatchEvent(new Event('change', { bubbles: true }))"));
  assert.ok(picker.includes('window.LGDatePicker = {'));
  assert.ok(picker.includes('attach: attach'));
});

test('explains common admin place-search failures instead of hiding them', () => {
  assert.match(helpers.locationSearchError({ status: 400 }), /关键词无效/);
  assert.match(helpers.locationSearchError({ status: 401 }), /登录已过期/);
  assert.match(helpers.locationSearchError({ status: 429 }), /次数过多/);
  assert.match(helpers.locationSearchError({ status: 503 }), /未配置/);
  assert.match(helpers.locationSearchError({ status: 502 }), /高德地点服务暂时不可用/);
  assert.match(helpers.locationSearchError(new Error('Failed to fetch')), /网络连接失败/);
  assert.match(helpers.locationSearchError({ status: 500 }), /HTTP 500/);
});
