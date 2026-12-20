# 项目交接文档（HANDOFF.md）

> 面向后续接手开发 / 维护 / 部署的 AI Agent 或工程师。  
> 项目路径：`D:\Vibecoding\music top10 - ds`  
> 最后更新：2026-12-20（Round 29：拆分工作室/放映厅子组件并扩展 verify-api.mjs 回归断言）

---

## 1. 项目简介

**2026 年度音乐 Top 10** —— 一个高质感、强交互的 DIY 年度音乐总结 Web 应用。用户可以通过歌单链接导入（网易云 / QQ 音乐 / Apple Music）、实时单曲搜索或手动录入挑出 10 首歌，拖拽排序后生成专属短链放映厅，支持：
- 全屏 WebGL 丝绸流体 / Apple Music 四叶模糊肌理双背景切换（单 WebGL 上下文零重启 + 圆形 View Transition）
- 30s 音频真实试听、内存 Blob 预加载缓存与自然淡入淡出
- 手机端全屏左右滑屏直切（零回弹并行直切）与桌面端 3D 倾斜封面
- 「总览」页高拟真水平 10-CD 书脊排（`taylor.fyi/top` 风格）↔ `2×5` 亚克力 CD 陈列柜两段式展开 + 局部截图导出
- 实体打票机出纸动效 + 手撕效果的平整带封面音乐小票 PNG（含可扫码二维码，无条形码、无模拟折痕）

---

## 2. 技术栈与运行要求

- **运行时**：**Node.js ≥ 22**（后端 `server/db.ts` 使用内置 `node:sqlite`，不可用时会自动降级到 JSON 文件存储）
- **前端**：React 19 + TypeScript 5.7 + Vite 6 + Tailwind CSS v4 + Framer Motion 12 + `@dnd-kit` + `lucide-react` + `lz-string` + `qrcode`
- **后端**：Hono 4 + `@hono/node-server` + `tsx`（同一套 `server/app.ts` 同时服务 Vite 开发中间件、`server/prod.ts` 生产服务器和 `api/index.ts` Vercel 入口）
- **常用脚本**（`package.json`）：
  - `npm run dev`：启动 Vite 开发服务器（端口 `5173`，内置 Hono `/api/*` 中间件）
  - `npm run build`：`tsc --noEmit && vite build`（产物输出到 `dist/`）
  - `npm start`：`tsx server/prod.ts`（读取 `PORT` 环境变量，默认 `3000`）
  - `npm run verify:api`：运行 `scripts/verify-api.mjs`

---

## 3. 目录结构与关键文件索引

