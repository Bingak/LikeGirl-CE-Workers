# LIKEGIRL 修复记录 — 2026-12-04 正式发布轮

本轮为用户反馈的 UI/功能问题集中修复 + 站点数据清空 + 仓库整理 + 自动部署修复。所有修复均通过本地全量测试，并经 Cloudflare Workers Builds 自动部署上线验证。

## 一、功能与 UI 修复

| # | 反馈 | 修复 |
| --- | --- | --- |
| 1 | 相册浏览计数与点赞不可用 | 根因：`handleEngagement` 用线上 `site-content` 的 albums 做存在性校验，数据清空后 albums 为空导致任何 view/like 被 404 拒绝。改为仅在快照存在相册记录时严格校验（`if (album && albumRecords.length)`），空快照直接放行由 DO 计数。新增单测覆盖空快照场景（`engagement.test.js`） |
| 2 | 底部「随机碎片」「随机光影」跳转到不存在页面 | 前端 `_randomAlbum`/`_randomArticle` 失败时无条件回落到 albums.php/articles.php 或失效快照 code；服务端随机池空时回退旧快照编号。改为：仅当接口 200 且返回有效 code/id 时才 PJax 跳转，否则 toast 提示、不跳转；服务端只从实时 albums（过滤 hidden）/articles 取池，空池返回 404。新增 `_toast()` 优先复用 `LGApp.Toast` |
| 3 | 首页纪念日不显示 note | `loveDays()` 只渲染 title/date/desc，未读 `row.note`。重写为复刻后台卡片效果：左侧图标方块 + 起始日/目标日 + desc，右侧峰值天数 + sub，sub 优先级 annual → 阳历日期 → 开始时间 → `note` 文本兜底 |
| 4 | 首页「轨迹」卡片数据不同步 | 轨迹统计取的是构建快照 `footprints.items`（空数组恒 0），真实数据在 `timeline`。改为 `counts.timeline = rows(data.timeline).length`，tips 指向 timeline |
| 5 | 全站下拉选项框 UI 难看 | 统一重写 `dropdown.css`：暖粉 `#cc785f`、11–16px 圆角、毛玻璃、pop-in/out + 选项交错淡入、箭头旋转、选中脉冲、hover 左色条、reduced-motion 降级。`dropdown.js` 增加上翻方向类。主站 CSS 补 `.lg-dropdown__*` 与原生 select 粉色箭头统一皮肤；聊天下拉同步 |
| 6 | 主站新留言不给收件人发通知 | 根因：`handleMessageSubmit` 仅对「回复」（有 parent）发通知，根留言完全不发；审核路径也只对回复发。改为：非 pending 的根留言也发「有新留言了」通知；审核通过的根留言补发。主题按用户要求修正为「LOVE NESTの小窝上有人回复了某人的留言喵~」 |
| 7 | 新建相册点日期卡片出现双滚动条且错位 | 根因：`.date-picker-popup` 为 fixed 却被挂进带 transform 的 `<dialog>`，包含块变为 dialog 且坐标未换算。改为 dialog 内 absolute + 视口坐标换算 + 限高 + 12px 内缩夹取 + rAF/animationend 重校准；popup 加 `overflow:auto` |
| 8 | 站点设置出现两个多余日期项 | 后台站点设置面板屏蔽 `startTime`/`siteStartTime`（数据键保留，不影响首页倒计时与小世界天数） |
| 9 | 位置面板要求只显示男女生位置与名字 | 精简 `renderLocationPanel()`：两方卡片只显示名字 + 位置摘要，去掉头像文本、残留字段遍历与距离数值；字体跟随主站字体栈 |
| 10 | 首页倒计时显示在正中间 | 桌面端左侧文案区收窄（`flex:0 1 auto;max-width:42%`）、右侧数字区靠右（`flex:1 1 auto;align-items:flex-end`），移动端仍居中 |
| 11 | 「评论设置」独立侧栏 | 已从侧栏移除（数据键 `commentSettings` 保留，由右上角设置弹窗维护） |

## 二、数据清空（格式保留）

- 本地 `content/site-content.json` 与 `site/data/content/*.json`：14 个根键全部保留；site/location/commentSettings 三个对象根键保留结构与配置文案，location 坐标置空；其余 11 个数组根键（`status/moments/albums/photos/messages/events/milestones/footprints/timeline/articles/loveDays`）全部置 `[]`。
- 线上 D1 `likegirl-content`：14 个 section 逐条 UPDATE，与本地 JSON 完全一致；`content_meta`/`settings` 表（GitHub 令牌、通知配置）未动。
- MESSAGES Durable Object：清空 `messages`/`hidden_messages`/`rate_limits` 三表，保留 `settings`（moderation 开关）。
- Engagement Durable Object：清空 `counters`/`seen`/`message_likes`/`likes`/`comments`，访问统计归零。
- 验证：线上 `/api/site-content` 所有数组为空、messages=0；`/api/engagement?type=site` 返回 `todayPv/todayUv/totalPv/totalUv` 全 0。

