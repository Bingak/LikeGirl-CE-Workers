// Run with: node scripts/message_time.test.js
// Force a non-China visitor zone to catch accidental local-time formatting.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
process.env.TZ = 'America/Los_Angeles';
var source = fs.readFileSync('site/public/assets/js/page-messages.js', 'utf8');
assert(source.includes("chinaTimeString(msg.timestamp) || chinaTimeString(msg.timeStr) || ''"), 'card header formats timestamp/timeStr in China time');
var start = source.indexOf('    function normalizeTimestamp(timestamp) {');
var end = source.indexOf('\n    // ============================================', source.indexOf('    function isSameDay(ts1, ts2) {', start));
assert(start >= 0 && end > start, 'timestamp helpers found');
var helpers = source.slice(start, end);
var sandbox = { Date: Date, isFinite: isFinite };
vm.runInNewContext(helpers + '\nthis.api = {normalizeTimestamp:normalizeTimestamp,chinaTimeString:chinaTimeString,relativeTime:relativeTime,formatMsgTime:formatMsgTime,isSameDay:isSameDay};', sandbox);
var api = sandbox.api;
var epoch = Date.UTC(2024, 0, 1, 16, 0, 0) / 1000; // 2024-01-02 00:00 in China
assert.strictEqual(api.normalizeTimestamp(epoch), epoch);
assert.strictEqual(api.normalizeTimestamp(epoch * 1000), epoch);
assert.strictEqual(api.normalizeTimestamp(String(epoch)), epoch);
assert.strictEqual(api.normalizeTimestamp(String(epoch * 1000)), epoch);
assert.strictEqual(api.normalizeTimestamp('2024-01-01T16:00:00Z'), epoch);
assert.strictEqual(api.chinaTimeString(epoch), '2024-01-02 00:00');
assert.strictEqual(api.chinaTimeString(epoch * 1000), api.chinaTimeString(epoch));
assert.strictEqual(api.chinaTimeString(String(epoch)), api.chinaTimeString(epoch));
assert.strictEqual(api.chinaTimeString(String(epoch * 1000)), api.chinaTimeString(epoch));
assert.strictEqual(api.chinaTimeString('2024-01-01T16:00:00Z'), api.chinaTimeString(epoch));
assert.strictEqual(api.chinaTimeString('2026-12-01T02:38:04.696Z'), '2026-12-01 10:38');
assert.strictEqual(api.chinaTimeString('2026-12-01T11:57:21.626Z'), '2026-12-01 19:57');
assert.strictEqual(api.isSameDay(epoch, epoch + 3600), true);
assert.strictEqual(api.isSameDay(epoch - 1, epoch), false); // immediately before China midnight
assert.strictEqual(api.formatMsgTime(epoch, true), '2024-01-02 00:00');
assert.strictEqual(api.formatMsgTime(epoch * 1000, true), api.formatMsgTime(epoch, true));
assert.strictEqual(api.normalizeTimestamp(null), null);
assert.strictEqual(api.chinaTimeString('not a date'), '');
var future = Math.floor(Date.now() / 1000) + 3600;
assert.strictEqual(api.relativeTime(future), '即将');
assert.strictEqual(api.relativeTime(future * 1000), '即将');
assert.strictEqual(api.relativeTime(String(future)), '即将');
var now = Math.floor(Date.now() / 1000);
assert.strictEqual(api.relativeTime(now - 5 * 60), '5 分钟前');
console.log('message timestamp tests passed (TZ=' + process.env.TZ + ')');