```text
D:\Vibecoding\music top10\
├── Dockerfile                          # Node 22-slim 生产镜像（挂载 /app/data）
├── .gitignore / .dockerignore
├── DEPLOY.md                           # 面向中国大陆用户的零备案公网部署步骤
├── HANDOFF.md                          # 本文档
├── vercel.json / api/index.ts          # Serverless 部署备用入口
├── index.html                          # Google Fonts + favicon + OG/Twitter meta
├── public/favicon.svg                  # 极简黑胶 SVG 图标
├── vite.config.ts                      # Tailwind v4 + Hono API 中间件 + manualChunks 拆包
├── server/
│   ├── app.ts                          # 核心 API（health/search/playlist/audio/reports + 限流 + 清洗）
│   ├── prod.ts                         # 生产静态服务 + Gzip + 安全响应头 + 路径穿越防护 + 旧标签页懒加载块自恢复
│   ├── db.ts                           # node:sqlite 持久化（data/reports.db，支持 JSON 降级）
│   ├── proxy.ts                        # /api/proxy/image 与 /api/proxy/audio 白名单防 SSRF 代理
│   ├── previewResolver.ts              # 试听匹配编排：4 并发、单首 4.5s、总预算 6s
│   └── providers/
│       ├── urlUtils.ts                 # 短链解析 + isSafePlaylistUrl 白名单主机校验
│       ├── netease.ts / qqmusic.ts / applemusic.ts / itunes.ts
└── src/
    ├── App.tsx                         # 路由解析（/、/create、/demo、/s/:id）、懒加载 CreatorStudio、动态 title
    ├── index.css                       # 字体变量、滚动条、桌面端限定 KineticText CSS、Shimmer 动画
    ├── types/music.ts                  # Top10Report / TrackItem / PaletteColors 等核心类型
    ├── data/demoReport.ts              # 内置示例歌单（demo-2026）与 6h localStorage 缓存水合
    ├── components/
    │   ├── cinema/
    │   │   ├── FluidSoundCanvas.tsx    # WebGL 丝绸流体 & 模糊肌理核心渲染器
    │   │   ├── StoryScreeningHall.tsx  # 放映厅主容器（序章/单曲 1..10/总览 11、滑屏切歌、控栏）
    │   │   ├── TrackStageSlideContent.tsx # 单曲幕内容组件（独立 localDragX 防止松手回弹）
    │   │   ├── DraggableAlbumCover.tsx # 单曲页纯方形封面（GPU 位移高光 + 3D 倾斜）
    │   │   ├── FinaleCdCollection.tsx  # 总览 10-CD 书脊排 ↔ 2×5 陈列柜 + 局部截图按钮
    │   │   ├── MicroSpectrumVisualizer.tsx # 24 根极细微频谱（单渐变缓存 + 单次 fill 批绘制）
    │   │   └── PosterExportModal.tsx   # 打票机出纸 + 手撕动效 + 音乐小票弹窗（懒加载）
    │   ├── studio/
    │   │   ├── CreatorStudio.tsx       # 选歌工作台（导入/搜索/手动添加 + 自动/行内试听匹配 + 拖拽排序 + 预加载）
    │   │   ├── SortableRankRow.tsx     # Top 10 拖拽排序行组件（零延迟触摸抓手）
    │   │   └── TrackPreviewButton.tsx  # 试听播放/匹配中/无试听三态圆形按钮
    │   └── ui/
    │       ├── AppErrorBoundary.tsx    # 全局错误边界：chunk 失败自动重载一次，失败时显示恢复面板
    │       ├── KineticText.tsx         # 首页标题（无状态；波浪动效仅在桌面端 hover 生效）
    │       ├── InteractiveHoverButton.tsx
    │       ├── AnimatedBgToggler.tsx   # 纯图标圆形 View Transition 背景切换
    │       ├── AnimatedCircularProgressBar.tsx
    │       └── ShimmerButton.tsx
    └── utils/
        ├── audioEngine.ts              # 纯透传 Web Audio 引擎 + 12 条 Blob 预取缓存 + 自然淡入淡出
        ├── receiptPosterRenderer.ts    # 平整无折痕、带 10 张封面缩略图、短链二维码、无条形码的小票 PNG 生成
        ├── cdShelfCaptureRenderer.ts   # 总览专辑陈列局部截图 PNG 渲染
        ├── cdSpineTheme.ts             # CD 书脊背景/分区墨色统一计算（现场与截图共用，WCAG 对比度）
        ├── colorPalette.ts             # 封面主色提取（paletteVersion = 3）
        ├── shareCodec.ts               # LZString #d=... 无状态分享快照兜底（保留 plv）
        ├── clipboard.ts                # Clipboard API + textarea execCommand 回退
        └── mediaUrl.ts                 # 代理 URL 封装
```

---

## 4. 关键 API 端点

| 方法与路径 | 作用 | 限流 / 安全策略 |
| --- | --- | --- |
| `GET /api/health` | 健康检查 | 返回 `{ ok: true, timestamp }` |
| `POST /api/playlist/import` | 导入网易云/QQ/Apple 公开歌单 | `30 / 5min`；先做 `isSafePlaylistUrl` 白名单校验，再逐跳解析重定向；网易云最多载入 300 首 |
| `GET /api/search?q=...` | 聚合 iTunes TW/US + 网易云搜索 | `90 / 1min`；关键词截断 120 字符 |
| `POST /api/audio/resolve` | 并发匹配缺失的 30s 试听与封面（每项返回 `status`） | `60 / 5min`；最多 12 首；4 并发，单首 4.5s、总预算 6s，最多 5 次上游调用 |
| `POST /api/reports` | 保存 10 首歌报告并返回短链 ID | `20 / 10min`；请求体 `≤ 2MB`；清洗URL/色值/`year`，保留 `paletteVersion` |
| `GET /api/reports/:id` | 读取报告详情 | `Cache-Control: public, max-age=300` |
| `GET /api/reports/:id?hydrate=1` | 只读路径的按需补齐：为旧报告缺失试听匹配并写回 DB | `Cache-Control: no-store`；独立 `30 / 5min` 限流；4 并发、总预算 5.5s；无缺失时不消耗限流额度 |
| `GET /api/proxy/image?url=...` | 代理封面防跨域 | 仅白名单域名，逐跳校验重定向，限制 `8MB`，禁 `svg`，带 `nosniff` + CSP |
| `GET /api/proxy/audio?url=...` | 代理音频（支持 Range） | 仅白名单域名，逐跳校验重定向，校验音频 Content-Type，不经过 Gzip |

