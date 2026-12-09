# PRTS Beacon

[![Release](https://img.shields.io/github/v/release/yvbai233/prts-beacon?style=flat-square&color=00b8d9)](https://github.com/yvbai233/prts-beacon/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/yvbai233/prts-beacon/build-probe.yml?branch=main&style=flat-square)](https://github.com/yvbai233/prts-beacon/actions/workflows/build-probe.yml)
[![License](https://img.shields.io/github/license/yvbai233/prts-beacon?style=flat-square)](LICENSE)
![Rust](https://img.shields.io/badge/Probe-Rust%20musl%20Static-f97316?style=flat-square)
![Cloudflare Workers](https://img.shields.io/badge/Panel-Cloudflare%20Workers-f38020?style=flat-square)

**简体中文** | [English](README.en.md) | [日本語](README.ja.md)

面向低占用 Linux / Alpine / 容器节点与 **Cloudflare Workers** 无服务器架构的实时服务器监控套件——探针无外部运行时依赖，面板无需自备服务器或外置数据库，Cloudflare 免费版即可稳定运行。

### 核心特性

- **极轻静态 Rust 探针（`probe/`）**：基于 `musl` 纯静态编译（`x86_64` ~1.8 MB / `aarch64` ~1.5 MB），无 Tokio / serde 依赖，常驻内存仅约 **2–4 MB**；支持 `cgroup v2` 自动识别容器 CPU/内存真实配额。
- **零成本 Cloudflare 无服务器面板（`panel/`）**：由 **Cloudflare Workers + Static Assets + 单一 SQLite Durable Object (`MonitorHub`) + WebSocket Hibernation API** 驱动，Free Plan 即可承载多台节点实时刷新与 60 点历史趋势。
- **标准 ICMP `ping` 多线延迟与丢包监测**：独立后台线程并发执行系统 `ping`（兼容 Alpine BusyBox 与 Debian/Ubuntu `iputils`），默认监测中国、香港、日本、美国、欧洲 5 地，最近 20 次滑动窗口统计丢包率。
- **双主题切换与云端跨设备记忆**：内置 **PRTS 暗夜（`prts`）** 战术工业风与 **精密白昼（`daylight`）** 仪器控制台两套完整主题；选中状态保存在服务端 Durable Object SQLite 中，由 `HTMLRewriter` 在首屏字节流零闪烁注入并通过 WebSocket 跨端实时联动（**不写 Cookie 或 `localStorage`，换设备直接同步**）。
- **端到端自动更新**：探针每 6 小时后台检测新版并经 SHA-256 校验与 `execv` 同 PID 无缝热重启（也支持从面板一键推送 5 秒内全集群更新）；面板提供 Workers Builds、无 CI 自我热更新与 GitHub Actions 三种自动化方案。

---

## 一、3 分钟快速上手（推荐路线）

### 步骤 1：30 秒网页一键部署面板（零命令行）

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/yvbai233/prts-beacon/tree/main/panel)

1. 点击上方 **Deploy to Cloudflare** 按钮，登录 Cloudflare 并授权你的 GitHub 账号（Cloudflare 会自动克隆仓库到你的 GitHub 并创建 `MonitorHub` SQLite Durable Object）。
2. 在部署表单的 **`INGEST_TOKEN`** 输入框中，填入一段**你自己编的随机高强度密码**（建议 32 位以上，例如本地跑 `openssl rand -hex 32` 生成一串十六进制字符串）。它相当于探针向面板上报数据以及你在网页上删节点/推更新的统一鉴权密钥。
3. 确认部署即可上线。

> 如果部署时不小心跳过或填错了密钥，打开面板后上方会出现红色 `[SETUP_REQUIRED]` 提示；前往 Cloudflare 控制台 **Workers & Pages → 你的 Worker → Settings → Variables and Secrets** 补添 `INGEST_TOKEN`（Secret）即可，无需重新部署。

### 步骤 2：绑定自定义域名（强烈推荐）

默认分配的 `*.workers.dev` 域名在部分网络环境下可能无法直连，建议顺手绑定自己的域名：

1. 进入 Cloudflare 控制台 **Workers & Pages → 你的 Worker（默认 `pulse-monitor`）**。
2. 打开 **Settings（设置）→ Domains & Routes（域与路由）→ Add（添加）→ Custom Domain（自定义域）**。
3. 输入二级域名（例如 `status.example.com`），等待几秒自动签发 SSL 证书即可访问。

### 步骤 3：一键接入第一台服务器 / 容器

1. **最省心方式（推荐）**：打开部署好的面板网页，点击右上角 **`+ 接入探针`**，按需填写节点名称、分组、上报间隔、Ping 模式与 `INGEST_TOKEN`（如目标机器位于中国大陆，直接勾选 **中国大陆加速拉取** 即可切换加速镜像拉取 `install.sh`；所有参数**仅在浏览器本地拼接命令，绝不上传或保存任何密钥**），点 **复制命令** 后到目标服务器 `root` 终端粘贴执行即可。
2. **直接复制通用脚本**：

```sh
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- \
  --url "https://status.example.com" \
  --token "<你的 INGEST_TOKEN>" \
  --name "node-01" \
  --group "default"
```

脚本会自动识别 `x86_64` / `aarch64` 架构、**自动检测中国大陆地区并走 GitHub 加速镜像下载（多源自动回退 + ELF/SHA-256 校验）**、清理残留旧进程，并自动接入 **systemd**（Debian/Ubuntu/CentOS/Rocky/Alma）、**OpenRC**（Alpine Linux）或精简容器后台服务。

> **中国大陆服务器拉取脚本提示**：若目标机器直连 `raw.githubusercontent.com` 超时，可直接为脚本地址加上加速前缀（如 `https://gh-proxy.com/https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh`）；进入脚本后会自动检测地区并加速拉取二进制，也可通过 `--gh-proxy <URL|none>`（环境变量 `GH_PROXY`）或 `--cn` / `--no-cn`（环境变量 `CN=true|false`）手动覆盖（同时传入 `--cn --gh-proxy <URL>` 可将该镜像置顶并保留多源回退）。

常用日常管理命令：

```sh
journalctl -u pulse-probe -f       # systemd 系统查看实时日志
tail -f /var/log/pulse-probe.log   # OpenRC / 容器查看实时日志

# 一键停止服务并卸载探针
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- --uninstall
```

---

## 二、Cloudflare 免费额度与上报间隔建议

Cloudflare Workers 免费版每天提供 **`100,000` 次** Worker 请求额度。前端 HTML/CSS/JS 由 Static Assets 托管（仅首页 SSR 注入走一次 Worker，其余静态资源不计入配额）。`MonitorHub` 单实例最多支持 `256` 台节点、每台保留最近 `60` 点历史走势：

| `--interval` 上报间隔 | 单节点每日 Worker 请求数 | 免费版建议承载节点数 | 说明 |
| --- | --- | --- | --- |
| **`5` 秒（默认）** | `17,280` 次/天 | **4–5 台** | 实时感最强，适合少数主力机 |
| **`10` 秒（推荐）** | `8,640` 次/天 | **约 10 台** | 兼顾灵敏度与额度余量 |
| **`15` 秒** | `5,760` 次/天 | **15+ 台** | 多机器集群实用档位 |
| **`30` 秒** | `2,880` 次/天 | **30+ 台** | 低频巡检、超大机群 |

> **小提示**：面板默认以 20 秒未上报判定“离线”，因此可将 `--interval` 调至 `10` 或 `15` 秒仍保持在线；若超过 `20` 秒（如 `30` 秒），节点会在两次上报间隙短暂显示“离线”。

---

## 三、自动更新机制（探针端 & 面板端）

### 1. 探针端自动更新（默认开启）

`pulse-probe v1.1.0+` 内置纯 Rust TLS 自更新模块，无任何外部 CLI 依赖：

- **定期静默巡检与国内代理回退**：后台线程在启动 `60–120` 秒后及每 `6` 小时检查一次 GitHub `/releases/latest` 重定向（绕开 API 限流）；遇到中国大陆节点或直连受阻时，自动通过内置多源加速代理检查并回退下载（支持 `--update-proxy <URL|auto|none>` / `UPDATE_PROXY` / `GH_PROXY` / `CN` 覆盖）。
- **三重安全校验 + 同 PID 热重启**：核对 `SHA256SUMS.txt` 中的 **SHA-256** 与 Linux ELF 魔数 → 对临时文件跑 `--version` 冒烟测试 → 原子替换二进制并调用 `execv` 原地重启，在 systemd / OpenRC / 容器 PID 1 下均保持原 PID 不断流。
- **全集群即时推送**：点击面板右上角版本号按钮（如 `v1.2.0`）打开 **自动更新中心**，输入 `INGEST_TOKEN` 后点击 **推送探针立即更新**，在线探针将在下一次上报响应（通常 ≤ 5 秒）中同步触发检查与升级。
- **手动控制命令**：
  - 立即手动检查更新一次：`/usr/local/bin/pulse-probe --self-update`
  - 关闭自动更新：安装或运行时传入 `--no-auto-update`（或环境变量 `AUTO_UPDATE=false`）

### 2. 面板端自动部署与更新（三选一）

面板还内置了**无感重载**：检测到后端版本号变化后，已打开的浏览器会在 `1.5` 秒后自动刷新以加载新版资源。你可以按需选择以下任意一种更新方案：

| 方案 | 是否需存 Cloudflare API Token | 触发时机 | 推荐场景 |
| --- | --- | --- | --- |
| **A. Fork + Cloudflare Workers Builds** | **否（零高危密钥）** | 推送 `main` 或每日定时同步上游时自动部署 | **最安全、最推荐**，连测试也能在云端一并跑完 |
| **B. Worker 无 CI 原地自我热更新** | 是（Worker 内置 `CF_API_TOKEN`） | 每 6 小时 Cron 自动追新 Release，或点网页按钮 | 不想维护 Fork / GitHub Actions 的直装用户 |
| **C. GitHub Actions (`deploy-panel.yml`)** | 是（GitHub Secrets） | 打 `v*` 标签或 Actions 页面手动触发 | 习惯用 GitHub Actions 统一管理多环境的开发者 |

#### 方案 A：Cloudflare Workers Builds monorepo 正确填表参数

无论是用一键部署自动生成的仓库，还是自己 Fork 后手动进入 **Workers & Pages → 你的 Worker → Settings → Builds** 绑定 Git 仓库，关键配置如下（**未设路径必报错**）：

- **生产分支（Production branch）**：`main`
- **构建命令（Build command）**：`npm run typecheck && npm test`（或留空）
- **部署命令（Deploy command）**：`npx wrangler deploy`（[panel/wrangler.toml](panel/wrangler.toml) 已内置 `keep_vars = true`，不会覆盖已有 Secret）
- **预览构建（Preview builds）**：**取消勾选**
- **高级设置 → 路径（Root directory）**：**必须填 `panel`**（因为配置文件在 `panel/` 子目录下）
- **连接保存后 → 构建监视路径（Build watch paths）**：将包含路径设为 **`panel/*`**，防止以后只改探针或 README 时触发无意义的面板重部署

> 启用上游自动追更：前往你 Fork 仓库的 **Actions** 标签页启用 [`Sync Fork with Upstream`](.github/workflows/sync-upstream.yml)，每天 UTC 04:00 会自动将上游 `main` 同步到你的 Fork 并触发 Workers Builds 部署；也可随时手动点 GitHub 仓库的 **Sync fork**。

#### 方案 B：Worker 无 CI 原地自我热更新

1. 在 Cloudflare 创建一个仅包含当前账号 **Workers Scripts: Edit** 最小权限的 API Token。
2. 在 Worker 的 **Settings → Variables and Secrets** 中添加：
   - `CF_API_TOKEN`（Secret，必填）
   - `CF_ACCOUNT_ID`（32 位账号 ID，必填）
   - `CF_WORKER_NAME`（可选，默认 `pulse-monitor`；若改过 Worker 名称须保持一致）
   - `PANEL_AUTO_UPDATE`（可选，默认 `true`；设为 `false` 可关闭每 6 小时 Cron 自动更新，仅保留手动按钮）
3. Cron（`0 */6 * * *`）或在网页更新中心点 **立即热更新面板** 时，Worker 会从 GitHub Release 下载 `panel-bundle.json` 与 `SHA256SUMS.txt`，校验 SHA-256 与 `MonitorHub` 绑定安全后直接覆盖升级自身并保留现有 Secret。

> **安全提示**：此模式会把可修改 Worker 代码的 `CF_API_TOKEN` 放在 Worker 运行时变量中。对密钥最小暴露面要求较高时，优先使用 **方案 A（Workers Builds）**。

#### 方案 C：GitHub Actions（`deploy-panel.yml`）

在 Fork 仓库 **Settings → Secrets and variables → Actions** 配置 `CLOUDFLARE_API_TOKEN` 与 `CLOUDFLARE_ACCOUNT_ID` 后，推送 `v*` 标签或手动调度 [`.github/workflows/deploy-panel.yml`](.github/workflows/deploy-panel.yml) 即可自动测试并执行 `npx wrangler deploy --keep-vars`。若额外为 Worker 配置具备 `Actions: Read and write` 权限的 `GITHUB_DEPLOY_TOKEN`，即可在网页更新中心点按钮触发该工作流。

---

## 四、更多部署与构建方式（按需展开）

<details>
<summary>面板端：本地 CLI 手动部署 &amp; 开启全站只读密码保护（VIEW_TOKEN）</summary>

需要 Node.js 20+ 与 `npm`：

```sh
git clone https://github.com/yvbai233/prts-beacon.git
cd prts-beacon/panel
npm install

npx wrangler login
openssl rand -hex 32
npx wrangler secret put INGEST_TOKEN

# （可选）若不想面板对外公开查看，可增设访问密码：
npx wrangler secret put VIEW_TOKEN

npm run deploy
```

验证上线状态：

```sh
curl -fsS https://status.example.com/api/health
# 预期返回: {"ok":true,"version":"...","configured":true,"ts":...}
```

</details>

<details>
<summary>探针端：自定义 Ping 目标、离线安装、手动部署、Alpine 环境变量与源码编译</summary>

#### 1. 自定义或关闭延迟探测（`--ping`）

探针默认并发执行系统 `ping` 检测 5 个节点：`中国=101.6.15.130,香港=45.125.0.6,日本=150.65.7.130,美国=64.50.233.100,欧洲=145.220.21.40`（IPv6 目标自动附加 `-6`，超时可通过 `--ping-timeout` 在 `200`–`5000` 毫秒间调整）。可在安装时覆盖：

```sh
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- \
  --url "https://status.example.com" \
  --token "<你的 INGEST_TOKEN>" \
  --name "hk-edge-01" \
  --group "prod" \
  --interval 10 \
  --ping "电信=114.114.114.114,香港=45.125.0.6,日本=150.65.7.130"
```

如需彻底关闭 Ping 检测，传 `--ping none`。

#### 2. 无 GitHub 访问机器离线安装（`--local`）

从 [GitHub Releases](https://github.com/yvbai233/prts-beacon/releases) 下载对应架构二进制并上传到目标服务器后：

```sh
curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh | sh -s -- \
  --local /tmp/pulse-probe-linux-amd64 \
  --url "https://status.example.com" \
  --token "<你的 INGEST_TOKEN>" \
  --name "internal-01"
```

#### 3. 手动下载静态二进制 + `--token-file` 启动

将密钥放入权限 `600` 的独立文件，避免出现在 `ps` 进程列表中：

```sh
# ARM64 请把 amd64 替换为 arm64
wget -O /usr/local/bin/pulse-probe \
  https://github.com/yvbai233/prts-beacon/releases/latest/download/pulse-probe-linux-amd64
chmod +x /usr/local/bin/pulse-probe

# （可选）核对 SHA-256 校验和与本地采集测试
wget -qO- https://github.com/yvbai233/prts-beacon/releases/latest/download/SHA256SUMS.txt
sha256sum /usr/local/bin/pulse-probe
/usr/local/bin/pulse-probe --print

printf '%s\n' '<你的 INGEST_TOKEN>' > /etc/pulse-probe.token
chmod 600 /etc/pulse-probe.token

/usr/local/bin/pulse-probe \
  --url "https://status.example.com" \
  --token-file /etc/pulse-probe.token \
  --name "hk-edge-01" \
  --group "prod" \
  --interval 5
```

#### 4. Alpine Linux / 无 init 容器环境变量部署

[`probe/install-alpine.sh`](probe/install-alpine.sh) 专为 Alpine OpenRC 与精简容器提供环境变量式安装：

```sh
wget -O install-alpine.sh \
  https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install-alpine.sh

PANEL_URL="https://status.example.com" \
  INGEST_TOKEN="<你的 INGEST_TOKEN>" \
  NODE_NAME="alpine-01" \
  NODE_GROUP="default" \
  sh ./install-alpine.sh

# 容器中作为 PID 1 前台运行可加 FOREGROUND=1
FOREGROUND=1 PANEL_URL="https://status.example.com" \
  INGEST_TOKEN="<你的 INGEST_TOKEN>" NODE_NAME="pod-01" sh ./install-alpine.sh
```

#### 5. 本地从源码编译纯静态 `musl` 二进制

```sh
apk add --no-cache rust cargo build-base
cd probe
ARCH=$(uname -m)
RUSTFLAGS="-C target-feature=+crt-static" \
  cargo build --release --target "${ARCH}-unknown-linux-musl"
install -m 755 "target/${ARCH}-unknown-linux-musl/release/pulse-probe" /usr/local/bin/pulse-probe
```

> 必须显式传 `--target <triple>`（如 `x86_64-unknown-linux-musl`），避免 `RUSTFLAGS="-C target-feature=+crt-static"` 影响 proc-macro 编译。

</details>

---

## 五、常见问题与排障（FAQ）

- **容器里 Ping 全显示 `--` 或 `100%` 超时**：
  先在容器内跑一次 `ping -c 1 -W 2 1.1.1.1`。若报 `ping: permission denied` 或 `Lacking privilege for icmp socket`，可在启动容器时授予 `--cap-add=NET_RAW`、在宿主机放开 `sysctl net.ipv4.ping_group_range="0 2147483647"`，或直接在探针中加 `--ping none` 关闭 Ping。
- **在容器里跑探针，监控的是容器本身还是宿主机？**
  默认直接读取 `/sys/fs/cgroup/`，汇报容器自身分配到的 CPU 与内存限额。若希望用容器内的探针监控整台宿主机，以只读方式挂载宿主机 `/proc` 和根目录 `/`，再传入环境变量 `HOST_PROC=/host/proc`、`HOST_ROOTFS=/host`、`HOST_OS_RELEASE=/host/etc/os-release` 即可。
- **页面顶部提示 `[SETUP_REQUIRED]` 或探针报错 `HTTP 401`**：
  检查 Worker 的 **Variables and Secrets** 里是否已配置 `INGEST_TOKEN` 且与探针传入的 Token 完全一致（注意末尾不要多出引号或换行）。
- **已下线的服务器如何从列表移除？**
  超过 `20` 秒未上报的节点会标记为离线。点击该行打开右侧「节点详细档案」，点击右上角 **移除节点** 并输入 `INGEST_TOKEN` 即可彻底清理记录。
- **面板刚发布完更新，点主题切换提示 `HTTP 503`（后端正在切换新版本）？**
  这是 Cloudflare `wrangler deploy` 更新 Durable Object 时的正常 `deferred` 滚动切换窗口（在线探针持续每 5 秒上报时，旧实例最长约 1–5 分钟完成切换）。几分钟后切换完成即可正常永久保存主题。

---

## 六、架构与完整参数 / API 参考

```text
[Linux / Alpine / Podman 节点]
   └─ pulse-probe (静态 musl Rust 二进制 · /proc, cgroup v2, 系统 ping)
         │  HTTPS POST /api/ingest (Bearer INGEST_TOKEN，默认 5s)
         ▼
[Cloudflare Workers]
   ├─ SSR HTML (/ & /index.html -> HTMLRewriter 注入云端主题 data-theme)
   ├─ Static Assets (/styles.css, /app.js -> 边缘 CDN 直出)
   └─ Durable Object: MonitorHub (SQLite 存储 · 60 点走势 · 主题持久化 · WS Hibernation)
         ▲  WSS /api/ws (实时快照、5s 增量推送与多端主题同步)
         │
[浏览器仪表盘（PRTS 暗夜 / 精密白昼双主题 · 桌面/移动端自适应）]
```

<details>
<summary>仓库目录结构与核心模块说明</summary>

```text
prts-beacon/
├── .github/workflows/
│   ├── build-probe.yml      # 面板校验、panel-bundle.json 打包与双架构静态探针 Release 构建
│   ├── deploy-panel.yml     # v* 标签或手动触发时部署面板到 Cloudflare Workers
│   └── sync-upstream.yml    # Fork 仓库每日自动同步上游分支（可选）
├── panel/
│   ├── .dev.vars.example    # Cloudflare 一键部署表单 Secret 模板
│   ├── public/              # index.html / styles.css（双主题）/ app.js / _headers
│   ├── scripts/             # blake3.mjs 与 pack-panel-bundle.mjs 发布包打包脚本
│   ├── src/                 # Worker 路由/SSR (index.ts)、MonitorHub DO (hub.ts)、自更新 (self-update.ts)
│   ├── test/                # 单元测试 (hub.test.mjs)
│   └── wrangler.toml        # Workers、SSR 路由优先级、Cron 与 Durable Object 配置
├── probe/
│   ├── src/                 # main / metrics / ping / updater / json 零分配序列化
│   ├── install.sh           # 通用 Linux / Alpine / 容器一键安装与卸载脚本
│   └── install-alpine.sh    # Alpine OpenRC / 容器环境变量安装脚本
├── README.md                # 简体中文文档
├── README.en.md             # English documentation
├── README.ja.md             # 日本語ドキュメント
├── CHANGELOG.md             # 版本更新日志
└── LICENSE                  # AGPL-3.0 开源协议
```

</details>

<details>
<summary>探针端完整 CLI 参数与环境变量速查表</summary>

命令行参数优先级高于环境变量：

| CLI 参数 | 环境变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `-u, --url <URL>` | `PANEL_URL` | 是* | — | 面板基础地址（`https://` 或 `http://`；`--print` 可省略） |
| `-t, --token <TOKEN>` | `INGEST_TOKEN` | 是* | — | 上报 Bearer 密钥（或使用 `--token-file`） |
| `--token-file <PATH>` | `INGEST_TOKEN_FILE` | 否 | — | 从权限 `600` 的文件读取 `INGEST_TOKEN` |
| `--id <ID>` | `NODE_ID` | 否 | 清洗后的主机名 | 节点唯一 ID（`[A-Za-z0-9][A-Za-z0-9._-]{0,63}`） |
| `-n, --name <NAME>` | `NODE_NAME` | 否 | `NODE_ID` | 面板展示名称（最多 64 字符） |
| `-g, --group <GROUP>` | `NODE_GROUP` | 否 | `"default"` | 节点分组标签（最多 32 字符） |
| `-i, --interval <SECS>` | `REPORT_INTERVAL_SECS` | 否 | `5` | 上报周期秒数（`1`–`60`） |
| `-p, --ping <TARGETS>` | `PING_TARGETS` | 否 | `中国=101.6.15.130,香港=45.125.0.6,日本=150.65.7.130,美国=64.50.233.100,欧洲=145.220.21.40` | 逗号分隔的 Ping 目标（`标签=主机` 或 `主机`，最多 `6` 个；传 `none`/`off` 关闭） |
| `--ping-timeout <MS>` | `PING_TIMEOUT_MS` | 否 | `2000` | 单次 Ping 超时毫秒数（`200`–`5000`，向 `-W` 传递时向上取整秒） |
| `--auto-update` / `--no-auto-update` | `AUTO_UPDATE` | 否 | `true` | 开启或禁用后台自动升级 |
| `--update-interval <SECS>` | `AUTO_UPDATE_INTERVAL_SECS` | 否 | `21600` | 后台检查更新周期（`300`–`604800` 秒，默认 6 小时） |
| `--update-repo <OWNER/REPO>` | `UPDATE_REPO` | 否 | `yvbai233/prts-beacon` | 自更新检查使用的 GitHub 仓库 |
| `--update-proxy <URL\|auto\|none>` | `UPDATE_PROXY` / `GH_PROXY` | 否 | `auto` | 自更新 GitHub 加速代理前缀（`auto` 自动地区判定并多源回退，`none` 强制直连；也可由 `CN=true\|false` 控制） |
| `--self-update` | — | 否 | `false` | 立即检查并更新当前二进制一次后退出 |
| `--once` | — | 否 | `false` | 上报一次后立即退出（测试连通性用） |
| `--print` | — | 否 | `false` | 在终端打印一帧采样 JSON 后退出 |
| `-V, --version` / `-h, --help` | — | 否 | — | 打印版本号或帮助信息 |
| — | `HOST_PROC` | 否 | `"/proc"` | `/proc` 路径 |
| — | `HOST_ROOTFS` | 否 | `"/"` | 磁盘与系统信息根路径 |
| — | `HOST_OS_RELEASE` | 否 | 自动探测 | 显式指定 `os-release` 路径 |
| — | `NET_IGNORE` | 否 | `lo,docker,veth,br-,cni,podman,flannel,cali,tunl` | 流量统计忽略的网卡前缀（逗号分隔） |

> [`probe/install.sh`](probe/install.sh) 额外提供安装专用参数：`--repo <OWNER/REPO>`、`--gh-proxy <URL|auto|none>`（环境变量 `GH_PROXY`，自定义或关闭 GitHub 下载加速代理）、`--cn` / `--no-cn`（环境变量 `CN=true|false`，手动指定或关闭中国大陆镜像加速）、`--bin <PATH>`（默认 `/usr/local/bin/pulse-probe`）、`--local <PATH>`（离线包安装）、`--uninstall`（停止并卸载服务）。[`probe/install-alpine.sh`](probe/install-alpine.sh) 同样支持 `GH_PROXY` 与 `CN` 环境变量及自动地区判定。

</details>

<details>
<summary>面板端环境变量 / Secrets 与 HTTP · WebSocket API 速查表</summary>

#### 面板端环境变量与密钥

| 变量名 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `INGEST_TOKEN` | Secret | 是 | — | 探针上报、删节点及管理员操作共用的 Bearer 密钥 |
| `VIEW_TOKEN` | Secret | 否 | — | 可选只读面板访问密码（限制查看节点、WebSocket 与主题切换） |
| `CF_API_TOKEN` | Secret | 否 | — | 无 CI 自更新用 Token（需 `Workers Scripts: Edit`） |
| `CF_ACCOUNT_ID` | Env/Secret | 否 | — | 无 CI 自更新用 32 位 Cloudflare 账号 ID |
| `CF_WORKER_NAME` | Env | 否 | `"pulse-monitor"` | 无 CI 自更新目标 Worker 名称 |
| `PANEL_AUTO_UPDATE` | Env | 否 | `"true"` | 设为 `"false"` 可禁用 Cron 定时自更新 |
| `UPDATE_REPO` | Env | 否 | `"yvbai233/prts-beacon"` | 检查新 Release 的 GitHub 仓库 |
| `GITHUB_DEPLOY_TOKEN` | Secret | 否 | — | 触发 GitHub Actions `deploy-panel.yml` 部署面板 |
| `GITHUB_DEPLOY_REPO` / `_WORKFLOW` / `_REF` | Env | 否 | 上游 / `deploy-panel.yml` / `main` | 覆盖 GitHub Actions 触发目标 |

#### API 端点

| 方法与路径 | 鉴权方式 | 说明 |
| --- | --- | --- |
| `GET /api/health` | 无 | 健康检查，返回 `{ ok, version, configured, ts }` |
| `GET /api/nodes` | 若设 `VIEW_TOKEN` 则需 Bearer | 获取节点列表、60 点历史、`panel_version`、`probe_update_epoch` 与当前云端 `theme` |
| `GET /api/ws` | 若设 `VIEW_TOKEN` 则需 Bearer 或子协议；限同源 | 实时推送初始 `snapshot`（含 `theme`）、5 秒增量 `update` 与多端主题联动 `{ type: "theme", theme }` |
| `GET /api/theme` | 若设 `VIEW_TOKEN` 则需 Bearer | 读取服务端持久化的当前界面主题（`"prts"` 或 `"daylight"`） |
| `PUT` / `POST /api/theme` | 同源 `Origin` + `application/json` + 可选 `VIEW_TOKEN` | 切换并持久化云端主题至 SQLite（跨设备生效并广播）；DO 升级窗口期返回 `503` |
| `GET /api/update/status` | 若设 `VIEW_TOKEN` 则需 Bearer | 查询最新 Release、面板更新模式与最近一次自动更新记录 |
| `POST /api/update/probes` | 必须 `Authorization: Bearer <INGEST_TOKEN>` | 递增 `probe_update_epoch`，通知在线探针在下一帧上报后立即自更新 |
| `POST /api/update/panel` | 必须 `Authorization: Bearer <INGEST_TOKEN>` | 执行无 CI 原地热更新或触发 GitHub Actions 部署（支持 `?force=1`） |
| `POST /api/ingest` | 必须 `Authorization: Bearer <INGEST_TOKEN>` | 接收探针遥测 JSON（上限 `16 KiB`），按需下发 `update_epoch` |
| `DELETE /api/nodes/:id` | 必须 `Authorization: Bearer <INGEST_TOKEN>` | 永久删除指定节点及其历史走势记录 |

</details>

### 本地开发与开源协议

```sh
cd panel
npm run dev          # 启动本地 Wrangler 开发服务
npm run typecheck    # TypeScript 类型检查 (tsc --noEmit)
npm test             # 运行单元测试 (node --test)
npm run pack:bundle  # 构建无 CI 自更新发布包 panel-bundle.json
```

版本历史详见 [`CHANGELOG.md`](CHANGELOG.md)。本项目基于 **[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)** 开源。
