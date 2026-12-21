# 生产转交文档 · LikeGirl / Love Nest

> 交接时间：2026-12-21 21:10 (+08:00)
> 交接状态：**线上已部署，仓库未提交**
> 交接范围：时间轴视频能力 + 相册视频封面 + Range 支持 + 加载体验优化

---

## 1. 项目概览

| 项 | 值 |
|---|---|
| 本地仓库 | `D:\Programing\LikeGirl` |
| 分支 / 远端 | `main` → `https://github.com/Bingak/LikeGirl-CE-Workers.git` |
| 线上域名 | `https://love.lonelybing.top` |
| Worker 名 | `loveylove-personalized` |
| 当前部署版本 | `d015200a-0111-45a1-811b-442eab18031e` |
| 当前构建戳 | `cb=babbe6fc510d` |
| 最后已提交 commit | `3180412 fix: restore video metadata flow and player autoplay`（2026-12-21 16:14） |
| 图片 CDN | `https://img.lonelybing.top/file/...`（走 `IMGBED_KV`） |

### 架构

```
site/public/           ← 源模板（提交进仓库，手工编辑的唯一真源）
  ├─ *.php             页面
  ├─ Style/css/        样式
  ├─ Style/js/         页面脚本（含 video-modal.js）
  ├─ assets/js/        业务脚本（page-timeline.js / page-album-detail.js）
  └─ uploads/          站内静态媒体（视频封面等）
site/src/site-content.js   ← 由构建脚本注入到页面的共享渲染层
site/data/content/*.json   ← 内容快照（与 D1 同步）
deploy/admin-ui/       ← 管理后台（提交进仓库，直接 copy 进构建产物）
deploy/worker/index.js ← Worker 入口（路由 / Range / API 转发）
deploy/worker/assets/  ← 【构建产物，gitignore】不要手改
.build/                ← 【构建产物 + 调试脚本，gitignore】

构建：site/public + site/src → .build/public → deploy/worker/assets
部署：wrangler 把 deploy/worker 推上 Cloudflare
```

### 数据层

| 绑定 | 标识 |
|---|---|
| `DB` (D1) | `likegirl-content` / `d618af36-e5a9-4fb1-8be7-86fe4ce2813d` |
| `IMGBED_KV` (KV) | `d5cbb049436f40838cf3c61e86e00c2d` |
| `ENGAGEMENT` (DO) | `engagement-v1` |
| `MESSAGES` (DO) | `messages-v1` |

内容表结构：`content(section TEXT, value TEXT, updated_at ...)`，`value` 是整段 JSON 数组。**改内容必须整段重写**，不能部分 UPDATE。

---

## 2. 构建与部署

### 2.1 构建

```powershell
cd D:\Programing\LikeGirl
python scripts\build_site.py
```

> ⚠️ `package.json` 里写的是 `python3`，**Windows 上必须用 `python`**，直接 `npm run build` 会失败。

正常输出末尾：

```
3/4 Emitting API data module ...
      cache-busted 12 html pages (cb=xxxxxxxxxxxx)
      23 API responses, 881 assets indexed
4/4 Copying rewritten workspace to deploy/worker/assets ...
      stamped 16 html pages
      staged 881 files (881 present)
Done.
```

`cb=` 每次构建都会变，这是 HTML 引用 CSS/JS 的缓存戳，不用手改。

### 2.2 部署

```powershell
node node_modules\wrangler\bin\wrangler.js deploy
```

- 部署前**必须**先跑构建，否则 `deploy/worker/assets` 是旧快照。
- 结尾出现 `Current Version ID: xxxxxxxx` 即成功。
- ⚠️ 已知坑：`wrangler d1 execute` 即使 `"success": true` 也可能以 **exit code 1** 退出，不要误判为失败。

### 2.3 验证

```powershell
# Range 支持（视频可拖动的前提）
curl.exe -s -o NUL -D - -r 0-1023 https://love.lonelybing.top/uploads/timeline-20221009-autumn-warmth.mp4
# 期望：HTTP/1.1 206 + Content-Range: bytes 0-1023/4076009 + Accept-Ranges: bytes

# 越界 Range
curl.exe -s -o NUL -D - -r 99999999- <同上>
# 期望：HTTP/1.1 416 + Content-Range: bytes */4076009
```

---

