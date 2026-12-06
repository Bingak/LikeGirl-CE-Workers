import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const js = await readFile(new URL('../../site/src/engagement-client.js', import.meta.url), 'utf8');
const deploy = await readFile(new URL('../../scripts/build_site.py', import.meta.url), 'utf8');
const homepage = await readFile(new URL('../../site/public/index.html', import.meta.url), 'utf8');
// 旧的 album-detail.php__code=*.html 快照已在「清空首屏历史数据」时删除：
// 相册详情现在走 album-detail.php?code=... 由运行时填充 data-view-id，
// 这里改为读取通用模板（不再有 baked 的具体 code）。
const album = await readFile(new URL('../../site/public/album-detail.php', import.meta.url), 'utf8');

test('engagement client follows API contract and uses same-origin credentials', () => {
  assert.match(js, /\/api\/engagement/);
  assert.match(js, /kind: 'site-view'/);
  assert.match(js, /kind: 'album-view'/);
  assert.match(js, /kind: 'album-like'/);
  assert.match(js, /credentials: 'same-origin'/);
  assert.match(js, /todayPv/);
  assert.match(js, /totalUv/);
  assert.match(js, /localStorage\.getItem\(key\)/);
  assert.match(js, /X-LG-Visitor/);
  assert.match(js, /comments: targetComments/);
  assert.match(js, /comment: submitComment/);
});

test('build generator wires homepage and every album page to the engagement client', () => {
  assert.match(deploy, /ensure_engagement_client\(WORK\)/);
  assert.match(deploy, /public_dir\.glob\("album-detail\*"\)/);
  assert.match(deploy, /assets\/js\/lg-engagement\.js/);
});

test('captured home and album templates have real engagement selectors', () => {
  for (const id of ['busuanzi_today_pv', 'busuanzi_today_uv', 'busuanzi_site_pv', 'busuanzi_site_uv']) assert.ok(homepage.includes('id=\"' + id + '\"'));
  assert.match(album, /data-view-target=\"album\"/);
  assert.match(album, /data-like-target=\"album\"/);
});

test('album detail pages no longer mount the comment UI', () => {
  // 相册详情页不再提供留言功能：构建脚本不应再注入相册留言资源。
  assert.doesNotMatch(deploy, /ensure_album_comments/);
  assert.doesNotMatch(deploy, /assets\/js\/lg-album-comments\.js/);
  assert.doesNotMatch(album, /lg-album-comments\.css/);
  assert.doesNotMatch(album, /<script src="\/assets\/js\/lg-album-comments\.js"/);
});
