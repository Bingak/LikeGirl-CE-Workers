# Bing & Yoren — LOVE NEST の小窝

正式发布版：一个由 Cloudflare Workers 托管的静态LOVE NEST。页面模板、静态资源与 API 数据快照全部随仓库提供，`npm run build` 即可生成完整部署包；构建不依赖外部归档、素材站下载或爬取。

部署架构、配置与排障见 [代码块.md](docs/代码块.md)；后台各板块的使用说明见 [后台使用说明.md](docs/后台使用说明.md)。

## 仓库结构

- `site/public/`：站点页面模板与静态资源，构建后作为部署根目录。
- `site/data/`：`site/data/content/` 是后台逐板块同步的 13 份规范内容 JSON；顶层只保留内置聊天记录 `chat-data.json` 与一言池 `random_quote.json` 两份非投影输入。其余接口由构建从规范内容生成，本地预览也读取同一份规范内容。
- `site/src/`：构建时注入页面的前端脚本（内容水合、互动统计等）。
- `site/manifest.json`：资源 URL 与本地文件映射，供预览与构建重写使用。
- `site/serve.py`：零依赖本地预览服务器，同时被构建脚本复用作 URL 重写器。
- `site/map-credentials.json`：构建时注入页面的高德 Web Key 与安全码（前端可见，请勿放服务端密钥）。
- `site/data/content/`：唯一入库的规范内容源；线上读取 D1 中的同结构板块，构建时投影为 `api-data.generated.js`。
- `assets/emoji/`：OwO 表情清单与图片，构建直接使用。
- `deploy/worker/`：Cloudflare Worker 入口与路由逻辑；`wrangler.jsonc` 在仓库根目录。
- `deploy/admin-ui/`：后台管理界面静态资源，构建时复制到 `/admin/`。
- `scripts/`：构建与校验脚本（仅保留发布所需脚本，测试已归档到 `Old/test/`）。
- `docs/`：后台使用说明与常用代码片段；历史修复记录、缺陷清单已归档到 `Old/docs/`。
- `Old/`：仅供本机存档的历史文件，已加入忽略规则，不会上传 GitHub；`Old/legacy-cleanup-2026-12-20/` 是首轮目录精简移出的失效占位、废弃功能和无引用素材，`Old/site-data/` 是 2026-12-20 第二轮数据目录审计移出的 16 份旧响应快照，清单见各自目录的 `README.md`。

## 构建与本地预览

```bash
pnpm install
npm run build     # 生成 deploy/worker/assets 与 worker/src/*.generated.js
npm run preview   # 本地启动 wrangler dev（需先 build）
```

构建只需要 Python 3，不读取任何外部压缩包。地图默认关闭；需要展示地图时，在构建环境中提供 `AMAP_WEB_KEY` 与 `AMAP_SECURITY_CODE`，构建会把两者写入模板，否则保持脱敏后的空值。构建产物（`deploy/worker/assets/`、`deploy/worker/src/*.generated.js`、`.build/`）不纳入 Git。

## 内容发布

`/admin/bing/` 和 `/admin/yoren/` 使用独立密码。保存时，Worker 写入 D1 数据库 `likegirl-content` 的 13 个板块（`site`、`location`、`status`、`moments`、`albums`、`photos`、`messages`、`events`、`milestones`、`commentSettings`、`timeline`、`articles`、`loveDays`），并通过 GitHub Git Data API 把本次所有变化的板块合并为**同一个提交**写入 `site/data/content/<section>.json`（一次保存只产生一个 commit）；公开页面直接读取 D1，后台保存即时生效，提交 main 后触发自动部署更新静态资源。遇到并发修改时，后台保留草稿，避免覆盖其他人的更新。受 Worker CPU 时间限制，后台编辑数据大小设有 512 KiB 上限；上传图片/视频请先放到受控静态资源仓库并在内容中引用 URL。

在 Worker 设置以下 **运行时 Secrets**：`ADMIN_BING_PASS`、`ADMIN_YOREN_PASS`、`ADMIN_SESSION_SECRET`（至少 32 字节随机值）、`GITHUB_TOKEN`、`TURNSTILE_SECRET_KEY`。使用限定到本仓库、仅授予 Contents 读写权限的 fine-grained token。不要复用曾公开的旧密码或将 token 放入前端、Git 或构建日志。目标仓库和分支由 Wrangler 的 `GITHUB_REPO` 与 `GITHUB_BRANCH` 指定，需与 Workers Builds 所监听的仓库和生产分支一致。

后台登录使用 Cloudflare Turnstile 人机验证：公开的 `TURNSTILE_SITE_KEY` 写在 `wrangler.jsonc` 的 `vars`，密钥 `TURNSTILE_SECRET_KEY` 只放在 Worker Secrets。登录页从 `/api/admin/captcha` 获取站点密钥，由 Worker 调用 Siteverify 校验一次性令牌（并核对 `admin_login` action），校验通过前登录按钮保持禁用。

