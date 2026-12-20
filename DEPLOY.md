# 公网部署指南（面向中国大陆用户 · 零备案方案）

本指南适用于将 **2026 年度音乐 Top 10** 部署到 **中国香港 / 新加坡节点 PaaS（推荐 Zeabur，备选 Railway）**，并绑定新购买的自定义域名与自动 HTTPS。

> 为什么推荐「香港 / 新加坡 PaaS」而非国内服务器？
> 1. **零 ICP 备案**：绑定海外注册域名后立即可用，无需等待 1–3 周备案审核。
> 2. **外部依赖直连稳定**：本项目会加载 Google Fonts（衬线与中文字体）并代理 Apple / iTunes 30 秒试听音频与网易云 / QQ 音乐封面；香港/新加坡节点对两端网络都友好。
> 3. **持久化 SQLite 简单**：项目内置 `node:sqlite`（需要 **Node.js ≥ 22**），只需挂载一个 Persistent Volume 到 `/app/data` 即可永久保存所有短链报告。

---

## 第 1 步：初始化 Git 并推送到 GitHub

项目根目录已经为你准备好了 `.gitignore`、`.dockerignore` 和 `Dockerfile`（不会上传 `node_modules/`、`dist/` 或本地 `data/reports.db`）。

1. 前往 [GitHub](https://github.com/new) 创建一个**空仓库**（例如 `music-top10-cinema`，选 Private 或 Public 都可以，**不要**勾选 README / .gitignore）。
2. 在 Windows PowerShell 中执行：

```powershell
Set-Location "D:\Vibecoding\music top10"

# 如果还没配置过 Git 用户名和邮箱，先执行这两行（改成你自己的）
git config --global user.name "你的名字"
git config --global user.email "你的邮箱"

git init
git branch -M main
git add .
git status   # 确认没有 node_modules/、dist/、data/reports.db
git commit -m "chore: initial release for public deployment"

# 替换成你的 GitHub 仓库地址
git remote add origin https://github.com/<你的用户名>/music-top10-cinema.git
git push -u origin main
```

---

## 第 2 步：部署到 Zeabur（主推荐 · 支持香港节点）

1. 打开 [Zeabur](https://zeabur.com/)，使用 **GitHub 登录**。
2. 点击 **Create Project（创建项目）** → 区域优先选 **Hong Kong（香港）**（中国大陆访问延迟最低），其次选 **Tokyo / Singapore**。
3. 点击 **Add Service → Git**，授权并选择刚刚推送的 `music-top10-cinema` 仓库。
4. Zeabur 会自动识别根目录的 **`Dockerfile`**（Node 22 环境 + 自动运行 `npm ci && npm run build && npm start`）：
   - 等待首次构建完成（约 1–3 分钟）。
   - 在服务的 **Variables（环境变量）** 中确认：
     - `NODE_ENV=production`
     - `PORT=3000`（如果 Zeabur 自动注入了 `PORT`，保持平台默认值即可，服务会自动监听 `process.env.PORT`）
5. **挂载持久化存储卷（重要，否则重启会丢短链数据）**：
   - 进入该服务的 **Volumes（存储卷）** 标签页 → 点击 **Add Volume**。
   - **Mount Path（挂载路径）** 填写：`/app/data`
   - 点击保存并重新部署（Redeploy）。
6. **先用平台域名验证**：
   - 在 **Networking（网络）** → **Generate Domain** 生成临时 HTTPS 域名（如 `music-top10.zeabur.app`）。
   - 浏览器打开以下路径自检：
     - `https://<你的域名>/api/health` → 应返回 `{"ok":true,...}`
     - `https://<你的域名>/` → 首页正常显示流体背景与标题
     - `https://<你的域名>/demo` → 示例放映厅可正常加载封面并播放 30s 试听
     - `https://<你的域名>/create` → 搜索、拖拽排序、生成新链接并打开短链

### 备选：Railway 部署（新加坡节点）

1. 打开 [Railway](https://railway.app/) → **New Project → Deploy from GitHub repo**。
2. 选择 `music-top10-cinema`，Railway 会自动使用 `Dockerfile` 构建。
3. 进入服务 **Settings → Regions** 选 **Southeast Asia (Singapore)**。
4. 进入 **Volumes → Add Volume**，Mount Path 填 `/app/data`。
5. 进入 **Networking → Generate Domain** 获取 HTTPS 域名并按上面清单自检。

---

## 第 3 步：购买新域名并绑定 DNS + 自动 HTTPS

### 3.1 推荐购买渠道（免实名 / 免备案 / 价格透明）
- **Cloudflare Registrar**（成本价、无续费套路、自带全球 DNS，推荐）
- **Porkbun / Namecheap / Spaceship**（常用海外域名商，支持常见后缀）
- 后缀建议：`.me` / `.top` / `.xyz` / `.cc` / `.fm` / `.site` / `.com`（做年度音乐小站 `.fm` / `.me` / `.com` 质感最好）

### 3.2 在 Zeabur 绑定自定义域名
1. 打开 Zeabur 服务 → **Networking** → **Custom Domain**，输入你的域名（例如 `top10.example.com` 或主域名 `example.com`）。
2. Zeabur 会显示需要添加的 DNS 记录（通常是 `CNAME` 指向 `*.zeabur.app` 或指定的 `A` 记录 IP）。
3. 前往你的域名 DNS 管理后台（如 Cloudflare DNS）添加对应记录：
   - **子域名**（推荐）：类型 `CNAME`，名称 `top10`，目标填 Zeabur 给你的域名。
   - **Cloudflare 代理开关（小黄云）**：首次签发 SSL 证书时先设为 **灰色云朵（DNS only）**；等 Zeabur 显示证书签发成功、能用 `https://top10.example.com` 正常打开后，可视大陆实际访问速度决定保持灰云（直连香港节点延迟最低）或开启橙云（隐藏源站但部分地区可能绕路）。
4. 等待 1–10 分钟 DNS 生效，Zeabur 会自动签发并续期免费 HTTPS 证书。

---

## 第 4 步：中国大陆访问体验与上线后注意事项

1. **Google Fonts 加载**：
   - 项目通过 `fonts.googleapis.com` 加载 `Cormorant Garamond` / `Noto Serif SC` / `Inter` 等字体。大陆部分网络环境可能首次加载较慢，浏览器会自动优雅降级到系统衬线/无衬线字体，不影响核心功能与交互。
   - 若未来发现大陆用户字体加载经常超时，可把 `index.html` 中的 Google Fonts 替换为国内可访问镜像，或直接将所需字体文件打包进 `public/fonts/` 自托管。
2. **微信 / QQ 内置浏览器分享**：
   - 已内置 `textarea` 剪贴板回退（`src/utils/clipboard.ts`）和 Open Graph 元信息，微信内点「分享链接 / 复制链接」正常可用。
   - 微信内首次访问链接如提示「如需浏览请长按复制」，属于未备案域名的常规提醒；用户仍可通过自带浏览器打开，或后续若长期运营再考虑国内备案 + 腾讯云/阿里云节点。
3. **音频试听代理（`/api/proxy/audio`）**：
   - 30 秒试听通过服务端代理 Apple/iTunes 或网易云音频流，避免浏览器跨域拦截。香港节点访问体验通常最优。
4. **后续代码更新流程**：
   - 以后修改完代码，只需要在本地执行：
     ```powershell
     Set-Location "D:\Vibecoding\music top10"
     git add .
     git commit -m "feat: 更新说明"
     git push
     ```
   - Zeabur / Railway 会自动检测 GitHub 推送并重新构建部署（`/app/data` 中的用户报告不会丢失）。
5. **本地临时公网测试隧道说明**：
   - 正式上线后，即可关闭本地的 `npm run dev`、`npm start` 和 Cloudflare Quick Tunnel 后台进程。

---

## 上线前快速自检清单

- [ ] GitHub 仓库已推送，且不含 `node_modules/`、`dist/`、`data/reports.db`
- [ ] PaaS 节点选为 **Hong Kong**（或 Singapore / Tokyo）
- [ ] Persistent Volume 已挂载至 **`/app/data`**
- [ ] `https://<你的域名>/api/health` 返回 `{"ok":true}`
- [ ] 手机 4G/5G 网络（非 Wi-Fi）实测：首页 → 示例放映厅 → 滑屏切歌 → 展开 CD 唱片架 → 生成并保存音乐小票
- [ ] 选歌工作台实测：搜索/导入歌单 → 拖拽排序 → 生成短链 → 无痕窗口打开短链可完整还原