---

## 5. 已固化的设计约束（接手修改时切勿破坏）

1. **无歌词功能**：已按用户要求彻底移除歌词面板与 `/api/lyrics`，不要重新引入。
2. **单曲页无 CD 盒 / 无旋转光盘**：单曲放映页仅展示纯粹方形封面 + 微频谱；CD 盒材质仅用于「总览」页。
3. **默认背景模式恒为 `fluid`**：每次加载默认丝绸流体（非 `apple-blur`），底部按钮为纯图标（`36×36px`）无可见「背景」文字。
4. **总览页性能禁忌**：**不要**给 10 根 CD 书脊或 10 张展开卡片加 `backdrop-filter: blur(...)` 或 `contain: layout style paint`（会触发 WebGL 回读卡顿或 Chromium 合成层空白帧 Bug）。
5. **WebGL 单例与零拷贝**：`FluidSoundCanvas` 必须保持单一初始化（`useEffect(..., [])`）；当前使用 `preserveDrawingBuffer: false`，通过挂载在 canvas 上的 `__renderSyncFrame()` 给 `AnimatedBgToggler` 和 `cdShelfCaptureRenderer` 提供同步截图帧，不要随意删除该钩子。
6. **音频纯透传**：`audioEngine.ts` 的节点拓扑必须保持 `MediaElementSource → Analyser → Gain → Destination`，不要添加 EQ/滤镜/变调；手动切歌淡出 `0.18s` / 淡入 `0.22s`，曲终自动淡出 `2.5s`。
7. **音乐小票样式**：平整暖米色纸面、带 10 张迷你专辑封面、**无条形码、无模拟折痕**；仅弹窗底部「保存小票」保留 `ShimmerButton` 流光，总览页「音乐小票」按钮为低调暗色毛玻璃胶囊；仅保存小票时触发手撕动效。小票二维码必须编码短链 `/s/:id`（不带 `#d=` 快照），并用 `QRCode.create` 的模块矩阵直接 `fillRect` 绘制；不要改回 `qrcode.toCanvas` + 离屏 canvas + `multiply`，也不要将完整分享快照塞进二维码。
8. **移动端 vs 桌面端差异**：
   - 首页 `年度音乐 Top 10` 在手机端为纯静态衬线文字（波浪悬停仅在 `@media (min-width: 640px) and (hover: hover) and (pointer: fine)` 生效）。
   - 总览页手机端操作按钮为单行居中（`音乐小票 / 分享链接 / ↻ / +`）；桌面端 `重看 / 我也要做` 默认图标圆按钮、悬停展开文字。
   - 制作台手机端拖拽使用 `MouseSensor` + 零延迟 `TouchSensor`、`32×40px` 抓手、去掉手机端 `backdrop-blur-xl` 与嵌套滚动裁剪。
   - 单曲页滑屏切歌使用每幕独立的 `localDragX` + `AnimatePresence mode="popLayout"` 并行直切（防止松手回弹）。
9. **试听匹配新约束**：
   - 拉丁文歌名必须同时满足标题相似度与歌手匹配（`MIN_ARTIST_SCORE = 0.8`），禁止为了覆盖率把同名翻唱配进来；CJK/韩文保留 Apple TW/JP/KR 相关性回退以兼容简繁与本地化艺人名。
   - 单首匹配总预算 4.5s、单次上游调用 1.8s、最多 5 次上游调用；禁止缓存超时/错误状态；确实无结果才写 30 分钟内存负缓存。
   - `?hydrate=1` 必须 `no-store` 且走独立限流；App 仅在报告确实缺 `previewUrl` 时才请求补齐，普通 GET 保持 `max-age=300`。
   - 选歌台已查无试听的曲目在本次会话内保持禁用淡化态，不再自动重试。
