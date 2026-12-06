import importlib.util
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import static_content


class StaticContentTests(unittest.TestCase):
    def test_relationship_and_site_start_dates_remain_distinct(self):
        content = json.loads((ROOT / 'site' / 'data' / 'site-content.json').read_text(encoding='utf-8'))
        self.assertEqual(content['site']['startTime'], '2026-11-08T13:20:00+08:00')
        # 建站日期由用户在后台自由修改，这里只要求它是合法日期且与相恋时间分开保存。
        self.assertRegex(content['site']['siteStartTime'], r'^\d{4}-\d{2}-\d{2}$')
        self.assertNotEqual(content['site']['siteStartTime'], content['site']['startTime'][:10])
        script = (ROOT / 'site' / 'src' / 'site-content.js').read_text(encoding='utf-8')
        self.assertIn('startCounter(config.startTime)', script)
        self.assertIn('siteRuntime(site.siteStartTime)', script)
        self.assertIn('我们的小世界', script)

    def test_article_detail_is_a_full_page_not_an_overlay(self):
        source = (ROOT / 'site' / 'src' / 'site-content.js').read_text(encoding='utf-8')
        index = (ROOT / 'site' / 'public' / 'index.php').read_text(encoding='utf-8')
        head = (ROOT / 'site' / 'public' / 'head.php').read_text(encoding='utf-8')
        articles = (ROOT / 'site' / 'public' / 'articles.php').read_text(encoding='utf-8')
        pages = (ROOT / 'deploy' / 'worker' / 'article-pages.js').read_text(encoding='utf-8')
        self.assertIn('card.dataset.articleId = id', source)
        self.assertIn("route('page.php', 'id', id)", source)
        # 弹窗实现与其静态资源已随需求移除，文章详情只保留 page.php 整页。
        self.assertNotIn('lg-article-view', index)
        self.assertNotIn('lg-article-view', head)
        self.assertNotIn('lg-article-view', articles)
        self.assertFalse((ROOT / 'site' / 'public' / 'assets' / 'js' / 'lg-article-view.js').exists())
        self.assertFalse((ROOT / 'site' / 'public' / 'Style' / 'css' / 'lg-article-view.css').exists())
        # page.php 渲染器提供右上角关闭按钮，回到点滴列表。
        self.assertIn('class="article-close"', pages)
        self.assertIn('href="/articles.php"', pages)
        self.assertIn('aria-label="关闭文章"', pages)

    def test_site_copyright_is_normalized_and_legacy_alias_is_removed(self):
        old = static_content.SNAPSHOT_PATH
        try:
            raw = json.loads(old.read_text(encoding='utf-8'))
            raw['site']['Copyright'] = '2027 Example 版权所有'
            raw['site'].pop('copyright', None)
            temp = ROOT / 'site' / 'data' / 'site-content.test.json'
            temp.write_text(json.dumps(raw, ensure_ascii=False), encoding='utf-8')
            static_content.SNAPSHOT_PATH = temp
            api = {}
            static_content.apply_snapshot(api)
            site = api['site-content']['site']
            self.assertEqual(site['copyright'], '2027 Example 版权所有')
            self.assertNotIn('Copyright', site)
            self.assertEqual(site['card1'], raw['site']['card1'])
        finally:
            if 'temp' in locals(): temp.unlink(missing_ok=True)
            static_content.SNAPSHOT_PATH = old

    def test_anonymous_message_cannot_leak_name_or_avatar(self):
        msg = static_content._message({'id': 1, 'isAnon': True, 'name': 'private', 'avatar': '/private.jpg', 'text': '<script>x</script>'})
        self.assertEqual(msg['name'], '匿名')
        self.assertEqual(msg['avatar'], '')
        self.assertEqual(msg['textHtml'], '&lt;script&gt;x&lt;/script&gt;')

    def test_static_snapshot_and_legacy_apis_share_data(self):
        old = static_content.SNAPSHOT_PATH
        try:
            raw = json.loads(old.read_text(encoding='utf-8'))
            raw['albums'] = [{'code':'a1','title':'Demo','date':'2026-01-01','coords':[1.2,3.4]}]
            raw['photos'] = [{'id':1,'album_code':'a1','photo_url':'/p.jpg','photo_thumb':'/p.jpg'}]
            raw['events'] = [{'id': 9, 'eventname': 'Trip', 'done': True, 'coords': '[4.5,6.7]'}]
            raw['moments'] = [{'id': 8, 'text': 'Moment', 'lng': 8.1, 'lat': 9.2}]
            raw['messages'] = [{'id': 7, 'text': 'Hello', 'timestamp': 1, 'coords': [2.3, 4.5]}]
            temp = ROOT / 'site' / 'data' / 'site-content.test.json'
            temp.write_text(json.dumps(raw, ensure_ascii=False), encoding='utf-8')
            static_content.SNAPSHOT_PATH = temp
            api = {}
            static_content.apply_snapshot(api)
            content = api['site-content']
            self.assertEqual(api['map_lovers']['loveStartDate'], content['site']['startTime'])
            self.assertEqual(api['map_events']['events'][0]['coords'], [4.5, 6.7])
            self.assertEqual(api['map_events']['events'][0]['name'], 'Trip')
            self.assertEqual(api['map_all']['moments'][0]['coords'], [8.1, 9.2])
            self.assertEqual(api['map_all']['messages'][0]['coords'], [2.3, 4.5])
            self.assertEqual(api['map_all']['albums'][0]['coords'], [1.2, 3.4])
            self.assertEqual(api['map_albums']['albums'][0]['photoCount'], content['albums'][0]['photoCount'])
            self.assertEqual(api['chat-data']['data']['dialogues'], static_content._embedded_chat()['data']['dialogues'])
        finally:
            if 'temp' in locals(): temp.unlink(missing_ok=True)
            static_content.SNAPSHOT_PATH = old

    def test_milestones_and_message_pagination(self):
        old = static_content.SNAPSHOT_PATH
        try:
            static_content.SNAPSHOT_PATH = ROOT / 'site' / 'data' / 'site-content.json'
            raw = json.loads(static_content.SNAPSHOT_PATH.read_text(encoding='utf-8'))
            raw['messages'] = [
                {'id': 1, 'name': 'a', 'text': 'one', 'timestamp': 10, 'city': 'Shenzhen', 'os': 'Windows', 'browser': 'Edge', 'weather': 'sunny', 'likes': 4, 'custom': {'tag': 'kept'}},
                {'id': 2, 'name': 'b', 'text': 'reply', 'timestamp': 11, 'parent_id': 1, 'city': 'Hangzhou', 'os': 'Linux'},
                {'id': 3, 'name': 'c', 'text': 'two', 'timestamp': 12},
                *[{'id': 10 + i, 'name': 'guest', 'text': str(i), 'timestamp': 20 + i} for i in range(10)],
            ]
            temp = ROOT / 'site' / 'data' / 'site-content.test.json'
            temp.write_text(json.dumps(raw, ensure_ascii=False), encoding='utf-8')
            static_content.SNAPSHOT_PATH = temp
            api = {}
            static_content.apply_snapshot(api)
            messages = api['messages-list-all']['data']['items']
            self.assertEqual(len(messages), 13)
            self.assertEqual(api['messages-list-all']['data']['pagination']['total'], 13)
            self.assertEqual(len(api['site-content']['messages']), 8)
            self.assertIn(2, [m['id'] for m in messages], 'the all-messages API preserves replies too')
            first = next(m for m in messages if m['id'] == 1)
            self.assertEqual(first['city'], 'Shenzhen')
            self.assertEqual(first['os'], 'Windows')
            self.assertEqual(first['browser'], 'Edge')
            self.assertEqual(first['weather'], 'sunny')
            self.assertEqual(first['likes'], 4)
            self.assertEqual(first['custom'], {'tag': 'kept'})
            self.assertEqual(api['replies_1']['data']['count'], 1)
            self.assertEqual(api['replies_1']['data']['replies'][0]['city'], 'Hangzhou')
            self.assertEqual(api['replies_1']['data']['replies'][0]['id'], 2)
        finally:
            if 'temp' in locals(): temp.unlink(missing_ok=True)
            static_content.SNAPSHOT_PATH = old

    def test_homepage_message_carousel_keeps_placeholder_when_empty(self):
        source = (ROOT / 'site' / 'src' / 'site-content.js').read_text(encoding='utf-8')
        index = (ROOT / 'site' / 'public' / 'index.html').read_text(encoding='utf-8')
        self.assertIn("class=\"lgnewui-home-message-container\" id=\"messageCarousel\"", index)
        self.assertIn("if (!messages.length) {", source)
        self.assertIn("lgnewui-home-message-card--empty", source)
        self.assertIn("来写下第一条吧", source)
        style = (ROOT / 'site' / 'public' / 'Style' / 'css' / 'lgnewui-home-style.css').read_text(encoding='utf-8')
        self.assertIn('.lgnewui-home-message-card--empty', style)

    def test_home_countdown_uses_one_live_start_time(self):
        source = (ROOT / 'site' / 'src' / 'site-content.js').read_text(encoding='utf-8')
        index_js = (ROOT / 'site' / 'public' / 'assets' / 'js' / 'page-index.js').read_text(encoding='utf-8')
        # 两个计时器必须共用同一个开始时间，否则页面上的天数会来回跳。
        self.assertIn("window.LG_CONFIG.startTime = text(start)", source)
        self.assertIn("'lg:site-content:start-time'", source)
        self.assertIn("_bindLiveStart()", index_js)
        self.assertIn("addEventListener('lg:site-content:start-time'", index_js)

    def test_home_message_scroller_starts_on_cold_load_below_the_fold(self):
        # 留言卡异步注入时容器还在首屏下方，IntersectionObserver 会先回调
        # isIntersecting=false。若启动/暂停条件再看 _isInViewport，冷加载首页
        # 就永远不滚动，只有访问留言页再 pjax 回来才恢复。启动与暂停都只能
        # 看「多卡 + 标签页可见」，不能看视口可见性。
        source = (ROOT / 'site' / 'public' / 'assets' / 'js' / 'page-index.js').read_text(encoding='utf-8')
        rebuild = source[source.index('_rebuild() {'):source.index('_start() {')]
        update = source[source.index('_updatePaused() {'):source.index('_init() {')]
        self.assertIn('if (this._scrollable && !document.hidden)', rebuild)
        # 排除注释后，启动/暂停条件里不能再出现视口判断。
        strip_comments = lambda block: '\n'.join(line for line in block.splitlines() if not line.strip().startswith('//'))
        self.assertNotIn('_isInViewport', strip_comments(rebuild))
        self.assertNotIn('_isInViewport', strip_comments(update))
        self.assertIn('var shouldPause = document.hidden || !this._scrollable;', update)
        # 单条留言仍保持静态（不克隆、不跑 RAF）的既有需求不能丢。
        self.assertIn('this._scrollable = this.originalCards.length > 1;', rebuild)

    def test_baked_pages_use_the_canonical_romance_start_time(self):
        import re
        raw = json.loads((ROOT / 'site' / 'data' / 'content' / 'site.json').read_text(encoding='utf-8'))
        site = raw['site'] if isinstance(raw.get('site'), dict) else raw
        short = site['startTime'][:16].replace('T', ' ')
        head = (ROOT / 'site' / 'public' / 'head.php').read_text(encoding='utf-8')
        baked = re.search(r'"startTime":"([^"]*)"', head)
        self.assertIsNotNone(baked)
        # 烘焙值必须与后台保存的相恋开始时间一致，否则首屏会和接口值打架。
        self.assertEqual(baked.group(1), short.replace(' ', 'T'))
        build = (ROOT / 'scripts' / 'build_site.py').read_text(encoding='utf-8')
        self.assertIn('def stamp_site_dates(', build)
        self.assertIn('stamp_site_dates(WORK)', build)


if __name__ == '__main__':
    unittest.main()
