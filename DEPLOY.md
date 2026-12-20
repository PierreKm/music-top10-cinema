# 公网部署指南（面向中国大陆用户 · Railway 零备案方案）

本指南适用于将 **2026 年度音乐 Top 10** 部署到 **Railway（新加坡节点）**，并绑定自定义域名与自动 HTTPS。

> 为什么推荐「Railway 新加坡节点」而非国内服务器？
> 1. **零 ICP 备案**：绑定海外注册域名后立即可用，无需等待 1–3 周备案审核。
> 2. **外部依赖直连稳定**：本项目会加载 Google Fonts（衬线与中文字体）并代理 Apple / iTunes 30 秒试听音频与网易云 / QQ 音乐封面；新加坡节点对两端网络都友好。
> 3. **持久化 SQLite 简单**：项目内置 `node:sqlite`（需要 **Node.js ≥ 22**），只需挂载一个 Persistent Volume 到 `/app/data` 即可永久保存所有短链报告。

---

## 第 1 步：确认 GitHub 仓库最新代码已推送

项目根目录已准备好 `.gitignore`（使用 `/data/` 仅忽略根目录数据库，`src/data/demoReport.ts` 会正常提交）、`.dockerignore` 和 `Dockerfile`（Node 22-slim）。

如是首次推代码，在 Windows PowerShell 中执行：

```powershell
Set-Location "D:\Vibecoding\music top10"
git init
git branch -M main
git add .
git commit -m "chore: initial release for public deployment"
git remote add origin https://github.com/<你的用户名>/music-top10-cinema.git
git push -u origin main
```

---

## 第 2 步：部署到 Railway（新加坡节点）

1. 打开 [Railway](https://railway.app/)，使用 **GitHub 登录**。
2. 点击 **New Project → Deploy from GitHub repo**，授权并选择你的仓库（`music-top10-cinema`）。
   - 如果此前已经创建过服务且因 `demoReport.ts` 构建失败：推送修复提交 `14f0751` 后 Railway 会**自动重新构建**；如果没有自动触发，进服务 **Deployments** 标签页点最新一条右侧菜单 → **Redeploy**。
3. **选择新加坡节点（降低中国大陆延迟）**：
   - 点击该服务 → **Settings** → 找到 **Regions / Region** → 选择 **Southeast Asia (Singapore)**（如修改后提示重新部署，点击 Deploy）。
4. **确认构建与环境变量（Variables）**：
   - Railway 会自动识别根目录的 **`Dockerfile`**（运行 `npm ci && npm run build && npm start`）。
   - 在 **Variables** 标签页确认：
     - `NODE_ENV=production`
     - `PORT` 保持 Railway 自动注入的默认值即可（服务会自动监听 `process.env.PORT`）。
5. **挂载持久化存储卷（重要，否则重启会丢短链数据）**：
   - 在 Railway 项目画布中右键空白处（或点服务 **Settings → Volumes** / **Add Volume**）。
   - 将 Volume 连接到你的服务，**Mount Path（挂载路径）** 填写：
     ```text
     /app/data
     ```
   - 保存后等待服务自动重新部署完成。
6. **生成平台临时 HTTPS 域名并自检**：
   - 点击该服务 → **Settings → Networking → Public Networking → Generate Domain**（生成 `*.up.railway.app`）。
   - 浏览器依次访问自检：
     - `https://<你的域名>/api/health` → 返回 `{"ok":true,...}`
     - `https://<你的域名>/` → 首页流体背景与标题正常
     - `https://<你的域名>/demo` → 示例放映厅封面加载正常、可播放 30s 试听
     - `https://<你的域名>/create` → 搜索、拖拽排序、生成新短链并打开

---

## 第 3 步：购买新域名并绑定 DNS + 自动 HTTPS

### 3.1 推荐购买渠道（免实名 / 免备案 / 价格透明）
- **Cloudflare Registrar**（成本价、无续费套路、自带全球 DNS，推荐）
- **Porkbun / Namecheap / Spaceship**（常用海外域名商，支持常见后缀）
- 后缀建议：`.me` / `.top` / `.xyz` / `.cc` / `.fm` / `.com`（做年度音乐小站 `.fm` / `.me` / `.com` 质感最好）

### 3.2 在 Railway 绑定自定义域名
1. 打开 Railway 服务 → **Settings → Networking → Public Networking → Custom Domain**。
2. 输入你要绑定的域名（例如子域名 `top10.example.com` 或主域名 `example.com`）。
3. Railway 会显示需要添加的 DNS 记录（通常是一条 **`CNAME`** 指向 `*.up.railway.app`，以及一条用于验证域名的 **`TXT`** 记录）。
4. 前往你的域名 DNS 管理后台（如 Cloudflare DNS）添加对应记录：
   - **子域名**（推荐）：类型 `CNAME`，名称填 `top10`，目标填 Railway 给你的值。
   - **TXT 验证记录**：按 Railway 页面提示原样添加。
   - **Cloudflare 代理开关（小黄云）**：首次签发 SSL 证书时务必先设为 **灰色云朵（DNS only）**；等 Railway 显示绿色验证通过、证书签发成功且 `https://top10.example.com` 可正常打开后，一般保持灰云直连新加坡节点延迟更低。
5. 等待 1–10 分钟 DNS 生效，Railway 会自动签发并续期免费 HTTPS 证书。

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
   - Railway 会自动检测 GitHub 推送并重新构建部署（`/app/data` 中的用户报告不会丢失）。
5. **本地临时公网测试隧道说明**：
   - 正式上线后，即可关闭本地的 `npm run dev`、`npm start` 和 Cloudflare Quick Tunnel 后台进程。

---

## 上线前快速自检清单

- [ ] GitHub 仓库已推送，且不含 `node_modules/`、`dist/`、根目录 `/data/`（但包含 `src/data/demoReport.ts`）
- [ ] Railway 节点选为 **Southeast Asia (Singapore)**
- [ ] Persistent Volume 已挂载至 **`/app/data`**
- [ ] `https://<你的域名>/api/health` 返回 `{"ok":true}`
- [ ] 手机 4G/5G 网络（非 Wi-Fi）实测：首页 → 示例放映厅 → 滑屏切歌 → 展开 CD 唱片架 → 生成并保存音乐小票
- [ ] 选歌工作台实测：搜索/导入歌单 → 拖拽排序 → 生成短链 → 无痕窗口打开短链可完整还原