## 3. 本轮改动清单（14 个文件，全部已上线）

### 3.1 Worker 层

#### `deploy/worker/index.js`

**a) 相册接口补齐视频字段**（`apiGet()` 内 photos 映射，约 L169-186）

原实现只认 `isVideo` 布尔，`photo_thumb` 原样透传（可能直接是视频地址，`<img>` 必然破图）。现改为：

- 从 URL 后缀自动识别视频（`/\.(mp4|m4v|mov|webm|ogv|ogg|avi|mkv|3gp)$/`），不再依赖 `isVideo` 字段
- 按优先级挑「静态封面」：`VideoCover → video_cover → thumbUrl → thumb → photo_thumb`，且**必须不是视频地址**
- 输出 `isVideo / photo_type / VideoCover / video_cover / thumbUrl / video_duration / duration`

**b) 真 Range 支持**（新增 `parseByteRange()` / `binaryResponse()`，约 L358-441）

这是本轮最关键的基础设施修复。Cloudflare Assets 绑定**不处理 Range**，一律回 200 全量，导致 `<video>` 拿不到 206、进度条拖不动。现在：

- `Accept-Ranges: bytes` 挂在所有二进制响应上
- 有 `Range` 时读全量 → `slice()` → 回 `206` + `Content-Range`
- 越界回 `416` + `Content-Range: bytes */<total>`
- 无 `Range` 且已知长度时**零拷贝**直接流式透传
- 支持 `bytes=N-M` / `bytes=N-` / `bytes=-N` 三种形式
- `arrayBuffer()` 解码后删除 `Content-Encoding`，否则客户端二次解码

`fetchAsset()` 里把 `Range` 头**主动删掉**再交给 Assets 绑定——因为绑定会忽略它并返回全量，切片由 `binaryResponse()` 自己做。

#### `wrangler.jsonc`

`assets.run_worker_first` 的豁免列表从 `!/uploads/*` 拆成**只豁免图片后缀**：

```jsonc
"!/uploads/*.jpg", "!/uploads/*.jpeg", "!/uploads/*.png", "!/uploads/*.webp",
"!/uploads/*.avif", "!/uploads/*.gif", "!/uploads/*.svg", "!/uploads/*.ico",
```

视频/音频**故意不豁免**，必须经过 Worker 才能拿到 206。图片仍然走边缘直出，不消耗 Worker 配额。

#### `deploy/worker/live-content.js`

- 新增 `firstStill()` / `albumFallback()`：相册封面挑选时跳过视频地址
- `mapAlbum()` 封面改为 `firstStill(a.cover, a.image, a.thumb) || albumFallback(own)`
- `detailPhoto()` 输出 `video_duration` / `duration`，`photo_thumb` 优先取静态封面
- `projectContent()` 里 `map_album_photos_<code>` 增加 `video_duration` 透传

### 3.2 管理后台

#### `deploy/admin-ui/album-manager.js`

- 新增 `videoDuration(photo)`：把 `video_duration/duration/photo_duration` 格式化成 `mm:ss`
- `compress()` 的视频判定从 `file.type.indexOf('video/')===0` 改为 `fileIsVideo(file)`（覆盖扩展名识别）
- 「设为封面」加保护：视频照片必须有真实静态封面才能设，否则提示等自动封面生成
- 视频格子徽章显示 `▶ 视频 · 00:17`
- **上传链路重写**（约 L798-848）：并行跑「压缩」和「抽元数据」→ 上传视频 → 上传首帧封面 → 一次写入 `photo_url / photo_thumb / VideoCover / video_cover / video_duration / duration / isVideo`

#### `deploy/admin-ui/media-upload.js`

- 导出 `extractVideoMetadata` / `formatVideoDuration`（供 `album-manager.js` 调用）

### 3.3 前台

#### `site/public/Style/js/video-modal.js`

新增 `installSeekFix(player)`（约 L109-215），接管 DPlayer 1.27.1 的进度条。原版两个坑：

1. 拖动预览用 `getBoundingClientRectViewLeft()`（内部把 offset 缓存在静态属性上，只算一次），松手提交又用同一套公式重算 → 坐标系一旦偏移（弹窗 transform / 滚动 / 缩放）比例就错
2. 提交后立刻 seek，`timeupdate` 可能先带旧时间回来，把 bar 又刷回旧值

