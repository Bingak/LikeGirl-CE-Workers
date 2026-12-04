import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { projectContent, liveData, mergeLiveMessages } from './live-content.js';
import { SECTION_KEYS } from './content-store.js';

// D1 mock: 返回 {results:[{section,value}]}，和 content-store.js 的 SELECT 契约一致。
function d1Env(sections, { throwOnRead = false } = {}) {
  const rows = SECTION_KEYS.map((section) => ({ section, value: JSON.stringify(sections[section] ?? null) }));
  return { DB: { prepare() {
    return {
      bind() { return this; },
      async all() {
        if (throwOnRead) throw new Error('D1 unavailable');
        return { results: rows };
      },
      async run() { return { success: true }; },
    };
  } } };
}

const snapshot = JSON.parse(await readFile(new URL('../../site/data/site-content.json', import.meta.url), 'utf8'));

test('projectContent returns expected API key families and maps runtime edits', () => {
  const source=structuredClone(snapshot);
  source.site.title='Live title';
  source.articles=[{id:999,title:'Runtime article',content:'<p>hello</p>'}];
  source.timeline=[{id:3,title:'New timeline'}];
  source.albums=[{code:'x',title:'Album X'}];
  source.photos=[{album_code:'x',url:'/x.jpg',lng:1,lat:2}];
  source.messages=[{id:1,text:'hi',timestamp:10},{id:2,parent_id:1,text:'reply',timestamp:11},{id:3,pending:true,text:'hidden'}];
  const data=projectContent(source);
  assert.equal(data['site-content'].site.title,'Live title');
  assert.equal(data['site-content'].site.copyright,'2026 Bing & Yoren 版权所有');
  assert.equal(Object.hasOwn(data['site-content'].site,'Copyright'),false);
  assert.equal(data['site-content'].site.card1,source.site.card1);
  assert.equal(data['site-content'].albums[0].photoCount,1);
  assert.equal(data['site-content'].messages[0].replyCount,1);
  assert.equal(data['messages-list-all'].data.items.length,2);
  assert.equal(data['replies_1'].data.replies[0].id,2);
  assert.equal(data.photos_x_p1.data.photos[0].photo_url,'/x.jpg');
  assert.equal(data.map_album_photos_x.photos[0].coords[0],1);
  assert.deepEqual(data.timeline.data,source.timeline);
});

test('all four map modes project synthetic location-bearing records with normalized coords', () => {
  const source=structuredClone(snapshot);
  source.events=[{id:'event-1',eventname:'Event',lng:11,lat:21}];
  source.albums=[{code:'album-1',title:'Album',coords:[12,22]}];
  source.photos=[];
  source.messages=[{id:'message-1',text:'Message',coords:'[13,23]',timestamp:1}];
  source.moments=[{id:'moment-1',title:'Moment',lng:14,lat:24}];

  const data=projectContent(source);
  const modes=[
    data.map_all.events,
    data.map_all.albums,
    data.map_all.messages,
    data.map_all.moments,
  ];
  assert.deepEqual(modes.map(items=>items.length),[1,1,1,1]);
  assert.deepEqual(modes.map(items=>items[0].coords),[[11,21],[12,22],[13,23],[14,24]]);
  assert.deepEqual(data.map_events.events[0].coords,[11,21]);
  assert.deepEqual(data.map_albums.albums[0].coords,[12,22]);
  assert.deepEqual(data.map_messages.messages[0].coords,[13,23]);
  assert.deepEqual(data.map_moments.moments[0].coords,[14,24]);
  assert.deepEqual(data['map_footprints'].footprints.map(item=>item.coords),[[13,23]]);
});

test('albums project to the map with cover or first-photo avatar and amap coords', () => {
  const source = structuredClone(snapshot);
  source.albums = [
    { code: 'with-cover', title: '封面相册', cover: '/cover.jpg', city: '大理', location: '洱海', coords: [100.1, 25.6] },
    { code: 'no-cover', title: '无封面相册', city: '丽江', location: '古城', coords: [100.2, 26.8] },
  ];
  source.photos = [
    { album_code: 'with-cover', url: '/cover.jpg', photo_url: '/cover.jpg' },
    { album_code: 'no-cover', url: '/first.jpg', photo_url: '/first.jpg', photo_thumb: '/first-thumb.jpg' },
  ];
  const data = projectContent(source);
  const withCover = data.map_all.albums.find((a) => a.code === 'with-cover');
  const noCover = data.map_all.albums.find((a) => a.code === 'no-cover');
  assert.deepEqual(withCover.coords, [100.1, 25.6]);
  assert.equal(withCover.city, '大理');
  assert.equal(withCover.name, '封面相册');
  assert.ok(String(withCover.image).includes('/cover.jpg'), 'cover should be used as map avatar');
  assert.ok(String(withCover.thumb).includes('/cover.jpg'));
  assert.deepEqual(noCover.coords, [100.2, 26.8]);
  assert.ok(String(noCover.image).includes('/first-thumb.jpg'), 'first photo thumb should be map avatar fallback');
  assert.ok(String(noCover.thumb).includes('/first-thumb.jpg'));
  assert.equal(noCover.photoCount, 1);
});