10. **创建页黑屏容错**：
    - `CreatorStudio` 是懒加载 chunk；部署替换旧资产后，旧标签页的 `import()` 会失败。必须保留 `AppErrorBoundary`，chunk 失败时先按 30 秒冷却自动整页刷新一次，仍失败则显示恢复面板（只保留「页面资源已更新 / 页面暂时无法显示」标题和「重新加载 / 返回首页」两个按钮），绝不能留黑屏。
    - `server/prod.ts` 对缺失的 `/assets/*.js` 不能回退到 `index.html`；应返回一次性的自刷新模块（同样带 30 秒冷却），让没有新错误边界的旧标签页也能自愈。其他缺失的 `/assets/*` 返回 404。
11. **CD 书脊墨色与文字尺寸**：不得再用单个 `palette[1]` 的亮度决定整条书脊所有文字的颜色。总览背景是竖向渐变，文字按歌手/歌名/底部编号分区后，需用 `getCdSpineTheme` 按竖向区域采样 WCAG 对比度；现场渲染与 `cdShelfCaptureRenderer` 截图导出必须共用该 theme。年份从 `year` prop 读取，禁止硬编码。
    - 书脊竖向文字的 `maxHeight` 必须由 `rackH/capH/variant/isCompressed` 计算成**像素值**（见 `TaylorCdSpine`）；不要改回 `max-h-[42%]` / `max-h-[62%]` 百分比，部分旧 WebView 会把百分比 flex 项塌缩成一个字，造成「CD 书脊只剩首字」。
    - `src/index.css` 的 `text-size-adjust: 100%` 是刻意设置，用于防止移动端 WebView 自动放大导致书脊细字掉字。

---

## 6. 常见踩坑与排查备忘

- **Tailwind CSS v4 + Vite dev server 偶发缓存旧 CSS**：修改 `src/index.css` 后如 dev server 行为异常，重启 `npm run dev` 或用 `curl http://localhost:5173/src/index.css` 核对；生产构建 `npm run build` 始终读取最新源文件。
- **Windows 本地测试端口 `3000` 占用**：本地若提示 `EADDRINUSE`，用 `$env:PORT='3099'; npm start`。
- **网络环境下的 Cloudflare Tunnel**：若网络阻断 UDP/QUIC，执行 `cloudflared tunnel` 需显式加 `--protocol http2`。
- **Browser 自动化沙盒**：如果使用禁用了 `page.evaluate()` 的 WebView 工具验证，依赖 DOM 属性（如 `data-gl-fps`、`data-gl-p95-ms`、`data-gl-trail-active`、`data-gl-inits`、`data-rack-open`、`data-drag-handle`）和 `boundingBox()` 即可完成全部遥测与布局断言。
- **当前已知的正常无害日志**：快速切歌时浏览器 Network 面板可能出现 `net::ERR_ABORTED`（对 `/api/proxy/audio` 的上一首未完流的主动中断），属正常现象。
- **GitHub 推送网络要求**：本机无法直连 GitHub（无代理时 HTTPS 超时）；正常推送需要本会话/终端里的本地代理（Verge Mihomo，`http://127.0.0.1:7897`）。如果新开的终端或另一个 agent 的 shell 没有继承 `HTTP_PROXY`/`HTTPS_PROXY`，`git push` 会失败。先执行 `$env:HTTP_PROXY='http://127.0.0.1:7897'; $env:HTTPS_PROXY='http://127.0.0.1:7897'` 再推送；或为该仓库单独配置 `git config http.https://github.com.proxy http://127.0.0.1:7897`（代理端口变化时需同步修改）。

---

## 7. 当前构建与验证基线（Round 28）