修法：在播放器容器上挂 `mousedown/touchstart` **捕获阶段**，截断原生监听；自己用实时 `getBoundingClientRect()` 算比例；seek 前 `player.moveBar = true` 锁住 bar 更新，`seeked` 事件或 2s 兜底解锁。贴片尾时目标时间留 50ms，避免 seek 到 `duration` 触发 `ended` 回 0。

> ⚠️ 此修复本身正确，但对「没有 Duration 的视频」无效——见 §5。

#### `site/public/assets/js/page-album-detail.js`

- 新增 `DEFAULT_VIDEO_COVER = '/Style/img/video-cover-default.webp'`
- 新增 `imageSafe(url)`：视频地址一律换成默认封面，杜绝 `<img src=视频>`
- 新增 `videoDuration(item)`：秒数 → `mm:ss`
- 视频缩略图 `<video>` 三件事：`src` 加 `#t=0.1`、`poster` 兜底默认封面、`preload="metadata"`
- 缩略图显影逻辑重写（约 L243-280）：`loadeddata` / `seeked` / `canplay` / `error` 四路监听 + `loadedmetadata` 后主动 `currentTime = 0.1` + 3 秒兜底 `done()`。原实现只监听 `loadeddata` 却从不 seek，解码不出画面 → `.loaded` 加不上 → CSS 的 `opacity:0` 让卡片永远是黑块

#### `site/public/assets/js/page-timeline.js`

- 新增 `Utils.isVideoFileUrl()` / `Utils.resolveVideoCover()` / `DEFAULT_VIDEO_COVER`
- 新增 `SIGNATURE_FALLBACK = '— — ——与你，不止今天'`：签章兜底文案必须含中文，字体栈 `'Dancing Script', 'Liu Jian Mao Cao', cursive` 里 Dancing Script 只有拉丁字形，纯拉丁文案会让中文手写体永远不触发
- `video` 分支：封面统一走 `resolveVideoCover()`，兜底 `<video>` 用 `opacity:0` 藏（`display:none` 的视频很多浏览器不预取 metadata，首帧取不到）
- 图片分支补签章 footer（三个分支视觉统一）
- 新增 `_revealAvatars()`：时间轴头像由本文件直接拼裸 `<img>`，没走 `site-content.js` 的 `image()`，而 `loveImg.css` 给 `.lg-author__avatar` 设了 `opacity:0`，必须补 `.loaded` 才可见

#### `site/src/site-content.js`

- `image()`：加 `decoding='async'`，解码后补 `.loaded`（已缓存则立即补）
- `video()`：`poster` 拒绝视频地址并兜底默认封面，`src` 加 `#t=0.1`，四路事件 + 主动 seek + 3 秒兜底
- 新增 `imageSafe()` / `durationLabel()` / `DEFAULT_VIDEO_COVER`
- `cover()` 走 `imageSafe()`
- 视频无静态封面时 `thumb` 留空（交给 `<video>` 取首帧），**绝不把视频地址塞进 `<img src>`**
- `bindCardJump()` 加 `CARD_JUMP_EXCLUDE = '.lg-photo-box, .lg-media, .lg-overlay'`：媒体区自己处理点击（图片走 ViewImage、视频走 VideoModal），卡片跳转必须让路，否则「先弹预览、再跳相册」双重响应

### 3.4 样式

| 文件 | 改动 |
|---|---|
| `Style/css/loveImg.css` | `.lg-photo / .lg-author__avatar` 初始 `opacity:0 + blur(35px)`，`.loaded` 后清晰；`translateZ(0) + will-change` 隔离合成层；filter 过渡 0.7s→0.45s（修相册页快速滑动卡顿）；新增 `.lg-video-duration` 角标 |
| `Style/css/photo.css` | 同上，补 `opacity:0` + `translateZ(0)` |
| `Style/css/lgnewui-home-style.css` | `.lgnewui-event-bg-img` 初始 `opacity:0 + blur(35px)`，`.loaded` 后清晰 |
| `Style/css/timeline.css` | 签章窄屏防溢出：`flex:0 1 auto` / `min-width:0` / `max-width:100%` / `overflow-wrap:anywhere` / `text-align:right` |

### 3.5 数据

`site/data/content/photos.json`：id=35 补全六个字段。

线上 D1 已同步（`changes: 1`），当前记录：

