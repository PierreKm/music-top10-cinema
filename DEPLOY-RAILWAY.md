# 公网部署指南 v2（面向中国大陆用户 · 零备案 · Railway 方案）

> 📌 **为什么有这份新文档**：原计划主推荐的 **Zeabur 已于 2026 年 12 月宣布停止运营**（2026-12-31 全部服务关闭）。本文档是 `DEPLOY.md` 的替代版本，主推荐改为 **Railway（新加坡节点）**，备选 Render / Fly.io。`DEPLOY.md` 中除 Zeabur 相关章节外，其余内容（Git 推送、域名购买、上线自检）依然有效，可与本文档对照参考。
>
> 项目代码**不需要任何修改**——它是标准的 Dockerfile + 持久卷应用，任何支持 Docker 的 PaaS 都能直接运行。

---

## 平台选择速览

| 平台 | 推荐区域 | 持久卷 | 免费额度 | 备注 |
| --- | --- | --- | --- | --- |
| **Railway**（主推荐） | Singapore | ✅ | $5 试用额度，之后按用量计费（约 $1–5/月） | 体验与原 Zeabur 最接近，GitHub 推送自动构建 |
| Render | Singapore | ✅（付费档） | 免费档**无持久卷且会休眠**，不推荐本项目 | 付费 $7/月起 |
| Fly.io | Hong Kong / Singapore | ✅ | 有少量免费额度 | 需要安装 `flyctl` CLI，操作稍硬核 |

> ⚠️ 本项目短链报告存储依赖 `node:sqlite` 写入 `/app/data`，**必须挂载持久卷**，因此纯 Serverless（Vercel/Netlify）和无持久卷的免费档都不适合作为正式环境。

---

## 第 1 步：初始化 Git 并推送到 GitHub

> 与 `DEPLOY.md` 第 1 步完全相同。如果已经完成推送，直接跳到第 2 步。