- **构建**：`npm run build` → `0` 错误、`0` 体积警告
  - 6 套拉丁字体（`Cormorant Garamond`、`Inter`、`JetBrains Mono`、`Space Grotesk`、`Courier Prime`、`Caveat`）已通过 `@fontsource` 本地自托管打包（`.woff2` / `.woff`）；Google Fonts 仅保留 `Noto Sans SC` / `Noto Serif SC`。
  - 主入口 `dist/assets/index-*.js` 按需拆分 `CreatorStudio` 与 `PosterExportModal` 懒加载以及 `vendor-react` / `vendor-motion` / `vendor-dnd`。
- **性能基线**：240Hz 显示器实测桌面首页与单曲页扫频 **`240.0–240.1 FPS / p95 4.3ms`**（`fluid ↔ apple-blur` 双向切换零黑帧零重建）。
- **安全校验**：SSRF 阻断 `400`、非法代理 IP 阻断 `403`、Gzip + `nosniff` + `Referrer-Policy` + `X-Frame-Options` 全通过、`paletteVersion: 3` 正常持久化。
- **部署状态**：已推送 GitHub 并部署至 **Railway（新加坡节点，`asia-southeast1-eqsg3a`，`PORT=8080`，Volume `/app/data`）**，线上地址 `https://music-top10-cinema-production.up.railway.app/`。

---

## 8. 后续可继续迭代的方向（可选）

- 为中国大陆用户增加 **中文字体（Noto Sans/Serif SC）国内镜像或按需子集自托管**，进一步消除弱网下的首次加载延迟。
- 为自定义分享短链补充 **管理/删除机制** 或 **访问量统计**（当前仅按 ID 读写，未做鉴权管理后台）。
- 若未来迁移到 Vercel 等无持久磁盘平台，可把 `server/db.ts` 替换为 Upstash Redis / Vercel Postgres / Cloudflare D1（目前无 DB 时仍可依赖 URL `#d=...` 快照兜底）。

---

## 9. Round 24：试听匹配与导入增强（2026-12-20）

- **网易云导入**：详情按 100 首分块补全；`/api/v3/song/detail` 漏掉的曲目再用 `/api/song/detail/` 兜底；单次上限从 150 放宽到 **300**，超出时选歌台显示「歌单共 N 首，当前载入 M 首」。
- **匹配**：按文字决定主区域（TW / JP / KR / US）；未命中先复用初搜里的专辑集合，再走专辑搜索 + lookup，最后尝试 2 个回退区域；拉丁文歌手阈值 `0.8`，拒绝同名异歌手；Live/Remix/Instrumental/伴奏、Feat.、Bonus 版本与专辑标记参与排序；CJK/韩文保留 Apple 相关性回退，不新增简繁字表。
- **缓存与超时**：进程内正缓存 24h、负缓存 30min（只缓存 `not_found`，不缓存超时/错误）；单首预算 4.5s、单次上游调用 1.8s、最多 5 次上游调用；`/api/audio/resolve` 4 并发、总预算 6s。
- **接口**：`/api/audio/resolve` 限流 `30 → 60 / 5min`，结果增加 `status`；`GET /api/reports/:id?hydrate=1` 为旧短链补齐缺失试听并写回，`no-store` + 独立 `30 / 5min` 限流。
- **选歌台**：导入后自动匹配前 8 首缺失试听；其余行提供「匹配试听」音符图标，匹配中显示转圈，无结果后淡化禁用；加入 Top 10 时对仍未匹配的曲目补一次。
- **验证样本**（2026-12-20）：歌单 `8373015846` 导入 116/116；669 首歌单截断至 300；《No Broke Boys》不再错配；《oh yeah?》《Always》均匹配到原曲；旧报告补齐 10/10；hydrate 与 resolve 限流均实测命中 429；Headless Chrome 验证了自动匹配 loading、手动匹配、加入时匹配、无试听禁用态与手机端无横向溢出。

---

## 10. Round 25：创建页黑屏与 CD 书脊对比度（2026-12-20）