## 三、仓库整理（正式发布）

- `.gitignore` 增加 `.tmp-*/`、`.tmp-*.json`、`.dtmp-*.py`、`lg-album-dom.tmp.html` 等临时产物忽略规则。
- 8 个一次性迁移/字体/压缩脚本与 2 个过时 pnpm 锁文件移入已 gitignore 的 `Old/`（不再上传）。
- `README.md` 重写为正式发布版：正确的 14 板块说明、结构、环境变量、测试命令、自动部署说明。
- 修复 `scripts/static_content.py` 的空坐标 `float(None)` 崩溃（加 `_usable()` 守卫）。

## 四、自动部署修复（关键）

Cloudflare Workers Builds 连续 16 次提交构建失败（同秒 failure）。两处根因：
1. `package.json` 构建脚本用 `python`，但构建镜像 Ubuntu 24.04 只有 `python3` → 改为 `python3`。
2. `pnpm-lock.yaml` 仍 pin wrangler 3.114.17，与 `package.json` 的 ^4.170.0 冲突，`pnpm install --frozen-lockfile` 失败 → 移除过时 pnpm 锁文件。

修复后 check run `144559561257` conclusion=**success**，线上部署 Version `bcbee3ac`，自动部署链路确认可用。全程未手动执行 `wrangler deploy`。

## 五、验证

- `node --test deploy/worker/*.test.js`：94/94 通过。
- 6 个 `scripts/*.test.py`：全部 OK。
- `py -3 scripts/build_site.py`：成功（913 资源、35 html stamped）。
- 移除临时 DO 重置路由后重跑：node --check 三文件通过，94/94 + 6 个 py 测试全过。
- 线上核验：站点数据为空且格式正确、留言与访问统计归零、自动部署成功。

## 六、提交与历史

- 功能/数据/仓库修复提交 `4c89744`、`7abdaed`、`5973e9e`。
- 最终清空 GitHub 提交历史为 orphan 单提交并 force push（保留当前工作树，构建配置已修复确保自动部署继续可用）。

## 七、后续轮次（12-04 上午）

| # | 反馈 | 修复 |
| --- | --- | --- |
| 1 | 后台相册新建/编辑要能加位置信息 | `album-manager.js` 抽出 `searchPlaceAndSet()`，新建弹窗加「位置关键词」，卡片工具栏加「编辑相册」，编辑弹窗含名称/日期/位置 |
| 2 | 新建/编辑相册要日期选择模块 | 编辑弹窗 `date` 字段为 `type:'date'`，自动挂载 `LGDatePicker` 自绘日历 |
| 3 | 主页留言滚动模块不显示 | `site-content.js` 空留言时插入引导占位卡片，CSS 补 `.lgnewui-home-message-card--empty` 样式，模块空数据仍可见 |
| 4 | 时间轴「类型」下拉框桌面/移动端都看不到 | ① `dropdown.css` 面板 `position:absolute` → `fixed`（与 `place()` 视口坐标契约一致）② 时间轴分支补 `input.dataset.path/valueType`（提前 return 漏赋值导致保存丢值）③ 表单内下拉 `width:100%` ④ `place()` 弹层宽度跟随触发按钮并夹到 320px |
| 5 | 上传图片统一格式 | 前端 `imageAsWebp()` 覆盖 jpeg/png/webp/bmp/avif/tiff/ico：能编码 WebP 就转 WebP，不支持回退 JPG（透明填白）；GIF/SVG 保留原文件；后端 `media.js` 仅放行 WebP/JPEG/PNG 并嗅探文件头防伪造 |
| 6 | 活动清单出现两个「图片地址」 | 后台隐藏历史字段 `imgurl` 的上传框，只保留 `image`；数据键保留，前台 `firstImage(image,thumb,imgurl)` 兼容旧数据 |

- 测试：worker 单测 **97/97**；`scripts/*.test.py` 全 OK（admin-ui 19、build_site 3、content_schema 1、media_upload 13、rich_editor 7、static_content 7）；build 913 资源。
- 提交 `42a3873`、`7782795`（普通 push）；Workers Builds 自动部署成功。
- 核验：`/admin/dropdown.css` 含 `position:fixed` 与 `field-dropdown{width:100%}`；`/admin/app.js` 含 `imgurl` 屏蔽；`/admin/media-upload.js` 含 `convertImage`。

## 八、后续轮次（12-04 上午 · 足迹下线与留言面板）