1. 前往 [GitHub](https://github.com/new) 创建一个**空仓库**（例如 `music-top10-cinema`，Private 或 Public 均可，**不要**勾选 README / .gitignore）。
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

## 第 2 步：部署到 Railway（主推荐 · 新加坡节点）

1. 打开 [Railway](https://railway.com/)（原 railway.app），使用 **GitHub 登录**。
2. 点击 **New Project → Deploy from GitHub repo**，授权并选择 `music-top10-cinema` 仓库。
3. Railway 会自动识别根目录的 **`Dockerfile`**（Node 22 环境，自动执行 `npm ci && npm run build && npm start`），等待首次构建完成（约 2–5 分钟）。
4. **区域选择**：进入服务的 **Settings → Regions**，勾选 **Southeast Asia (Singapore)**（Railway 目前无香港区域，新加坡对大陆访问延迟最低）。修改区域会触发重新部署。
5. **环境变量**（Settings / Variables）：
   - `NODE_ENV=production`
   - `PORT` **无需手动设置**——Railway 会自动注入，项目 `server/prod.ts` 已读取 `process.env.PORT`。
6. **挂载持久化存储卷（重要，否则重启会丢短链数据）**：
   - 进入服务的 **Volumes** 标签页 → **Add Volume**（部分版本在 Settings → Volumes）。
   - **Mount Path** 填写：`/app/data`
   - 保存后服务会自动重新部署。
7. **生成临时域名并自检**：
   - 进入 **Settings → Networking → Generate Domain**（端口填 `3000` 或保持自动检测），得到形如 `music-top10-cinema.up.railway.app` 的 HTTPS 域名。
   - 浏览器打开以下路径自检：
     - `https://<你的域名>/api/health` → 应返回 `{"ok":true,...}`
     - `https://<你的域名>/` → 首页正常显示流体背景与标题
     - `https://<你的域名>/demo` → 示例放映厅可正常加载封面并播放 30s 试听
     - `https://<你的域名>/create` → 搜索、拖拽排序、生成新链接并打开短链

---

## 备选 A：Render（新加坡节点）

1. 打开 [Render](https://render.com/) → **New → Web Service → 从 GitHub 连接仓库**。
2. Runtime 选 **Docker**，Region 选 **Singapore**。
3. 实例规格选 **Starter（$7/月）**——免费档没有持久磁盘且会休眠，不满足本项目需求。
4. **Add Disk**：Mount Path 填 `/app/data`，容量 1GB 足够。
5. 环境变量加 `NODE_ENV=production`；`PORT` 由 Render 注入（项目会自动监听）。
6. 部署完成后用 `https://<服务名>.onrender.com/api/health` 自检。

## 备选 B：Fly.io（香港节点 · 需 CLI）

```powershell
# 安装 flyctl（PowerShell）
iwr https://fly.io/install.ps1 -useb | iex

Set-Location "D:\Vibecoding\music top10"
fly auth login
fly launch --region hkg --no-deploy   # 识别 Dockerfile，区域选香港
fly volumes create data --region hkg --size 1   # 1GB 持久卷
# 在生成的 fly.toml 中加入：
#   [mounts]
#   source = "data"
#   destination = "/app/data"
fly deploy
fly open /api/health   # 自检
```

---

## 第 3 步：购买新域名并绑定 DNS + 自动 HTTPS

### 3.1 购买渠道（与 `DEPLOY.md` 一致）
- **Cloudflare Registrar**（成本价、无续费套路、自带全球 DNS，推荐）
- **Porkbun / Namecheap / Spaceship**
- 后缀建议：`.me` / `.top` / `.xyz` / `.cc` / `.fm` / `.site` / `.com`

### 3.2 在 Railway 绑定自定义域名
1. 打开 Railway 服务 → **Settings → Networking → Custom Domain**，输入你的域名（例如 `top10.example.com`）。
2. Railway 会给出一条 `CNAME` 记录目标（通常指向 `*.up.railway.app`）。
3. 前往你的域名 DNS 管理后台（如 Cloudflare DNS）添加：
   - 类型 `CNAME`，名称 `top10`，目标填 Railway 给出的域名。
   - **Cloudflare 代理开关（小黄云）**：首次签发证书时先设为 **灰色（DNS only）**；待 `https://top10.example.com` 可正常打开后，再视大陆访问速度决定是否开启橙云。
4. 等待 1–10 分钟 DNS 生效，Railway 会自动签发并续期免费 HTTPS 证书。

> 根域名（`example.com`）注意事项：根域名不能直接 CNAME，需使用 Cloudflare 的 CNAME Flattening（直接按上述添加即可，Cloudflare 会自动处理），或改用 Railway 提供的 A 记录方案。

---

## 第 4 步：上线后注意事项（与 `DEPLOY.md` 第 4 步一致）

1. **Google Fonts**：大陆弱网首次加载可能较慢，浏览器会自动降级到系统字体，不影响核心功能；如需优化可自托管字体到 `public/fonts/`。
2. **微信 / QQ 内分享**：剪贴板回退与 OG 元信息已内置；未备案域名在微信内的提示属正常现象。
3. **音频代理**：30s 试听经 `/api/proxy/audio` 服务端代理，新加坡节点体验良好。
4. **后续更新**：本地 `git add . && git commit -m "..." && git push` 即可，Railway 会自动重新构建部署，`/app/data` 卷内数据不丢失。
5. 正式上线后可关闭本地 `npm run dev` / `npm start` / Cloudflare Tunnel 等进程。

---

## 上线前快速自检清单

- [ ] GitHub 仓库已推送，且不含 `node_modules/`、`dist/`、`data/reports.db`
- [ ] PaaS 区域选为 **Singapore**（或 Hong Kong）
- [ ] Persistent Volume 已挂载至 **`/app/data`** 且服务已重新部署
- [ ] `https://<你的域名>/api/health` 返回 `{"ok":true}`
- [ ] 手机 4G/5G（非 Wi-Fi）实测：首页 → 示例放映厅 → 滑屏切歌 → 展开 CD 唱片架 → 生成并保存音乐小票
- [ ] 制作台实测：搜索/导入歌单 → 拖拽排序 → 生成短链 → 无痕窗口打开短链可完整还原
- [ ] **重启服务后**再次打开之前生成的短链，确认报告数据未丢失（验证持久卷生效）