```json
{
  "id": 35,
  "album_code": "1796642579696",
  "photo_url": "https://img.lonelybing.top/file/Love/XiangCe/1797836580778_5c007fb93101.webm",
  "photo_thumb": "/uploads/video-cover-1797836580778.webp",
  "VideoCover": "/uploads/video-cover-1797836580778.webp",
  "video_cover": "/uploads/video-cover-1797836580778.webp",
  "thumbUrl": "/uploads/video-cover-1797836580778.webp",
  "video_duration": "00:17",
  "duration": "00:17",
  "isVideo": true,
  "photo_date": "2026-12-21"
}
```

封面文件：`site/public/uploads/video-cover-1797836580778.webp`（720×1280，117,608 B，webp q0.78，由真实首帧 1080×1920 缩制）

---

## 4. 已验证项

| 项 | 方法 | 结果 |
|---|---|---|
| Range 起始段 | `curl -r 0-1023` | `206` + `bytes 0-1023/4076009` + `Accept-Ranges: bytes` ✅ |
| Range 尾段 | `curl -r -1024` | `206` + `bytes 4074985-4076008/4076009` ✅ |
| Range 开放段 | `curl -r 1000-` | `206` + `bytes 1000-4076008/4076009` ✅ |
| Range 越界 | `curl -r 99999999-` | `416` + `bytes */4076009` ✅ |
| 视频封面可访问 | `curl` | `200 image/webp 117608` ✅ |
| 相册页封面渲染 | CDP 430×932 截图 | 视频格子显示真实画面（校园电动观光车），非黑块 ✅ |
| 相册接口 | `curl photo-list.php` | `200`，返回 `video_duration: "00:17"` ✅ |
| JS 语法 | `node --check` × 8 文件 | 全部通过 ✅ |

---

## 5. 未完成项与已知问题

### 5.1 【阻塞】视频进度条无法拖动 —— 根因已定位，修复方案已选定但未落地

**现象**：打开视频弹层，拖进度条松手后回到 0，无法 seek。

**根因**：不是播放器代码问题，是**媒体文件本身**。`MediaRecorder` 录制的 WebM 是流式封装，我用 EBML 遍历确认：

```
EBML      size=31
Segment   size=unknown        ← 没写总长度
  Info    size=25
    TimecodeScale / MuxingApp / WritingApp
    ✗ 没有 Duration (0x4489)  ← 浏览器算不出总时长
  Cluster size=unknown        ← 每个 Cluster 也没写长度
  Cluster size=unknown
  Cluster size=unknown
```

浏览器因此给出 `duration = Infinity`，进度条比例 `currentTime / duration` 恒为 NaN，拖动提交后无从计算目标时间。

**已验证的解法**（在 Chrome/Edge 159 实测，canvas.captureStream → MediaRecorder 录 3 秒）：

| 录制 mimeType | 产物 duration | seekable |
|---|---|---|
| `video/webm;codecs=vp9,opus` | `Infinity` | `[0, null]` ❌ |
| `video/mp4;codecs=avc1.42E01E,mp4a.40.2` | `1.4767` | `[0, 1.4767]` ✅ |
| `video/mp4` | `2.9346` | `[0, 2.9346]` ✅ |

即：**把后台压缩的视频直接录成 MP4，问题从源头消失**，不需要装 ffmpeg、不需要转码、不需要改播放器。

**待改两处**（`deploy/admin-ui/media-upload.js`）：

```js
// L32-39  chooseVideoMimeType()
// 现在：
var candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
// 改成（webm 降级作兜底）：
var candidates = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm'
];
```

```js
// L82-85  blobFile()
// 现在硬编码 .webm 扩展名：
return new File([blob], base + '.webm', { type: blob.type || 'video/webm', ... });
// 改成按实际 mime 推导：
var ext = /mp4/i.test(blob.type || '') ? '.mp4' : '.webm';
return new File([blob], base + ext, { type: blob.type || 'video/webm', ... });
```

**附带需要改的文案**（同文件 L419、L632）：
- `'unsupported-codec': '当前浏览器不支持 WebM 录制…'` → 改成中性表述
- `note.textContent = '…视频在浏览器内以 WebM 重新编码。'` → 改成 MP4/WebM

