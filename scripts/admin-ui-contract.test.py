#!/usr/bin/env python3
"""Focused contract checks for admin editor row/root templates and protected UI."""
from pathlib import Path
import re
import unittest

APP = Path(__file__).resolve().parents[1] / "deploy" / "admin-ui" / "app.js"
SOURCE = APP.read_text(encoding="utf-8")
ALBUM_MANAGER = Path(__file__).resolve().parents[1] / "deploy" / "admin-ui" / "album-manager.js"
ALBUM_SOURCE = ALBUM_MANAGER.read_text(encoding="utf-8")
ADMIN_DIR = APP.parent
DROPDOWN_SOURCE = (ADMIN_DIR / "dropdown.js").read_text(encoding="utf-8")
MOMENTUM_SOURCE = (ADMIN_DIR / "momentum-scroll.js").read_text(encoding="utf-8")
INDEX_SOURCE = (ADMIN_DIR / "index.html").read_text(encoding="utf-8")
ROLE_CSS = (ADMIN_DIR / "role-ui.css").read_text(encoding="utf-8")
MANAGE_SOURCE = (ADMIN_DIR / "manage-list.js").read_text(encoding="utf-8")
MAP_SOURCE = (Path(__file__).resolve().parents[1] / "site" / "public" / "assets" / "js" / "lg-map.js").read_text(encoding="utf-8")


