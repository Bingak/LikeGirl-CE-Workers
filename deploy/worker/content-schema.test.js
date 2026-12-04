import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeContent, ROOT_KEYS } from './content-schema.js';
import { projectContent } from './live-content.js';
import snapshot from '../../site/data/site-content.json' with { type: 'json' };

test('normalization is idempotent and preserves all root keys and unknown fields', () => {
  const input = structuredClone(snapshot);
  input.site.Copyright = '2027 Example';
  delete input.site.copyright;
  input.site.customProperty = 'keep me';
  input.events = [{ eventname: 'Trip', imgurl: '0', icon: 2 }];
  input.status = [{ role: 'bing', text: 'Here', emoji: '🙂' }];
  input.photos = [{ album_id: 'legacy', coords: [1, 2] }];
  input.messages = [{ timestamp: 1700000000 }, { timestamp: 1e30 }];
  const normalized = normalizeContent(input);
  assert.deepEqual(Object.keys(normalized).sort(), [...ROOT_KEYS].sort());
  assert.deepEqual(normalizeContent(normalized), normalized);
  assert.equal(normalized.site.copyright, '2027 Example');
  assert.equal(normalized.site.customProperty, 'keep me');
  assert.equal(normalized.events[0].name, 'Trip');
  assert.deepEqual(normalized.events[0].imgurl, []);
  assert.equal(normalized.events[0].city, '');
  assert.deepEqual(normalized.events[0].coords, [null, null]);
  assert.equal(Object.hasOwn(normalized.events[0], 'icon'), false);
  assert.equal(Object.hasOwn(normalized.status[0], 'emoji'), false);
  assert.equal(normalized.photos[0].album_code, 'legacy');
  assert.deepEqual([normalized.photos[0].photo_lng, normalized.photos[0].photo_lat], [1, 2]);
  assert.ok(normalized.messages[0].timeStr);
  assert.equal(normalized.messages[1].timeStr, undefined);
});

test('normalized records survive legacy API projection shapes', () => {
  const input = structuredClone(snapshot);
  input.site.card1 = 'Shared schema text';
  input.events = [{ id: 1, eventname: 'Trip', coords: [1, 2], imgurl: '0' }];
  const output = projectContent(input);
  assert.equal(output['site-content'].site.card1, 'Shared schema text');
  assert.equal(output.map_events.events[0].name, 'Trip');
  assert.equal(output.map_events.events[0].coords[0], 1);
});