| # | 反馈 | 修复 |
| --- | --- | --- |
| 1 | 后台「足迹」编辑页多余，且足迹内容混进地图「留言模式」 | 全链路下线 footprints 板块：后台导航/编辑器/字段配置、worker 契约与存储键（15→13 板块）、live-content 投影、`sitemap`/`map_footprints` 只取留言、前端 `site-content.js` 只保留情侣位置与距离、`lg-map.js`「留言模式」只用留言标记；删除 `d1-schema.sql` 种子行与 D1 中 `section='footprints'` 记录；删除 `site/data/content/footprints.json` |
| 2 | 后台留言页上方「实时留言」有 1 条、下方静态列表 0 条 | 留言数据真实来源是 Messages Durable Object，静态 `content.messages` 恒为空造成误导；后台留言板块改为只渲染实时留言面板（可隐藏/删除），不再显示空的静态列表 |

- 测试：worker 单测 **97/97**；`scripts/*.test.py` 全 OK（admin-ui 19、build_site 3、content_schema 1、media_upload 13、rich_editor 7、static_content 7）；`build_site.py` 913 资源、22 API、35 HTML。
- 核验：`deploy/admin-ui/` 无 footprints 残留；站点 14 个 php/html 的 `LGMAP_CONFIG` 不再注入 footprints；D1 `content` 表 14→13 行。


## 九、后续轮次（12-04 上午 · 批量提交与数据清空）

| # | 反馈 | 修复 |
| --- | --- | --- |
| 1 | 后台保存能否一次提交多个板块改动 | `git-admin.js` 新增 GitHub Git Data API 批量提交：一次保存把本次所有变化的板块合并为一个 commit（blobs → tree(base_tree) → commit(parents) → 更新 ref）；失败自动回退逐文件提交。保存按钮下新增提示「可以同时修改多个项目一并提交」 |
| 2 | 清空网站内容数据，保留网站设置与访问统计 | D1 `content` 表与本地 `site/data/content/*.json`、`site/data/site-content.json` 同步清空：`location`→`{}`，其余业务板块→`[]`；保留 `site`（站点设置）与 `commentSettings`。Durable Objects：清空留言（messages/hidden_messages/rate_limits，保留审核设置）与点赞/评论，保留访问统计 counters/seen |
| 3 | 仓库文件夹结构规范化 | `content/site-content.json` → `site/data/site-content.json`；`代码块.md`、`后台使用说明.md` → `docs/`；同步更新 build/预览/测试脚本与文档引用 |
| 4 | README 删除 loveylove.cn 字眼 | README 已移除来源站点说明，更新板块数（13）、快照路径与批量提交说明 |
| 5 | 清空 GitHub 提交记录 | 以 orphan 单提交重新初始化 main 并 force push |

- 测试：worker 单测 **101/101**；`scripts/*.test.py` 全 OK；`build_site.py` 913 资源、35 HTML。
- 清空后线上 `/api/site-content`：业务板块长度均为 0，`site` 设置保留，`location` 为 `{}`。

## 第三十二轮（12-04 上午）：相册位置搜索滚动 + 字体 + 删除/重命名相册

> 反馈：「创建相册页面的位置搜索结果无法上下滑动，搜索结果显示的字体应使用网站中的优美字体，添加删除/重命名相册的功能」

| # | 反馈 | 结果 |
| --- | --- | --- |
| 1 | 位置搜索结果无法上下滑动 | 根因：结果用 dialog 内 `LGDropdown` 浮层渲染，面板高度超出行高被 dialog 裁切，滚动手势落在不可滚区域。改为在弹窗内渲染**独立可滚动列表**（新增 `type:'list'` 字段），`max-height:min(48vh,320px)` + `overflow-y:auto` + `-webkit-overflow-scrolling:touch`；headless 实测 12 条结果 scrollTop 可正常滚动 |
| 2 | 搜索结果显示网站优雅字体 | 列表项使用主站衬线字体栈 `var(--lg-font-main,'Noto Serif SC'),'Noto Serif SC','Songti SC',serif`，并显示「城市 · 地址」弱化提示 |
| 3 | 添加删除/重命名相册功能 | 相册卡片工具栏新增「重命名相册」（弹窗只改名称）与「删除相册」（二次确认，说明相册内照片会移出但图床文件不删），分别调用 `LGAdminAlbums.renameAlbum/deleteAlbum` |

- 改动文件：`deploy/admin-ui/lg-modal.js`（新增 list 字段）、`deploy/admin-ui/album-manager.js`（位置结果改 list、重命名/删除按钮与函数）、`deploy/admin-ui/role-ui.css`（列表滚动与字体样式）、`scripts/admin-ui-contract.test.py`（新增 2 条契约，21 OK）。
- 测试：worker **99/99**；`scripts/*.test.py` 全 OK（admin-ui 21 / build 3 / schema 1 / media 13 / rich 7 / static 7）；`build_site.py` 913 资源 / 35 HTML。