test('mergeLiveMessages adds approved geolocated live comments and excludes pending, hidden and duplicates', () => {
  const base = projectContent(structuredClone(snapshot));
  base['messages-list-all'].data.items = [{ id: 'snapshot', parent_id: null, text: 'Static snapshot' }];
  base.map_all.messages = [{ id: 'dup', text: 'snapshot' }];
  const merged = mergeLiveMessages(base, { hiddenIds: ['hidden'], items: [
    { id: 'new', name: 'Guest', text: 'Hello Handan', city: '邯郸', lng: 114.5, lat: 36.6, timestamp: 1000 },
    { id: 'dup', name: 'Guest', text: 'Live duplicate', lng: 1, lat: 2 },
    { id: 'pending', pending: true, lng: 1, lat: 2 },
    { id: 'hidden', lng: 1, lat: 2 },
    { id: 'no-location', text: 'No coordinates' },
  ] });
  assert.equal(merged.map_all.messages.length, 3);
  const handan = merged.map_all.messages.find((row) => row.id === 'new');
  assert.equal(handan.text, 'Hello Handan');
  assert.deepEqual(handan.coords, [114.5, 36.6]);
  assert.equal(handan.spec.city, '邯郸');
  assert.deepEqual(merged.map_all.footprints.map((row) => row.id), ['new', 'dup']);
  assert.equal(merged['site-content'].stats.messages.total, 4);
  assert.deepEqual(merged['site-content'].messages.map((row) => row.id), ['snapshot', 'new', 'dup', 'no-location']);
  assert.equal(merged['messages-list-all'].data.pagination.total, 4);
});

test('mergeLiveMessages includes live comments in API stats while excluding pending/hidden records', () => {
  const base = projectContent(structuredClone(snapshot));
  const merged = mergeLiveMessages(base, { hiddenIds: ['hidden'], items: [
    { id: 'approved', text: 'public', timestamp: 1000 },
    { id: 'pending', pending: true },
    { id: 'hidden', text: 'hidden' },
  ] });
  assert.equal(merged['site-content'].stats.messages.total, 1);
  assert.equal(merged['messages-list-all'].data.pagination.total, 1);
});

test('projection rejects incomplete contract and strips hostile textHtml', () => {
  assert.throws(()=>projectContent({site:{}}),/every contract field/);
  const source=structuredClone(snapshot); source.messages=[{id:1,text:'<img src=x>',textHtml:'<script>x</script><b>safe</b>'}];
  assert.equal(projectContent(source)['messages-list-all'].data.items[0].textHtml,'&lt;img src=x&gt;');
});

test('liveData reads D1 projection and never serves the static 84-event snapshot', async () => {
  // (a) D1 中有全部 15 个板块：以 D1 的值为准，events 为空就是空。
  const sections = { ...structuredClone(snapshot), site: { ...snapshot.site, title: 'D1' }, events: [] };
  const live = await liveData(d1Env(sections));
  assert.equal(live['site-content'].site.title, 'D1');
  assert.equal(live['site-content'].events.length, 0);

  // (b) 没有 D1 绑定：只返回空结构，而不是 84 条测试数据快照。
  const empty = await liveData({});
  assert.equal(empty['site-content'].events.length, 0);
  assert.equal(empty['site-content'].site.title, undefined);

  // (c) D1 读取抛错：同样回落到空结构。
  const failed = await liveData(d1Env(sections, { throwOnRead: true }));
  assert.equal(failed['site-content'].events.length, 0);
  assert.equal(failed['site-content'].site.title, undefined);

  // (d) 三种结果都不是原始静态快照，也绝不泄漏 84 条事件。
  for (const result of [live, empty, failed]) {
    assert.notStrictEqual(result, snapshot);
    assert.notEqual(result['site-content'].events.length, 84);
  }
  assert.ok(Array.isArray(snapshot.events), 'fixture still exposes the events section as an array');
});