**风险**：`MediaRecorder` 的 MP4 支持依赖浏览器。Chrome/Edge 126+ 已支持 H.264 录制；Firefox 目前仍只支持 WebM，会自然降级到候选表后面的 webm（此时 seek 仍不可用，但至少能播）。Safari 支持 MP4。这是可接受的降级。

### 5.2 【未验证】存量 webm 无法原地修复

已存在的 `1797836580778_5c007fb93101.webm` 是 Infinity duration，改代码不会追溯。理论上可用「浏览器内 `captureStream → MediaRecorder(mp4)`」重封装（脚本 `.build/transcode-webm-to-mp4.cjs` 已写好但未跑通），也可装 ffmpeg 后 `ffmpeg -i in.webm -c copy out.mp4`。

> ⚠️ **诚实说明**：我最后两次实测（`.build/cdp-dur-compare.cjs`、`.build/cdp-dur-log.cjs`）在 `about:blank` 里对两个视频都拿到 `duration: null`，与之前在 `timeline.php` 页面内的结果不一致，怀疑是 headless 环境或 CORS 干扰。**「线上那个 mp4 的 duration 是否正常」这一点尚未闭环验证**，接手后第一件事应该在真机/正常浏览器里打开 `https://love.lonelybing.top/timeline.php`，点开视频看进度条能不能拖，以此作为判定基准。

### 5.3 时间轴视频元信息（mediaMeta）

`page-timeline.js` 的 `video` 分支**已移除**原先渲染 `mediaMeta`（格式/分辨率/大小/时长）的那段代码（见 diff 约 L564-576），因为字段一直没数据源。要恢复需配套：

- 后台 `app.js` 上传视频时计算 `mediaMeta`（复用 `extractVideoMetadata` 的 `videoWidth/videoHeight/duration`）
- 文件大小从上传结果里拿
- 写入 content JSON 的 `mediaMeta: { format, resolution, resolutionLabel, fileSize, duration }`

### 5.4 时间轴新建行默认值

`deploy/admin-ui/app.js` 的 `create()`（约 L340-358）目前不填默认时间/天气。待做：

- 默认 `date` = 当前时间（`YYYY-MM-DD HH:mm`，`normalizeItem` 支持这个格式并派生 year/month/day/time）
- 保存时按编辑者定位取天气快照

### 5.5 天气图标映射

`page-timeline.js` L382-384 把 `item.weatherIcon` 直接写进 `<i class="ph-fill ...">`，所以 **`weatherIcon` 必须是 phosphor 图标名**（`ph-sun` / `ph-cloud` 等）。

而 `deploy/worker/weather.js` 返回的是**和风天气的数字码**。两者之间缺一层映射，必须补，否则图标全部空白。

### 5.6 `normalizeContentForSave` 补字段

`deploy/admin-ui/app.js` 的 `normalizeContentForSave()` 需要补 `date` 派生字段与 `desc` 兜底。

### 5.7 旧视频封面迁移

除 id=35 外，若还有其他历史视频记录 `photo_thumb` 存的是视频地址，需要批量迁移。当前 D1 全量扫描结果只有 2 个视频：

```
photos[34].photo_url  = ...1797836580778_5c007fb93101.webm   ← id=35，已修
timeline[2].mediaUrl  = /uploads/timeline-20221009-autumn-warmth.mp4  ← mp4，无此问题
```

即**当前无遗留脏数据**。

### 5.8 【重要】仓库未提交

**14 个改动文件 + 3 个未跟踪，一次都没 commit、一次都没 push。** 线上跑的代码和 GitHub 上的 main 已经分叉。接手后必须先提交，否则下次任何人 `git checkout` 都会丢掉本轮全部工作。

---

## 6. 当前工作区状态

```
 M deploy/admin-ui/album-manager.js
 M deploy/admin-ui/media-upload.js
 M deploy/worker/index.js
 M deploy/worker/live-content.js
 M site/data/content/photos.json
 M site/public/Style/css/lgnewui-home-style.css
 M site/public/Style/css/loveImg.css
 M site/public/Style/css/photo.css
 M site/public/Style/css/timeline.css
 M site/public/Style/js/video-modal.js
 M site/public/assets/js/page-album-detail.js
 M site/public/assets/js/page-timeline.js
 M site/src/site-content.js
 M wrangler.jsonc

?? .acl-recovery/
?? VIDEO_GAP_REPORT.md
?? site/public/uploads/video-cover-1797836580778.webp
```