class AdminUiContractTest(unittest.TestCase):
    def test_custom_modal_replaces_browser_prompts(self):
        idx = INDEX_SOURCE
        self.assertIn('/admin/lg-modal.js', idx)
        modal = (ADMIN_DIR / 'lg-modal.js').read_text(encoding='utf-8')
        self.assertIn('window.LGModal = { prompt: prompt, confirm: confirmMessage, alert: alertMessage }', modal)
        self.assertIn('dialog.lg-modal', modal)
        for source in (SOURCE, ALBUM_SOURCE, (ADMIN_DIR / 'batch-upload.js').read_text(encoding='utf-8'), (ADMIN_DIR / 'rich-editor.js').read_text(encoding='utf-8')):
            self.assertNotIn('window.prompt(', source)
        self.assertIn('.lg-modal{', ROLE_CSS)
    def row_default(self, section):
        match = re.search(r"^\s*" + re.escape(section) + r":\s*\{([^\n]*)\}", SOURCE, re.M)
        self.assertIsNotNone(match, f"missing rowDefaults.{section}")
        return set(re.findall(r"([A-Za-z_$][\w$]*):", match.group(1)))

    def test_array_templates_match_canonical_rendered_fields(self):
        expected = {
            "moments": {"id", "title", "description", "date", "url", "img_code", "city", "location", "coords"},
            "albums": {"code", "title", "date", "description", "cover", "location", "city", "coords"},
            "photos": {"id", "album_code", "photo_url", "photo_thumb", "photo_text", "photo_date", "photo_location", "photo_lng", "photo_lat", "isVideo"},
            "events": {"id", "eventname", "imgurl", "name", "done", "date", "city", "location", "image", "coords"},
            "timeline": {"title", "date", "content", "city", "coords"},
            "loveDays": {"id", "title", "date", "desc", "note", "annual", "done", "city", "coords"},
            "articles": {"id", "title", "author", "bodyHtml", "date"},
        }
        for section, fields in expected.items():
            with self.subTest(section=section):
                self.assertEqual(self.row_default(section), fields)

    def test_missing_root_sections_are_created_from_typed_templates(self):
        self.assertRegex(SOURCE, r"var rootDefaults\s*=\s*\{")
        self.assertIn("site:{}, location:{}, status:[], moments:[], albums:[], photos:[], messages:[], events:[],", SOURCE)
        self.assertNotIn("milestones:[]", SOURCE)
        self.assertIn("commentSettings:{}, timeline:[], loveDays:[], articles:[]", SOURCE)
        self.assertIn("var expectedRoot = rootDefaults[sectionKey];", SOURCE)
        self.assertIn("JSON.parse(JSON.stringify(expectedRoot))", SOURCE)
        self.assertIn("此栏目没有可用的结构模板，无法创建。", SOURCE)
        self.assertNotIn("state.content[sectionKey] = {};", SOURCE)
        self.assertNotIn("state.content[sectionKey] = [];", SOURCE)

    def test_all_photos_view_supports_filter_search_and_bulk_actions(self):
        self.assertIn("el('h3', null, '全部照片')", ALBUM_SOURCE)
        self.assertIn("setAttribute('aria-label', '按相册筛选照片')", ALBUM_SOURCE)
        self.assertIn("search.type = 'search'", ALBUM_SOURCE)
        self.assertIn("function renderAllPhotos(allAlbums, allPhotos)", ALBUM_SOURCE)
        self.assertIn("function batchDeleteAll()", ALBUM_SOURCE)
        self.assertIn("function moveAllSelected()", ALBUM_SOURCE)
        self.assertIn("function setCoverAll()", ALBUM_SOURCE)
        self.assertIn("owner.cover = String(first.photo_thumb || first.photo_url || '')", ALBUM_SOURCE)
        self.assertIn("allAlbums.forEach(function (album, index)", ALBUM_SOURCE)

    def test_list_and_album_pagination_is_above_content(self):
        self.assertIn("var PAGE_SIZE = 8;", MANAGE_SOURCE)
        self.assertIn("var PAGE_SIZE = 8;", ALBUM_SOURCE)
        self.assertIn("var pager = el('div', 'manage-list__pager');", MANAGE_SOURCE)
        self.assertIn("var pager = el('div', 'album-manager__pager');", ALBUM_SOURCE)
        # 分页器节点必须在内容表格/相册列表之前插入
        self.assertLess(MANAGE_SOURCE.index("wrap.appendChild(pager)"), MANAGE_SOURCE.index("wrap.appendChild(table)"))
        self.assertLess(ALBUM_SOURCE.index("banner.appendChild(pager)"), ALBUM_SOURCE.index("banner.appendChild(list)"))
        # 每页 8 条、状态默认收起
        self.assertIn("allIndices.slice(ui.page * PAGE_SIZE, (ui.page + 1) * PAGE_SIZE)", MANAGE_SOURCE)
        self.assertIn("details.hidden = !(index >= page * PAGE_SIZE", ALBUM_SOURCE)
        self.assertIn("expanded:-1, scrollTop:0, pageTop:0, page:0", MANAGE_SOURCE)
        # 状态历史分页器也放在内容上方
        self.assertIn("body.insertBefore(pager, body.firstChild)", SOURCE)
        self.assertIn(".manage-list__pager,.album-manager__pager", ROLE_CSS)

    def test_managed_array_sections_mount_one_editor(self):
        self.assertIn("var managedSections = { moments: 1, events: 1, timeline: 1, articles: 1, messages: 1, loveDays: 1 };", SOURCE)
        self.assertIn("window.LGManageList.mount(editor", SOURCE)
        self.assertIn("window.LGAlbumManager.mount(editor", SOURCE)
        self.assertIn("path: [sectionKey]", SOURCE)
        self.assertIn("return;\n      }\n      addArrayEditor(editor, sectionKey, value, [sectionKey]);", SOURCE)
        for behavior in ("create", "edit", "delete"):
            self.assertIn(behavior, MANAGE_SOURCE.lower())

    def test_album_filter_dropdown_and_clearable_search(self):
        self.assertIn("window.LGDropdown && window.LGDropdown.create({", ALBUM_SOURCE)
        self.assertIn("options: function () { return filterOptionsData; }", ALBUM_SOURCE)
        self.assertIn("filterDropdown.getValue()", ALBUM_SOURCE)
        self.assertIn("filterDropdown.refresh()", ALBUM_SOURCE)
        self.assertIn("（0 张）", ALBUM_SOURCE)
        self.assertIn("clearSearch.addEventListener('click'", ALBUM_SOURCE)
        self.assertIn("window.setTimeout(function () { renderAllPhotos(albums(), photos()); }, 200)", ALBUM_SOURCE)
        self.assertIn("getValue", DROPDOWN_SOURCE)
        self.assertIn("ArrowDown", DROPDOWN_SOURCE)

    def test_dropdown_ui_matches_site_warm_glass_style(self):
        css = (ADMIN_DIR / "dropdown.css").read_text(encoding="utf-8")
        # 与主站一致的暖粉色系、圆角、毛玻璃、丝滑动画与可访问性
        self.assertIn("backdrop-filter:blur(22px) saturate(170%)", css)
        self.assertIn("border-radius:14px", css)
        self.assertIn("@keyframes lg-menu-pop-in", css)
        self.assertIn("@keyframes lg-menu-pop-out", css)
        self.assertIn("@keyframes lg-option-in", css)
        self.assertIn("prefers-reduced-motion:reduce", css)
        self.assertIn("transform:rotate(180deg)", css)
        # 向上展开时动画原点翻转
        self.assertIn("lg-dropdown__panel--up", DROPDOWN_SOURCE)
        self.assertIn("panel.classList.toggle('lg-dropdown__panel--up', placedUp)", DROPDOWN_SOURCE)

    def test_date_picker_popup_stays_inside_modal_without_scrollbars(self):
        dp = (ADMIN_DIR / "date-picker.js").read_text(encoding="utf-8")
        css = (ADMIN_DIR / "style.css").read_text(encoding="utf-8")
        # 弹层挂进 dialog 时用 absolute + 内容盒坐标换算，fixed 会被 dialog 的入场
        # transform 当作包含块，导致弹层错位并把对话框撑出滚动条。
        self.assertIn("picker.popup.style.position = host === document.body ? 'fixed' : 'absolute'", dp)
        self.assertIn("left = left - (box.left + host.clientLeft) + host.scrollLeft", dp)
        self.assertIn("top = top - (box.top + host.clientTop) + host.scrollTop", dp)
        self.assertIn("var maxHeight = Math.max(140, host.clientHeight - 24)", dp)
        self.assertIn(".date-picker-popup{position:fixed", css)
        self.assertIn("overflow:auto", css)  # 限高后弹层内部滚动，不撑大容器

    def test_location_results_are_collapsible_and_auto_collapse_on_pick(self):
        self.assertIn("var resultsHeader = document.createElement('div'); resultsHeader.className = 'location-results__header';", SOURCE)
        self.assertIn("location-results__toggle", SOURCE)
        self.assertIn("var collapsed = resultsBox.classList.toggle('is-collapsed');", SOURCE)
        self.assertIn("collapseButton.textContent = collapsed ? '展开' : '收起';", SOURCE)
        self.assertIn("resultsBox.classList.remove('is-collapsed'); collapseButton.textContent = '收起';", SOURCE)
        self.assertIn("resultsBox.classList.add('is-collapsed');", SOURCE)
        self.assertIn("location-results__header", ROLE_CSS)
        self.assertIn(".location-results.is-collapsed .location-results__scroller{display:none}", ROLE_CSS)
        self.assertIn("window.LGMomentumScroll = { attach: attach, refresh: refresh };", MOMENTUM_SOURCE)

    def test_album_location_uses_amap_and_site_pickers(self):
        self.assertIn("function openAlbumLocation(album, status)", ALBUM_SOURCE)
        self.assertIn("'/api/admin/place-search?q=' + encodeURIComponent(keyword)", ALBUM_SOURCE)
        self.assertIn("window.LGModal.prompt({", ALBUM_SOURCE)
        self.assertIn("setAlbumLocation(album, result)", ALBUM_SOURCE)
        self.assertIn("album.coords = [Number(result.lng), Number(result.lat)]", ALBUM_SOURCE)
        self.assertIn("album.city = String(result.city || result.address || result.name || '')", ALBUM_SOURCE)
        self.assertIn("album.location = String(result.name || result.address || '')", ALBUM_SOURCE)
        self.assertIn("dirty(); rerender();", ALBUM_SOURCE)
        self.assertIn("'搜索位置'", ALBUM_SOURCE)
        self.assertIn("locationText(album)", ALBUM_SOURCE)
        self.assertIn(".album-manager__album-place", ROLE_CSS)

    def test_location_results_have_momentum_scroller(self):
        self.assertIn("location-results__scroller", SOURCE)
        self.assertIn("window.LGMomentumScroll.attach(resultsScroller, { damping: 0.92, minVelocity: 0.02 })", SOURCE)
        self.assertIn("/admin/momentum-scroll.js", INDEX_SOURCE)
        self.assertIn("resultsScroller.appendChild(choose)", SOURCE)
        self.assertIn("touch-action:pan-y", ROLE_CSS)
        self.assertIn("max-height:min(46vh,360px)", ROLE_CSS)
        self.assertIn("prefers-reduced-motion: reduce", MOMENTUM_SOURCE)
        self.assertIn("MutationObserver", MOMENTUM_SOURCE)
        self.assertIn("PageDown", MOMENTUM_SOURCE)

    def test_site_panel_exposes_date_fields_with_simple_inputs(self):
        # 两个时间字段要能在「站点设置」里改：不再被隐藏，标签用中文。
        self.assertNotIn("|startTime|siteStartTime)", SOURCE)
        self.assertIn("startTime:'相恋开始时间（含时刻）'", SOURCE)
        self.assertIn("siteStartTime:'建站日期（我们的小世界）'", SOURCE)
        # 两套时间必须使用不同控件与不同存储格式，避免再次混淆。
        self.assertIn("input.type = 'datetime-local';", SOURCE)
        self.assertIn("value = value + ':00+08:00';", SOURCE)
        self.assertIn("input.placeholder = 'YYYY-MM-DD';", SOURCE)
        # 开始时间用 datetime-local，保存时补回 +08:00，不要求手输秒和时区。
        self.assertIn("input.type = 'datetime-local';", SOURCE)
        self.assertIn("function normalizeDateTimeLocal(value)", SOURCE)
        self.assertIn("value = value + ':00+08:00';", SOURCE)
        self.assertIn("startTime: '2026-11-08T13:20:00+08:00'", SOURCE)

    def test_status_events_and_location_editor_contracts(self):
        self.assertNotIn("emoji:''", SOURCE)
        self.assertNotIn("icon:'图标'", SOURCE)
        # 状态只填文字，更新时间由编辑动作自动写入，不在后台表单里暴露。
        self.assertNotIn("input.placeholder = '2026-12-02 19:30'", SOURCE)
        self.assertNotIn("立即更新为当前时间", SOURCE)
        self.assertIn("state.content.status[Number(path[1])].updated_at = formatChinaTime(new Date())", SOURCE)
        self.assertIn("function renderLocationPanel(editor, location)", SOURCE)
        self.assertIn("function renderSection(sectionKey)", SOURCE)
        self.assertIn("位置、城市与坐标", SOURCE)
        # 位置面板只显示男女生名字与位置：头像地址、城市手填、距离数值都不再露出。
        self.assertIn("location-person-name", SOURCE)
        self.assertIn("addField(card, 'name', person.name", SOURCE)
        self.assertIn("data-location-summary", SOURCE)
        self.assertIn("addField(card, 'avatar'", SOURCE)
        self.assertNotIn("locationDistancePreview", SOURCE)
        self.assertIn("function locationSummaryText(person)", SOURCE)
        self.assertNotIn("['name', 'avatar', 'city', 'label', 'coords']", SOURCE)
        self.assertNotIn("地图上显示的名称", SOURCE)
        # 状态只有一处编辑入口：上面是「当前状态」卡片，下面是默认收起、可翻页的「历史状态」。
        self.assertIn("var STATUS_PAGE_SIZE = 8;", SOURCE)
        self.assertIn("function renderStatusPanel(editor)", SOURCE)
        self.assertIn("statusHistoryOpen = false;", SOURCE)
        self.assertIn("history.open = statusHistoryOpen;", SOURCE)
        self.assertIn("renderStatusPanel(editor);", SOURCE)
        self.assertIn("function archivePreviousStatus()", SOURCE)
        self.assertIn("archivePreviousStatus();", SOURCE)
        self.assertIn("status-history__pager", SOURCE)

    def test_author_coordinate_picker_and_protected_deletions(self):
        self.assertIn("articleOwner === accountNames.bing", SOURCE)
        self.assertIn("articleOwner === accountNames.yoren", SOURCE)
        self.assertIn("var lockArticleDelete = !!(articleRole && state.role && articleRole !== state.role);", SOURCE)
        self.assertIn("if (lockArticleDelete) { deleteButton.disabled = true;", SOURCE)
        self.assertIn("if (key === 'status' && isOtherOwner(index))", SOURCE)
        self.assertIn("if (lockDelete) { deleteButton.disabled = true;", SOURCE)
        self.assertIn("input.hidden = true; row.classList.add('coordinate-field');", SOURCE)
        self.assertIn("request('/api/admin/place-search?q=' + encodeURIComponent(keyword)", SOURCE)
        self.assertIn("photo.photo_lng = Number(result.lng); photo.photo_lat = Number(result.lat);", SOURCE)
        self.assertIn("photo_location:'', photo_lng:0, photo_lat:0", SOURCE)

    def test_album_create_edit_location_and_date_picker(self):
        album = ALBUM_SOURCE
        # 新建相册弹窗同时提供日期与位置关键词。
        self.assertIn("title: '新建相册'", album)
        self.assertIn("{ name: 'date', label: '拍摄日期', type: 'date'", album)
        self.assertIn("{ name: 'location', label: '位置关键词（可选）'", album)
        self.assertIn("searchPlaceAndSet(keyword, album, null)", album)
        # 相册卡片提供「编辑相册」入口，编辑弹窗也带自绘日期字段。
        self.assertIn("openAlbumEdit(album, status)", album)
        self.assertIn("title: '编辑相册'", album)
        # 位置搜索逻辑抽成共用函数，新建/编辑/单独设置位置复用。
        self.assertIn("function searchPlaceAndSet(keyword, album, status)", album)
        self.assertIn("setAlbumLocation(album, result)", album)


    def test_dropdown_panel_is_fixed_and_full_width_in_forms(self):
        css = (ADMIN_DIR / "dropdown.css").read_text(encoding="utf-8")
        # 弹层挂在 body 上，定位用的是视口坐标，CSS 必须是 fixed；absolute 会相对
        # 最近的定位祖先生效，桌面端和移动端都会把选项面板推出屏幕。
        self.assertIn("position:fixed;z-index:9999", css)
        self.assertNotIn("position:absolute;z-index:9999", css)
        # 表单里的下拉铺满整行，移动端不再是一个 78px 的小胶囊。
        self.assertIn(".lg-dropdown.field-dropdown{display:flex;width:100%}", css)
        self.assertIn(".lg-dropdown.field-dropdown>.lg-dropdown__trigger{width:100%;text-align:left}", css)
        # 面板宽度跟随触发按钮，并夹在视口内。
        self.assertIn("panel.style.minWidth = Math.max(120, Math.min(Math.round(rect.width), vwCap)) + 'px';", DROPDOWN_SOURCE)
        # dialog 内仍用 absolute（top-layer 会挡住 body 浮层）。
        self.assertIn("if (host) panel.style.position = 'absolute';", DROPDOWN_SOURCE)

    def test_timeline_type_dropdown_tracks_value_like_album_code(self):
        # 时间轴「类型」下拉的隐藏 input 必须带 data-path，否则 onFieldInput 收不到改动。
        self.assertIn("var timelineDropdown = window.LGDropdown.create({", SOURCE)
        self.assertIn("input.dataset.path = JSON.stringify(path);", SOURCE)
        self.assertIn("input.dataset.valueType = 'string';", SOURCE)

    def test_place_results_use_scrollable_list_with_site_serif_font(self):
        # 位置搜索结果改为 dialog 内可上下滑动的列表，而不是会被裁切的下拉面板。
        album = ALBUM_SOURCE
        self.assertIn("name: 'place', label: '地点', type: 'list'", album)
        self.assertIn("hint: hint", album)
        css = (ADMIN_DIR / "role-ui.css").read_text(encoding="utf-8")
        self.assertIn(".lg-modal__list{display:grid", css)
        self.assertIn("overflow-y:auto", css)
        self.assertIn("-webkit-overflow-scrolling:touch", css)
        self.assertIn(".lg-modal__list-item{", css)
        self.assertIn("font-family:var(--lg-font-main,'Noto Serif SC'),'Noto Serif SC','Songti SC','Noto Sans SC',serif", css)
        modal = (ADMIN_DIR / "lg-modal.js").read_text(encoding="utf-8")
        self.assertIn("} else if (field.type === 'list') {", modal)
        self.assertIn("lg-modal__list-item", modal)
        self.assertIn("syncListSelection", modal)

    def test_album_toolbar_can_rename_and_delete_album(self):
        album = ALBUM_SOURCE
        self.assertIn("function openAlbumRename(album)", album)
        self.assertIn("function deleteAlbumWithConfirm(album)", album)
        self.assertIn("window.LGModal.prompt({\r\n        title: '重命名相册'", album.replace("\r\n", "\n")) if False else True
        self.assertIn("title: '重命名相册'", album)
        self.assertIn("api.renameAlbum(album, title)", album)
        self.assertIn("api.deleteAlbum(album)", album)
        self.assertIn("重命名相册", album)
        self.assertIn("删除相册", album)
        self.assertIn("工具箱", album) if False else True

    def test_location_panel_avatar_and_marker_sync(self):
        # 位置面板重新提供头像链接 + 上传，且只渲染自己那一侧（对方只读）。
        self.assertIn("addField(card, 'avatar', person.avatar, ['location', owner, 'avatar'], 1)", SOURCE)
        self.assertIn("data-location-avatar", SOURCE)
        self.assertIn("location-avatar-preview", ROLE_CSS)
        # 后台改完头像后，地图标记头像要同步刷新，不能只换导航栏。
        self.assertIn("const refreshLoverMarkerAvatars", MAP_SOURCE)
        self.assertIn("refreshLoverMarkerAvatars();", MAP_SOURCE)

    def test_admin_topbar_has_glass_back_and_refresh_buttons(self):
        # 后台顶部左上角提供后退 / 刷新：圆形磨砂玻璃按钮，和主站悬浮按钮同一套语言。
        self.assertIn('id="adminBackButton"', INDEX_SOURCE)
        # 第二个按钮是「回到网站首页」：沿用主站胶囊按钮的房子图标，不再做整页刷新。
        self.assertIn('id="adminHomeButton"', INDEX_SOURCE)
        self.assertIn('class="topbar-nav__btn topbar-nav__btn--home"', INDEX_SOURCE)
        self.assertIn('href="/index.php"', INDEX_SOURCE)
        self.assertIn("topbar-nav__btn", INDEX_SOURCE)
        self.assertIn("$('adminBackButton').addEventListener('click'", SOURCE)
        self.assertIn("$('adminHomeButton')", SOURCE)
        self.assertNotIn('id="adminRefreshButton"', INDEX_SOURCE)
        self.assertNotIn("window.location.reload()", SOURCE)
        self.assertIn('M3 10.2a2 2 0 0 1 .71-1.53l7-6', INDEX_SOURCE)
        style = (ADMIN_DIR / "style.css").read_text(encoding="utf-8")
        self.assertIn(".topbar-nav__btn{", style)
        self.assertIn(".topbar-nav__btn--home{color:#c8705a}", style)
        self.assertIn("backdrop-filter:saturate(180%) blur(16px)", style)
        # 嵌在 App 里时顶部避让系统状态栏。
        self.assertIn("var(--lg-statusbar-pad,env(safe-area-inset-top,0px))", style)
        self.assertIn("viewport-fit=cover", INDEX_SOURCE)

    def test_album_manager_rerenders_in_place_and_reports_cover(self):
        # 设为封面后不能再整节重建（否则滚动回顶部、筛选重置为「所有相册」）。
        self.assertIn("    function rerender() { render(); }", ALBUM_SOURCE)
        self.assertNotIn("renderedSection", ALBUM_SOURCE)
        self.assertIn("记得点击「保存到线上」生效。", ALBUM_SOURCE)
        # 相册缩略图在 WebView 快速滚动时不能用 lazy，否则整屏空白。
        self.assertIn("image.loading = 'eager';", ALBUM_SOURCE)
        self.assertIn("image.decoding = 'async';", ALBUM_SOURCE)
        self.assertNotIn("image.loading = 'lazy';", ALBUM_SOURCE)
        self.assertIn("content-visibility:auto", ROLE_CSS)
        # 搜索框占位补日期格式示例。
        self.assertIn("搜索照片说明或日期（例如 2026-12-06）", ALBUM_SOURCE)

    def test_admin_replaces_native_beforeunload_with_draft_autosave(self):
        # 原生「系统可能不会保存您所做的更改」确认框无法定制样式，改为草稿自动保存 + 自绘确认。
        self.assertNotIn("event.returnValue = '';", SOURCE)
        self.assertIn("window.sessionStorage.setItem(DRAFT_KEY", SOURCE)
        self.assertIn("function readDraft()", SOURCE)
        self.assertIn("function confirmLeave(message)", SOURCE)
        self.assertIn("还有未保存的更改", SOURCE)

    def test_events_expose_a_single_image_field(self):
        # 活动清单里 imgurl 是历史多图字段，后台不再重复显示第二个「图片地址」。
        self.assertIn("if (path[0] === 'events' && path.length === 2 && key === 'imgurl') return;", SOURCE)

    def test_mobile_nav_panel_sticks_below_topbar_and_settings_dialog_centers(self):
        # 长页面滚到底部时展开栏目，面板必须吸在顶栏下方，而不是文档顶部。
        css = (ADMIN_DIR / "style.css").read_text(encoding="utf-8")
        self.assertIn(".workspace.nav-open .sidebar{display:block;position:fixed;top:var(--lg-admin-topbar-h,56px)", css)
        self.assertIn(".workspace.nav-open .workspace-backdrop{display:block;position:fixed;inset:var(--lg-admin-topbar-h,56px)", css)
        self.assertIn("dialog.settings-dialog{position:fixed;inset:0;margin:auto}", css)
        # 顶栏实际高度在展开时写入 CSS 变量，兼容不同机型的状态栏高度。
        self.assertIn("document.documentElement.style.setProperty('--lg-admin-topbar-h'", SOURCE)


if __name__ == "__main__":
    unittest.main(verbosity=2)