留言与回复通知通过 Resend 发送，需在 Worker 设置 `RESEND_API_KEY`；收件邮箱在后台右上角设置中维护。开启留言审核后，新留言或回复进入待审核状态会立即向管理员发送蜂蜜色审核提醒（按钮直达后台），审核通过后再发出玉色公开通知；直接公开的留言与回复使用珊瑚色通知。公开通知的按钮直达具体留言 `messages.php#comment_<id>` 或具体回复 `messages.php#reply_<parentId>_<replyId>`，邮件发送失败不会阻塞留言提交或审核。各类通知与连通性测试邮件共用暖色响应式卡片版式，并保留纯文本兜底。
留言审核开关保存在 Durable Object 的 `settings` 表中：保存使用原子替换并在写入后回读校验；失败时后台会显示服务返回的具体原因，而不是误报为 GitHub 故障。后台 `loadModeration()` 返回加载 Promise，确保保存或审核后的提示不会被重新加载页面覆盖。

## 图片与视频存储

后台右上角 **设置 → 图片上传与图床** 可选择上传存储方式，图片和视频共用同一设置：

- **主站内置图床**（默认）：沿用主站私有的 Hugging Face 上传通道，需要 Worker Secret `HF_TOKEN` 和 KV `IMGBED_KV`，不需要修改代码。
- **独立 ImgBed 图床**：填写 ImgBed Worker 的访问域名（只填 `https://域名`，不带 `/file` 或参数）、上传 API 地址（留空默认为 `域名/upload`）和具有上传权限的 API Token。主站 Worker 会代理上传，文件进入所选 ImgBed 自己的存储渠道，图片与视频都由它返回的 `/file/...` 链接提供；不要求两个 Worker 共用同一个 KV。

配置保存在 D1 `settings` 表的 `mediaStorage` 键，不写入 GitHub 内容或前台脚本。Token 使用由 `ADMIN_SESSION_SECRET` 派生的 AES-GCM 密钥加密后保存，管理接口只返回是否已保存，不会回显原文。更换 API 地址或轮换 `ADMIN_SESSION_SECRET` 后需要重新填写 Token。切换存储方式只影响之后上传的文件，已发布内容中的旧链接保持不变；内置上传要求文件先进入私有 Hugging Face 数据集，独立 ImgBed 则将其上传到自身存储并接受其访问策略。单次上传上限仍为 100 MiB。

## Workers Builds

连接 GitHub 仓库，根目录使用本仓库根目录，构建命令用 `npm run build`，部署命令用 `npx wrangler deploy`。构建环境需提供 Python 3。部署包从仓库的 `assets/emoji/` 读取 OwO 清单和图像，不依赖表情缓存或运行时从素材站下载。13 个规范内容板块 `site/data/content/*.json` 纳入 Git，构建时由 `static_content.apply_snapshot()` 投影成静态 API 回退数据并随部署更新；线上编辑的即时生效来源是 D1。

测试脚本已归档到 `Old/test/`（见 `Old/test/README.md`）：`node --test Old/test/*.test.js Old/test/worker/*.test.js` 覆盖 Worker 路由、后台会话、GitHub 写入、留言通知与前端模块；`py -3 Old/test/*.test.py` 逐个校验后台契约、内容 schema、构建脚本和静态内容。测试均不写真实仓库或线上数据。

## 位置、地图和留言

修改两人的地点与 `[经度, 纬度]` 后，下一次部署的主页距离和地图位置使用同一套坐标。天气从 Open-Meteo 读取。地点会公开，建议填写学校或城市，不填写私人住址。若使用高德 Web JS API，确保 Key 对实际访问域名授权，并按高德要求配置安全模式；前端模式的安全码可被浏览器看到。

静态站点的留言由后台维护；公开留言表单提交后进入审核或通知流程，不会直接写 GitHub，避免匿名请求触发任意次数的发布。

## 测试清单

| 命令 | 覆盖 |
| --- | --- |
| `py -3 Old/test/admin-ui-contract.test.py` | 后台板块与字段契约 |
| `py -3 Old/test/build_site.test.py` | 构建脚本与产物 |
| `py -3 Old/test/content_schema.test.py` | 内容数据结构 |
| `py -3 Old/test/media_upload_contract.test.py` | 批量上传与图片字段 |
| `py -3 Old/test/rich_editor_contract.test.py` | 富文本编辑器 |
| `py -3 Old/test/static_content.test.py` | 静态内容快照 |
| `node --test Old/test/worker/*.test.js` | Worker 全量单元测试（14 份） |
| `node --test Old/test/*.test.js` | 前端模块与浏览器冒烟（5 份） |

`Old/test/` 覆盖 25 份脚本、187 个用例（Python 62 + Node 125），相对路径已按新位置修正，可直接从仓库根目录运行；涉及规范内容的测试夹具统一从 `site/data/content/` 组装。当前工作区实测 186/187 通过（全部 Node 测试通过，Python 61/62）；唯一剩余失败是既有问题，与结构清理无关：

- `static_content.test.py :: test_baked_pages_use_the_canonical_romance_start_time`：`site/public/head.php` 烘焙值为 `2026-11-08T13:20:00+08:00`，规范 `site.json` 的相恋开始时间为 `2026-11-08T09:00:00+08:00`；构建会重新盖章部署副本，但源模板尚未同步。
发布前请确认上述测试全部通过，并确认 `npm run build` 成功。