`.build/` 下有一批调试脚本（gitignore，可删），有用的几个：

| 脚本 | 用途 |
|---|---|
| `cdp-eval.py` | 通过 CDP 在页面内执行 JS（改 CSS 前测 `getBoundingClientRect` 用） |
| `cdp-grab-frame.cjs` | 从视频 URL 抓指定时间点的帧，存 JPEG |
| `cdp-resize.cjs` | canvas 缩放 + 转 webp/jpeg，可指定宽度和质量 |
| `ebml-walk.cjs` | 遍历 WebM/EBML 结构，查 Duration / Cluster 是否写长度 |
| `patch-photo35.cjs` | 给 id=35 回填封面的 D1 补丁生成器 |
| `cdp-seek-test.cjs` | 在真实页面里模拟拖动进度条，采样 currentTime 与 bar 宽度 |

---

## 7. 交接后建议执行顺序

1. **先提交**：`git add -A && git commit -m "feat: 视频 Range 支持、相册视频封面、时间轴视频卡片"`，然后 push
2. **确认线上现状**：真机打开 `timeline.php` 点视频，看进度条能否拖。这一步决定 §5.1 的优先级
3. **落地 MP4 录制**：改 `media-upload.js` 两处（§5.1），重新构建部署
4. **新录一个视频验证**：上传 → 检查接口返回的 `photo_url` 后缀是不是 `.mp4` → 点开拖进度条
5. **存量 webm 处理**：如果第 2 步确认 webm 拖不动，装 ffmpeg 重封装，或让用户重传
6. 再做 §5.3–5.6 的增强项

---

## 8. 踩过的坑（给接手的人省时间）

| 坑 | 真相 |
|---|---|
| `npm run build` 报找不到 `python3` | Windows 上脚本名是 `python`，直接 `python scripts\build_site.py` |
| `wrangler d1 execute` exit code 1 | 只要输出里有 `"success": true` 就是成功，wrangler 的退出码不可信 |
| `wrangler --json` 输出解析失败 | 前面混了日志行，用 `s.slice(s.indexOf('['))` 截 |
| 改了 `site/public` 但线上没变 | 忘了跑构建。`deploy/worker/assets` 是产物，不重新构建不会更新 |
| 改了 CSS 但浏览器还是旧的 | Worker 对 `/assets/*`、`/Style/*` 发 `immutable` 一年缓存。构建会改 `cb=` 戳，但**直连静态 URL 测不出变化**，要带 `?cb=` 或换隐身窗口 |
| Assets 绑定返回 200 全量、无视 Range | Cloudflare 的行为。必须 `run_worker_first` 把视频路径留给 Worker 自己切 |
| 视频缩略图是黑块 | `preload="metadata"` 只读头部，解不出画面。必须 `#t=0.1` + 主动 `currentTime = 0.1` |
| 头像永远透明 | `loveImg.css` 给 `.lg-author__avatar` 设了 `opacity:0`，靠 `.loaded` 解锁。手拼裸 `<img>` 的地方必须自己补 |
| 时间轴签章字体不对 | 字体栈里 `Dancing Script` 只有拉丁字形。文案必须含中文才能命中 `Liu Jian Mao Cao` |
| 点媒体格子跳了两次 | 卡片整卡可点 + 媒体自己弹预览。必须 `closest('.lg-photo-box, .lg-media, .lg-overlay')` 排除 |
| `display:none` 的 video 取不到首帧 | 很多浏览器不预取。用 `opacity:0` + `position:absolute` |

---

## 9. 环境依赖

| 依赖 | 状态 |
|---|---|
| Node.js | 已装（wrangler 4.170.0 在 `node_modules`） |
| Python | `C:\Users\lonel\AppData\Local\Programs\Python\Python315\python.exe`（3.15.2） |
| wrangler 登录态 | 已登录（`zhaozs.0514@gmail.com`） |
| ffmpeg | **未安装**（winget 下载被网络阻断）。§5.1 走 MP4 录制方案则不需要 |
| CDP 调试口 | `127.0.0.1:9333`（headless Edge 159），调试脚本依赖它 |

---

*本文档由交接时的工作区实测生成，所有路径、行号、数值均来自当前代码与线上响应，未做推测。*