- **黑屏根因**：首页/终场点击「制作我的 Top 10」时才会加载 `CreatorStudio` 懒加载 chunk；部署替换旧 chunk 后，旧标签页的 `import()` 失败。此前没有 ErrorBoundary，React.lazy 拒绝会卸载整棵组件树，只剩黑底。已用 CDP 让该 chunk 请求失败稳定复现。
- **黑屏修复**：
  - `src/components/ui/AppErrorBoundary.tsx` 包住整棵 `App`。chunk 加载失败时先自动整页刷新一次（`sessionStorage` 30 秒冷却防循环）；冷却内再失败、离线或其他渲染异常则显示只含标题和「重新加载 / 返回首页」两个按钮的恢复面板。
  - 正常 chunk 更新场景：生产服务对缺失的 `/assets/*.js` 返回一段一次性自刷新 JS 模块，旧标签页即使还没有新 ErrorBoundary 也能自动刷新；缺失的其他 `/assets/*` 返回 404（而不是回退 index.html）。
- **CD 书脊根因**：书脊纸面是从 `palette[1]` 到 `palette[0]` 的竖向渐变，但旧逻辑只用 `palette[1]` 一个颜色定全条墨色。亮色顶部选中深色字后，沿竖向流下的歌手中段、歌名和底部年份逐渐被深色渐变吞掉，视觉上就像只剩首字、编号/年份消失。截图里的「09 编号消失 / 08 年份过淡」属于同一问题。
- **CD 书脊修复**：
  - 新增 `src/utils/cdSpineTheme.ts`，为 artist / title / stamp 三个竖向区域分别在渐变色带取样，用 WCAG 相对亮度选黑/白墨色与次级透明度；现场渲染与 `cdShelfCaptureRenderer` 截图导出共用。
  - CD 底部年份改为读取 `FinaleCdCollection` 的 `year` prop（不再硬编码 2026）；2025 年测试报告的 10 根书脊均显示 2025。
  - 竖向歌手/歌名的 `maxHeight` 由书脊高度、端盖高度、封面条高度和底部编号区高度计算成显式像素值，替代 `42%` / `62%` 百分比上限，避免旧 WebView 的 flex + 百分比高度把文字压成单字。
  - `index.css` 增加 `text-size-adjust: 100%`，避免移动端 WebView 自动字体放大继续压坏书脊微排版。
- **验证**（2026-12-20，本地生产构建）：
  - `npm run build` 通过；`npm run verify:api` 全部通过；网易云示例歌单重新导入仍为 116/116。
  - CDP 用 Fetch 让首次 `CreatorStudio` 请求失败：自动整页刷新后第二次成功进入选歌台（2 次被拦截）。
  - 持续让所有 `CreatorStudio` 请求失败：冷却后显示错误恢复面板而非黑屏；关闭故障注入后点「重新加载」恢复选歌台。
  - 请求不存在的 `/assets/CreatorStudio-legacy-tab.js`：服务返回 `application/javascript; no-store` 的自刷新模块；页面发生一次 reload 并设置 30 秒冷却。
  - 合成的亮黄绿→近黑渐变测试报告：旧构建出现 09 编号不可见、08 年份过淡；修复后编号/年份恢复，歌手与歌名全程可见。现场 390/480/1280 宽度无横向溢出，选中 09 后其余压缩书脊与展开 CD 盒的编号/标题正常，截图导出 PNG 编号/年份完整。
  - WebKit（480×844，iPhone 视口）进入总览无 JS 异常；页面 `scrollWidth === innerWidth`。
  - 终场「我也要做」按钮正常切换到 `/create` 选歌台；现有 116 首歌单导入与试听匹配链路未受影响。

---

## 11. Round 26：精简错误恢复页（2026-12-20）

- 按用户要求去掉错误恢复页上的「TOP 10 · 2026」眉标、版本说明、自动重载转圈提示和「查看错误信息」折叠区。
- 现在恢复页只保留一行标题和「重新加载 / 返回首页」两个按钮：chunk 加载失败标题为「页面资源已更新」，其他渲染异常为「页面暂时无法显示」。
- 自动整页刷新、30 秒冷却和按钮恢复逻辑保持不变；错误仍写入控制台日志便于排查。
- 验证：`npm run build` 通过；本地与 Railway 线上用 chunk 请求失败注入复测，恢复页只显示标题与两个按钮，点击「重新加载」可恢复选歌台。

---

## 12. Round 27：音乐小票二维码修复（2026-12-20）

