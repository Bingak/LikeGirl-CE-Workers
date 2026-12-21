# 视频 / 相册 / 后台差距诊断报告

> 用途：交给下一位实现 Agent。此次只做诊断和资料归档，**没有新增业务代码修改**。
> 仓库：`D:\Programing\LikeGirl`。开始前先 `git diff`：已有 7 个未提交文件与下方“已完成”有关，应保留，不要重置。

## 1. 目标清单

1. 时间轴新增「视频」类型，后台可上传并预览；前台能播放。
2. 相册后台上传视频后自动取封面、时长，不要求手填；相册首页、相册详情都能显示视频封面/时长并正常播放。
3. 相册小卡片点图片或视频封面只打开媒体；点卡片空白/箭头才进 `album-detail.php`；`+N` 遮罩保持进入详情。
4. 修复所有播放器进度条不能拖动。
5. 站点默认视频压缩质量 70%；保留手动调节能力。
6. 后台默认发布时间为当前时间（新条目不用手填）；天气取编辑者所在位置。
7. 仅图片右下角显示格式/分辨率/大小；视频不显示这些标签。
8. 对齐参考站时间轴文字 `— ——与你，不止今天` 的内容来源、位置、字体和装饰。

## 2. 参考站资料

参考站：`https://loveylove.cn`。已抓取到 `.build/report-src/`：

| 文件 | 用途 |
|---|---|
| `assets_js_page-timeline.js` | 参考站时间轴渲染，主要参考 |
| `assets_js_lg-interaction.js` | 图片/视频点击交互 |
| `Style_js_video-modal.js` | 参考站播放器弹层 |
| `Style_css_timeline.css` | 时间轴样式、文字签章、媒体信息位置 |
| `Style_css_video-modal.css` | 播放器样式 |
| `DPlayer.min.js` | 参考站 DPlayer v1.27.1，304896 字节 |
| `timeline-api.json` | 参考站 `services/timeline.php` 实际返回样例 |

两个 `assets_css_timeline.css` / `Style_css_style.css` 是 404 占位，不要使用。

### 参考行为

- 时间轴：文字签章在卡片底部，签名文案是数据字段，不是统一写死。实际数据 `id=6` 是视频条目，有视频 URL、默认封面、时长，`mediaMeta` 为空；`id=3` 图片才有 `mediaMeta`。
- 签章：参考 JS 在有 `signature` 时渲染 `— ` + `signature`，否则 `By ` + 作者名；签章在 footer 右侧，带底部细渐变线、引号图标、手写体轻微旋转。对应 CSS 在参考 `Style_css_timeline.css`。
- 相册：参考站设计是普通卡片负责跳详情，媒体本体负责打开查看器。

## 3. 当前实现进度（未提交，可复用）

已改：

- `deploy/admin-ui/media-upload.js`：视频压缩引擎已有，新增导出 `extractVideoMetadata`、`formatVideoDuration`；**默认质量已是 0.7**。`album-manager.js` 上传视频时已改为并行抽封面/时长、上传 JPEG 封面、写入 `VideoCover/video_cover/photo_thumb/video_duration/duration`。
- `deploy/worker/live-content.js`、`deploy/worker/index.js`：相册接口已开始输出视频封面、时长，修掉“视频被当封面”的旧逻辑。
- `site/src/site-content.js`、`site/public/Style/css/loveImg.css`、`site/public/assets/js/page-album-detail.js`：媒体盒已支持真实封面与视频时长角标。

**注意**：`site/src/site-content.js` 是源码；实际浏览器加载的是生成后的 `site/public/assets/js/site-content.js`（当前仓库该直接路径不存在，按现有构建链产出/部署）。只改 src 不能当作线上已验证。

## 4. 关键问题与定位

### P0 · 播放器进度条拖了会弹回

- 文件：`site/public/Style/js/video-modal.js`（懒加载本地 `/Style/dplayer/DPlayer.min.js`，v1.27.1，和参考站文件内容基本相同）。
- 实测（Edge 430×900）：时间轴视频时长 22.195s，进度条宽约 355.6px。按住拖到 80% 时可视进度显示到 `79.72%`，松手后 target/`currentTime` 却回到约 0～0.8 秒，最终进度 `3.39%`。
- 根因：DPlayer 拖动中的预览用真实 `getBoundingClientRect().left`；松手 seek 时却调用 `getBoundingClientRectViewLeft()`，该方法把首次探测得到的 `offset` 缓存起来。弹层/页面入场 transform、滚动导致缓存失效，实测有效 left 从约 37px 变成约 309px，于是定位错。
- 修复方向：不要只改 CSS。给本项目的播放器覆盖进度条交互：统一用当前 `getBoundingClientRect()` 计算比例，并处理触屏/指针捕获；或者可靠清除 DPlayer 实例的旧偏移。验收要测点击、拖到 25/50/80/95%、拖出边界、桌面和触屏。

### P0 · 时间轴后台模型过旧，视频闭环未完成

- `deploy/admin-ui/app.js`：
  - `rowDefaults.timeline`（约 L25）仍是 `{title,date,content,city,coords,type,mediaUrl,thumbUrl,duration}`。
  - `toggleTimelineVideoFields`（L358）虽识别 `type=video`，但只显示 `mediaUrl`，封面/时长仍存在字段区；上传视频不会像相册那样自动写封面/时长。
  - `addObjectFields`（L675）仅补空键；`save()`（L2068）只补照片日期、规范化内容、PUT `/api/admin/content`。没有默认当前时间，也没有天气快照。
- `deploy/worker/live-content.js` 的 `projectContent()` 基本透传 `content.timeline`；`deploy/worker/src/api-data.generated.js` 里现有视频仍是旧结构（如 `date/content/type/mediaUrl/thumbUrl/duration`），而前台新版使用 `title/desc/year/month/day/time/weather/weatherIcon/mood/signature/mediaMeta`。
- 要做：定一份 canonical timeline 结构，在 Worker 读/写边界统一兼容旧字段；后台新建视频时复用媒体压缩器抽首帧/时长，保存到 D1 后公开 `/api/timeline` 应立刻可读。若 D1 数据不会自动重建，补迁移或保存时回写，不能只改 `.generated.js`。

### P0 · 旧视频没有静态封面

- 相册小卡片新上传逻辑已经有封面，但线上已存在视频的 `photo_thumb` 仍可能是视频 URL；`album-manager.js` 设置封面时也明确要求存在静态图。
- 要做：对已有视频一次性抽帧/补静态封面（或上传后回填），再核对 `projectContent()` 输出的 `photo_thumb/VideoCover` 一定是图片；找不到图时用干净占位图，不要把 `.webm/.mp4` 当 `poster`。同步检查相册封面、详情懒加载和 OG/缩略图。

### P1 · 相册小卡片误跳详情未能复现

- 当前源码 `site/src/site-content.js` 的 `bindCardJump(card, href)` 在卡片上导航（只有 `a/button` 放行），随后 `.lg-photo-box` 的点击处理器有 `preventDefault() + stopPropagation()`；图片走 `ViewImage.display`，视频走 `VideoModal.open`。
- 我用真实 Edge 点击线上相册页：第 1 个视频打开 `.video-modal.active`，第 2 张图片打开 `.view-image`，均未跳转。因此不是“代码完全没写”。
- 仍需加固：`bindCardJump` 直接排除 `.lg-photo-box, .lg-media, .lg-overlay`，避免触摸/重绘/事件顺序导致父级兜底跳转；检查真实手机触屏、覆盖层 `pointer-events`、旧缓存资源。不要把箭头或 `+N` 的跳详情行为改坏。

### P1 · 默认 70% 压缩已完成，但需收口

- `media-upload.js`：`DEFAULT_QUALITY=0.7`，`normalizeQuality` 缺省回 0.7，`videoBitrate` 在 0.7 时约 1.725 Mbps；`album-manager.js` 上传使用 `compression.DEFAULT_QUALITY || 0.7`。
- 要做：搜索所有视频上传入口，确保都走同一引擎且没有写死旧值（如 0.6/0.9）；核对界面滑块默认显示 70%。不用重新设计算法。

### P1 · 时间、天气、作者/签章

- 时间：新建 timeline 时用设备本地当前时间生成日期/时刻并作为发布时间；历史条目保持原值，不要编辑旧条目时偷偷改成现在。
- 天气：`deploy/worker/weather.js` 已有 `weatherPayload(location, query, cache, cf, extra)`；后台保存时按编辑者定位取一次快照，写入前台需要字段（现前端读取天气/图标等）。不能取访客 IP 或照搬参考站旧数据。
- 签章/作者：当前 `site/public/assets/js/page-timeline.js` L453、L474 写的是 `item.signature ? ('— ' + item.signature) : '——与你，初心不忘'`；参考站是缺省 `By author.name`，当前数据字段必须从后台内容/接口来。位置和 CSS 已接近参考站，剩余是数据与兜底文案统一，并核对移动端不溢出。

### P2 · 视频/图片信息标签

- 当前 `page-timeline.js` 图片和视频分支都会读 `mediaMeta` 生成标签（约 L483、L510）；参考站只有图片显示。
- 要做：视频分支强制隐藏这些标签；图片标签保持在图片右下角，仅显示格式/尺寸/大小。相册网格里的“视频 · 时长”是时长角标，不属于这组技术标签，可保留。

## 5. 建议实施顺序

1. **先修播放器拖动**（独立问题，改动小、收益大）。
2. 统一 timeline 数据契约；后台视频类型 + 自动封面/时长 + 默认当前时间/天气；Worker 兼容旧数据并回写。
3. 补旧视频封面迁移；检查相册接口输出。
4. 加固相册点击拦截，并在真实手机验证；确认 70% 所有入口。
5. 清理视频技术标签、签章兜底和样式，做桌面/手机回归。

## 6. 验收清单

- [ ] 后台上传新视频：不手填封面/时长；缩略图是静态图，时长正确；公开 API 和前台刷新后都出现。
- [ ] 旧视频：相册封面不再用视频文件充当图片；播放正常。
- [ ] 相册：点图/点视频封面不跳详情；点箭头、空白、`+N` 仍进详情。
- [ ] 播放器：进度条拖动后从目标位置继续播放，不回弹；控制栏自动隐藏后仍可操作；手机触屏正常。
- [ ] 压缩：各视频入口默认 70%，手动调档生效。
- [ ] 新发布：默认当前时间；天气为编辑者所在地；旧记录不被改写。
- [ ] 视觉：文字签章与参考站位置一致；仅图片有技术信息标签且位于右下角。