- **问题**：用户反馈保存出的音乐小票右下角二维码区域只有空框，没有可扫描模块。
- **旧实现风险**：
  - 通过 `qrcode.toCanvas` 在离屏 canvas 上逐像素 `putImageData`，再用 `globalCompositeOperation='multiply'` 缩到 156px 绘制；部分移动 WebView 会得到空白二维码。
  - 二维码优先编码完整分享链接（含 `#d=` 报告快照）。快照较长时会生成版本 39–40 的高密度码，在 156px 小票尺寸下很难扫，甚至视觉上糊成一片。
- **修复**：
  - 二维码只编码短链 `shareUrl.split('#')[0]`（即 `/s/:id`）；「复制链接」按钮仍保留完整 `#d=` 回退快照。
  - 用 `QRCode.create` 取得模块矩阵，直接在纸张 canvas 上按整数模块尺寸 `fillRect` 绘制（带 1 模块静区）；移除离屏 QR canvas 与 `multiply` 合成。
  - 纠错级别先尝试 M，失败再降级 L；最终无法生成时显式抛错，不再静默留空框。
- **验证**（2026-12-20，本地生产构建）：
  - `npm run build` 通过。
  - 对（原逻辑会让二维码编码 2KBZQcfs 报告完整快照的）测试报告保存小票，二维码现指向短链 `http://127.0.0.1:3223/s/2KBZQcfs`；用 `jsQR` 从最终 1080×1880 PNG 中成功解码，模块清晰可扫。
  - 预览与「保存小票」PNG 都包含二维码；Chrome 与 WebKit（iPhone 视口，关闭 WebGL 隔离运行）均验证到可解码二维码。
  - 对包含 `#d=` 的分享链接，二维码仍走短链，复制链接保留 hash fallback。

---

## 13. Round 28：首屏非阻塞补齐、字体超时兜底与服务端并发优化（2026-12-20）

- **非阻塞短链试听补齐**（`src/App.tsx`）：拿到基础报告后立即渲染序章页（不再阻塞等待 `?hydrate=1` 最多 `5.5s`）；缺失试听的报告与 `#d=` 快照均在后台异步补齐并静默合并到 `activeReport`。
- **大陆弱网出图防卡死**（`src/utils/receiptPosterRenderer.ts` · `src/utils/cdShelfCaptureRenderer.ts`）：为 `document.fonts.load` / `document.fonts.ready` 增加 `1500ms` 超时上限，避免 Google Fonts（`Noto Serif SC`）连不上时小票或局部截图无限转圈。
- **静态资源内存缓存与 `.woff` MIME**（`server/prod.ts`）：补充 `.woff: font/woff` MIME；对 `dist/` 静态文件与 `index.html` 增加进程内存缓存（上限 256 条），消除每次请求的同步磁盘 I/O，保留 `insideDist` 校验与缺失 `.js` 的一次性自刷新模块。
- **`?hydrate=1` 同 ID 并发去重**（`server/app.ts`）：增加 `inflightHydrations` Map，同一条分享链接被多人同时打开时共享同一份在途补齐 Promise，避免重复消耗限流、重复打 Apple 接口及重复写库。
- **文档同步**：更新第 7 / 8 节基线至最新已部署状态，补齐本节记录。

---

## 14. Round 29：子组件拆分与自动化回归脚本升级（2026-12-20）

- **零行为变更组件拆分**：
  - 从 `CreatorStudio.tsx` 拆出 `TrackPreviewButton.tsx` 与 `SortableRankRow.tsx`。
  - 从 `StoryScreeningHall.tsx` 拆出 `TrackStageSlideContent.tsx`。
- **回归测试升级**（`scripts/verify-api.mjs`）：新增 `paletteVersion` 持久化与恶意 URL 清洗、普通 GET `max-age=300` vs `?hydrate=1` `no-store`、`/api/audio/resolve` `status` 字段与样本回归（《Pink + White》《No Broke Boys》《oh yeah?》）、`favicon.svg`、缺失 `.js` 自刷新恢复模块及缺失非 JS 资产 `404` 断言。
- **发布状态**：Round 28（`1d438a7`）与 Round 29（`e8f649a`）已推送到 `main`，并由 Railway 自动部署（线上主入口 `index-lFhTcOJ9.js`，健康检查 200）。
