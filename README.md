# PRTS Beacon

[![Release](https://img.shields.io/github/v/release/yvbai233/prts-beacon?style=flat-square&color=00b8d9)](https://github.com/yvbai233/prts-beacon/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/yvbai233/prts-beacon/build-probe.yml?branch=main&style=flat-square)](https://github.com/yvbai233/prts-beacon/actions/workflows/build-probe.yml)
[![License](https://img.shields.io/github/license/yvbai233/prts-beacon?style=flat-square)](LICENSE)
![Rust](https://img.shields.io/badge/Probe-Rust%20musl%20Static-f97316?style=flat-square)
![Cloudflare Workers](https://img.shields.io/badge/Panel-Cloudflare%20Workers-f38020?style=flat-square)

面向低占用 Linux / Alpine / Podman 节点与 Cloudflare Workers 无服务器架构的实时服务器状态监控套件。

- **`probe/`**：纯静态链接 Rust (`musl`) 探针二进制（`x86_64` ~1.8 MB / `aarch64` ~1.5 MB），无 Tokio / serde 依赖，运行时内存仅约 2–4 MB；自动识别 **cgroup v2** 容器 CPU/内存配额，支持标准 ICMP `ping` 并发延迟与丢包率监测。
- **`panel/`**：基于 **Cloudflare Workers + Static Assets + 单一 SQLite Durable Object (`MonitorHub`) + WebSocket Hibernation API** 构建，免费版（Cloudflare Workers Free Plan）即可运行，提供 PRTS 战术工业风中文监控终端界面。

---

## 目录

- [系统架构与特性](#系统架构与特性)
- [第一步：部署面板端（Cloudflare Workers）](#第一步部署面板端cloudflare-workers)
- [第二步：部署探针端（Linux / Alpine / 容器）](#第二步部署探针端linux--alpine--容器)
  - [方式 A：通用一键部署脚本（推荐，支持 systemd / OpenRC / 容器）](#方式-a通用一键部署脚本推荐支持-systemd--openrc--容器)
  - [方式 B：手动下载预编译静态二进制](#方式-b手动下载预编译静态二进制)
  - [方式 C：使用环境变量与 Alpine 轻量脚本部署](#方式-c使用环境变量与-alpine-轻量脚本部署)
  - [方式 D：自行构建（GitHub Actions 或本地编译）](#方式-d自行构建github-actions-或本地编译)
- [延迟监控（标准 ICMP Ping）与容器权限说明](#延迟监控标准-icmp-ping与容器权限说明)
- [自动更新（探针端 & 面板端）](#自动更新探针端--面板端)
- [完整配置参数速查表](#完整配置参数速查表)
- [API 接口与日常运维](#api-接口与日常运维)
- [本地开发、更新日志与开源协议](#本地开发更新日志与开源协议)

---

## 系统架构与特性

```text
[Linux / Alpine / Podman 节点]
   └─ pulse-probe (静态 musl Rust 二进制 · 读取 /proc, cgroup v2 与系统 ping)
         │  HTTPS POST /api/ingest (Bearer INGEST_TOKEN，默认每 5 秒)
         ▼
[Cloudflare Workers]
   ├─ Static Assets (/ -> PRTS 战术终端 HTML / CSS / JS)
   └─ Durable Object: MonitorHub (SQLite 存储 · 最近 60 点趋势 · WS Hibernation)
         ▲  WSS /api/ws (实时快照推送与增量更新)
         │
[浏览器仪表盘（桌面端 / 移动端自适应）]
```

### 仓库结构

```text
prts-beacon/
├── .github/workflows/
│   ├── build-probe.yml                # Rust/Node CI 校验与 x86_64/arm64 静态二进制自动发布
│   └── deploy-panel.yml               # v* 发布或手动触发时自动部署面板至 Cloudflare Workers
├── panel/                             # Cloudflare Workers 后端 + PRTS 前端静态资源
│   ├── public/                        # index.html / styles.css / app.js / _headers
│   ├── src/                           # Worker 入口、Durable Object (MonitorHub)、Payload 校验
│   ├── test/                          # 单元测试
│   └── wrangler.toml                  # Workers 与 Durable Object 绑定配置
├── probe/                             # Rust 静态探针源码与一键部署脚本
│   ├── src/                           # main / metrics / ping / json 零分配序列化
│   ├── install.sh                     # 通用 Linux / Alpine / 容器一键安装与升级脚本
│   └── install-alpine.sh              # Alpine OpenRC / 容器环境变量安装脚本
├── CHANGELOG.md                       # 版本更新日志
└── LICENSE                            # AGPL-3.0 开源协议
```

### 核心特性

1. **极致轻量化探针**：不依赖 glibc 与外部动态库，可在精简 Alpine 容器及各类 Linux 发行版直接运行；手写零分配 JSON 序列化器，CPU 与内存开销极低。
2. **容器配额感知**：当运行在 Podman / Docker 容器中时，自动读取 `/sys/fs/cgroup/memory.max`、`/sys/fs/cgroup/memory.current`、`/sys/fs/cgroup/cpu.max`、`/sys/fs/cgroup/cpu.stat`，真实反映容器分配到的核心与内存限额。
3. **标准 ICMP `ping` 延迟与丢包监控**：默认并发检测 **中国 (`101.6.15.130`)、香港 (`45.125.0.6`)、日本 (`150.65.7.130`)、美国 (`64.50.233.100`)、欧洲 (`145.220.21.40`)**，兼容 Alpine BusyBox `ping` 与 Debian/Ubuntu iputils `ping`；基于独立后台线程运行，单个目标超时不阻塞主遥测上报，最近 20 次探测滑动窗口自动计算丢包率，并在仪表盘以断线高亮展示超时节点。
4. **Cloudflare 免费版额度友好**：
   - Cloudflare Workers 免费版每天提供 `100,000` 次 Worker 请求。
   - 单节点每天上报次数为 `86,400 / 间隔秒数`：
     - `--interval 5`（默认）：约 `17,280` 次/天/节点（免费版可稳定承载 **4–5 台** 节点）
     - `--interval 10`：约 `8,640` 次/天/节点（免费版可承载 **10+ 台** 节点）
     - `--interval 15`：约 `5,760` 次/天/节点（免费版可承载 **15+ 台** 节点）
   - 面板前端静态资源直接由 Workers Static Assets 托管（不计入 Worker 调用次数），`MonitorHub` 单实例集中管理最多 `256` 台节点、每台保留最近 `60` 条历史采样。
5. **安全设计**：使用恒定时间 `timingSafeEqual` 校验 Bearer Token；支持可选 `VIEW_TOKEN` 开启全站只读鉴权；HTTP 响应内置 `CSP`、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`。

---

## 第一步：部署面板端（Cloudflare Workers）

### 准备条件

- **Node.js 20+** 与 `npm`
- 一个 **Cloudflare 账号**（Free Plan 免费计划即可，无需付费 Workers Paid）

### 1. 克隆仓库并安装依赖

```sh
git clone https://github.com/yvbai233/prts-beacon.git
cd prts-beacon/panel
npm install
```

### 2. 登录 Cloudflare 并生成/设置密钥

```sh
npx wrangler login
```

生成一段高强度随机 Token（Linux / macOS / Git Bash 下均可用）：

```sh
openssl rand -hex 32
```

将该 Token 写入 Worker Secret（**必填**，探针上报与面板删除节点共用此密钥）：

```sh
npx wrangler secret put INGEST_TOKEN
```

> 可选：如果不希望监控面板对外公开展示，可额外设置访问密码 `VIEW_TOKEN`；未设置则任何访问域名的人都能查看实时状态（但仍无法篡改或删除节点）：
>
> ```sh
> npx wrangler secret put VIEW_TOKEN
> ```

### 3. 部署 Worker 与静态资源

```sh
npm run deploy
```

首次部署会自动创建 SQLite Durable Object (`MonitorHub`) 迁移 `v1` 并输出默认 Workers 地址（例如 `https://pulse-monitor.<subdomain>.workers.dev`）。

### 4. 绑定自定义域名（强烈推荐）

默认 `*.workers.dev` 在部分网络环境可能访问受限，建议在 Cloudflare 控制台绑定自有域名：

1. 进入 Cloudflare Dashboard → **Workers & Pages** → 点击 **`pulse-monitor`**。
2. 打开 **Settings（设置）** → **Domains & Routes（域与路由）** → 点击 **Add（添加）** → 选择 **Custom Domain（自定义域）**。
3. 输入你的域名（例如 `status.example.com`），确认添加后等待几秒自动签发 SSL 证书即可。
4. 如无需保留默认 `*.workers.dev` 入口，可在同页面停用 `workers.dev` 路由。

> **隐私提示**：如果你的仓库对外公开，请保持 `panel/wrangler.toml` 中不写入个人真实域名与账号 ID，仅通过 Cloudflare 控制台绑定自定义域。

验证面板是否正常运行：

```sh
curl -fsS https://status.example.com/api/health
# 预期返回: {"ok":true,"ts":...}
```

---

## 第二步：部署探针端（Linux / Alpine / 容器）

### 方式 A：通用一键部署脚本（推荐，支持 systemd / OpenRC / 容器）

项目提供 [`probe/install.sh`](probe/install.sh)，以 `root` 权限执行后会自动识别 `x86_64` / `aarch64` 架构、下载最新正式版静态二进制、自动停止旧版/残留探针进程，并按宿主机环境注册 **systemd**（Debian/Ubuntu/CentOS/Rocky/Alma）、**OpenRC**（Alpine Linux）或后台/前台守护进程（精简容器）：

```sh
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- \
  --url "https://status.example.com" \
  --token "<你的 INGEST_TOKEN>" \
  --name "node-01" \
  --group "default"
```

> 若目标机器无法直接访问 GitHub，可先手动下载二进制上传至服务器，再通过 `--local /path/to/pulse-probe` 离线完成服务安装。

如需自定义 Ping 目标或上报频率（默认已开启 `中国=101.6.15.130,香港=45.125.0.6,日本=150.65.7.130,美国=64.50.233.100,欧洲=145.220.21.40`）：

```sh
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- \
  --url "https://status.example.com" \
  --token "<你的 INGEST_TOKEN>" \
  --name "hk-edge-01" \
  --group "prod" \
  --interval 5 \
  --ping "中国=101.6.15.130,香港=45.125.0.6,日本=150.65.7.130"
```

查看日志与一键卸载：

```sh
# systemd 系统查看日志：
journalctl -u pulse-probe -f

# OpenRC / 容器查看日志：
tail -f /var/log/pulse-probe.log

# 停止服务并卸载探针：
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- --uninstall
```

---

### 方式 B：手动下载预编译静态二进制

仓库已通过 GitHub Actions 为 **x86_64 (`amd64`)** 与 **ARM64 (`arm64`)** 自动编译纯静态 `musl` 二进制并随正式版本（如 `v1.0.0`）发布至 [GitHub Releases](https://github.com/yvbai233/prts-beacon/releases)（其中 `/releases/latest/download/...` 始终重定向到最新正式版）：

| 架构 | 下载文件名 | 说明 |
| --- | --- | --- |
| `x86_64` / `amd64` | `pulse-probe-linux-amd64` | 适用于主流 x86 VPS、云服务器、x86 容器 |
| `aarch64` / `arm64` | `pulse-probe-linux-arm64` | 适用于 ARM VPS、Oracle ARM、树莓派等 |
| 校验文件 | `SHA256SUMS.txt` | 用于校验下载文件完整性 |

#### 1. 下载并校验二进制

```sh
# x86_64 示例（若为 ARM64 请把下面两处的 amd64 改为 arm64）
wget -O /usr/local/bin/pulse-probe \
  https://github.com/yvbai233/prts-beacon/releases/latest/download/pulse-probe-linux-amd64
chmod +x /usr/local/bin/pulse-probe

# （可选）核对 SHA-256 校验和
wget -qO- https://github.com/yvbai233/prts-beacon/releases/latest/download/SHA256SUMS.txt
sha256sum /usr/local/bin/pulse-probe
```

#### 2. 本地测试一帧 JSON 采集输出

```sh
/usr/local/bin/pulse-probe --print
```

如果输出包含 `cpu`、`mem`、`disk`、`net`、`tcp` 与 `pings` 字段的合法 JSON，说明系统指标与 ICMP `ping` 工作正常。

#### 3. 手动启动探针

推荐将 Token 写入独立权限文件（`--token-file`），避免命令行明文泄露到 `ps` 进程列表：

```sh
printf '%s\n' '<你的 INGEST_TOKEN>' > /etc/pulse-probe.token
chmod 600 /etc/pulse-probe.token

# 使用默认五地 Ping 目标启动
/usr/local/bin/pulse-probe \
  --url "https://status.example.com" \
  --token-file /etc/pulse-probe.token \
  --name "hk-edge-01" \
  --group "prod" \
  --interval 5
```

如需完全关闭延迟监控，传入 `--ping none` 即可。

---

### 方式 C：使用环境变量与 Alpine 轻量脚本部署

[`probe/install-alpine.sh`](probe/install-alpine.sh) 专为 Alpine OpenRC 与无 init 精简容器提供环境变量式安装（默认已指向 `yvbai233/prts-beacon`）：

```sh
wget -O install-alpine.sh \
  https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install-alpine.sh

PANEL_URL="https://status.example.com" \
  INGEST_TOKEN="<你的 INGEST_TOKEN>" \
  NODE_NAME="alpine-01" \
  NODE_GROUP="default" \
  sh ./install-alpine.sh
```

容器中使用 `FOREGROUND=1` 作为主进程前台运行：

```sh
FOREGROUND=1 PANEL_URL="https://status.example.com" \
  INGEST_TOKEN="<你的 INGEST_TOKEN>" NODE_NAME="pod-01" sh ./install-alpine.sh
```

---

### 方式 D：自行构建（GitHub Actions 或本地编译）

#### 使用 GitHub Actions 自动多架构发布

直接 Fork 本仓库，推送至 `main` / `master`（或 PR / 手动触发 [`.github/workflows/build-probe.yml`](.github/workflows/build-probe.yml)）即可自动完成全量编译与测试校验；推送以 `v` 开头的版本标签（例如 `git tag -a v1.0.0 -m "v1.0.0" && git push origin v1.0.0`）时会自动触发正式版 Release 发布：

1. 在 Ubuntu 上运行面板端 TypeScript 类型检查与单元测试。
2. 分别在 `ubuntu-24.04` (`x86_64`) 与 `ubuntu-24.04-arm` (`aarch64`) 上通过 `rust:1-alpine` 容器构建纯静态 `musl` 二进制，执行 `readelf -l` 验证无 `INTERP` 动态依赖，并冒烟测试 `--version` 与 `--print`。
3. 在 `v*` 版本标签触发时生成 `SHA256SUMS.txt` 并自动创建对应版本的正式 GitHub Release（设为 Latest Release）。

#### 在 Alpine Linux 本地手动编译

```sh
apk add --no-cache rust cargo build-base
cd probe
ARCH=$(uname -m)
RUSTFLAGS="-C target-feature=+crt-static" \
  cargo build --release --target "${ARCH}-unknown-linux-musl"
install -m 755 "target/${ARCH}-unknown-linux-musl/release/pulse-probe" /usr/local/bin/pulse-probe
```

> **提示**：必须传入明确的 `--target <triple>`（如 `x86_64-unknown-linux-musl`），避免 `RUSTFLAGS="-C target-feature=+crt-static"` 导致 proc-macro 编译异常。

---

## 延迟监控（标准 ICMP `ping`）与容器权限说明

- **命令兼容性**：探针调用系统 `ping` 命令执行 `-c 1 -W <整秒数>`（IPv6 目标自动附加 `-6`），同时支持 Alpine BusyBox `ping` 与 Debian/Ubuntu `iputils-ping`，强制 `LC_ALL=C` 解析响应毫秒数。
- **超时换算**：`--ping-timeout <MS>`（`200`–`5000`，默认 `2000`）会向上取整为秒传给 BusyBox `ping -W`（因为 BusyBox `ping -W` 不接受小数秒），同时设有内部看门狗超时防止 DNS 阻塞或僵尸进程。
- **无特权容器无法 Ping 的排查**：若容器内 `/usr/local/bin/pulse-probe --print` 中 `rtt_ms` 全为 `null`，请先手动执行：
  ```sh
  ping -c 1 -W 2 1.1.1.1
  ```
  如果系统报错 `ping: permission denied (are you root?)` 或 `Lacking privilege for icmp socket`，说明容器宿主机禁止非特权用户创建 ICMP socket：
  - 在启动容器时授予 `--cap-add=NET_RAW` 或允许 unprivileged ping（宿主机 `sysctl net.ipv4.ping_group_range="0 2147483647"`）；
  - 或在容器内为 `/bin/ping` 保留相应能力/setuid 权限；
  - 若目标环境彻底禁用 ICMP，可传入 `--ping none` 关闭延迟探测。
- **监控宿主机还是容器自身**：
  - 直接运行在容器中且宿主机启用了 cgroup v2 限额时，探针会自动汇报容器自身限额的 CPU 与内存。
  - 如需在容器中监控整台宿主机，请只读挂载宿主机 `/proc` 与根目录 `/` 并设置 `HOST_PROC=/host/proc`、`HOST_ROOTFS=/host`、`HOST_OS_RELEASE=/host/etc/os-release`。

---

## 自动更新（探针端 & 面板端）

### 1. 探针端后台自动更新与热重启（默认开启）

`pulse-probe v1.1.0+` 内置纯 Rust TLS 自更新模块（不依赖外部 CLI 工具）：

- **定期检查 + 防惊群随机抖动**：后台线程默认在启动 `60–120` 秒后以及每 `6` 小时（`--update-interval` 可调，`300`–`604800` 秒）检查一次 `https://github.com/<repo>/releases/latest` 的 `302` 跳转标签。
- **安全校验与零停机热替换**：
  1. 发现更高的正式 SemVer 版本（自动忽略预发布后缀）后，拉取同版本 `SHA256SUMS.txt` 并严格核对下载字节流的 **SHA-256** 与 Linux ELF 魔数；
  2. 对临时文件执行 `--version` 冒烟测试确保可正常启动；
  3. 原子重命名替换自身二进制文件，并调用 `execv` 原地替换进程映像，在 **systemd**、**OpenRC** 与容器 **PID 1** 下均**保持同一 PID 无缝升级**。
- **单次手动更新 / 关闭自动更新**：
  - 立即手动自更新一次：`/usr/local/bin/pulse-probe --self-update`
  - 关闭自动更新：运行或安装时传入 `--no-auto-update`（或设置环境变量 `AUTO_UPDATE=false`）
- **面板一键推送全集群立即更新**：点击面板右上角版本按钮打开 **系统与探针自动更新中心**，输入 `INGEST_TOKEN` 点击 **推送探针立即更新**；探针在下一帧 `/api/ingest` 响应（通常 ≤ 5 秒）中收到更新信号后即刻执行检查与热重启。

### 2. 面板端自动部署与浏览器自动重载

- **浏览器无感自动重载**：仪表盘在建连（WebSocket `snapshot` 或 `/api/nodes`）时会校验后端 `panel_version`，一旦 Cloudflare Workers 发布了新版后端，已打开终端的浏览器标签页将在 1.5 秒后自动提示并刷新到新版界面。
- **GitHub Actions 自动部署 Cloudflare Workers（推荐）**：
  1. 在 GitHub 仓库进入 **Settings → Secrets and variables → Actions**，添加以下两个 Secrets：
     - `CLOUDFLARE_API_TOKEN`：拥有 `Workers Scripts: Edit`、`Account Settings: Read`、`Workers Routes: Edit`（如有自定义域路由）权限的 Cloudflare API Token。
     - `CLOUDFLARE_ACCOUNT_ID`：你的 Cloudflare 账号 ID（Dashboard 右侧栏可复制）。
  2. 此后每次推送新版本标签（例如 `v1.2.0`）或在 Actions 页面手动运行 [`.github/workflows/deploy-panel.yml`](.github/workflows/deploy-panel.yml) 时，会自动通过 `tsc --noEmit`、`npm test` 并执行 `npx wrangler deploy --keep-vars` 将更新发布到线上（未配置上述 Secrets 时该步骤会自动跳过，不影响其它 CI 检查）。
- **（可选）从面板 UI 直接一键触发云端部署**：若希望直接在面板里点击 **触发面板自动部署**，请在 Worker Secrets 额外配置拥有 Actions 写权限的 GitHub Token：
  ```sh
  npx wrangler secret put GITHUB_DEPLOY_TOKEN
  ```
  > 若从自行 Fork 的仓库部署，请同步设置 `UPDATE_REPO`（以及可选的 `GITHUB_DEPLOY_REPO`）环境变量为你的 `<owner>/<repo>`。

---

## 完整配置参数速查表

命令行参数优先级高于环境变量：

| CLI 参数 | 环境变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `-u, --url <URL>` | `PANEL_URL` | 是* | — | 面板基础地址（`https://` 或 `http://`；`--print` 时可省略） |
| `-t, --token <TOKEN>` | `INGEST_TOKEN` | 是* | — | 上报与删节点 Bearer 密钥（或用 `--token-file`） |
| `--token-file <PATH>` | `INGEST_TOKEN_FILE` | 否 | — | 从文件读取 `INGEST_TOKEN`（权限建议 `600`） |
| `--id <ID>` | `NODE_ID` | 否 | 清洗后的主机名 | 节点唯一标识（正则 `[A-Za-z0-9][A-Za-z0-9._-]{0,63}`） |
| `-n, --name <NAME>` | `NODE_NAME` | 否 | `NODE_ID` | 面板展示名称（最多 64 字符） |
| `-g, --group <GROUP>` | `NODE_GROUP` | 否 | `"default"` | 分组标签（最多 32 字符） |
| `-i, --interval <SECS>` | `REPORT_INTERVAL_SECS` | 否 | `5` | 上报间隔秒数（`1`–`60`） |
| `-p, --ping <TARGETS>` | `PING_TARGETS` | 否 | `中国=101.6.15.130,香港=45.125.0.6,日本=150.65.7.130,美国=64.50.233.100,欧洲=145.220.21.40` | 逗号分隔的 ICMP `ping` 目标（`标签=主机` 或 `主机`，最多 `6` 个；传 `none`/`off` 关闭） |
| `--ping-timeout <MS>` | `PING_TIMEOUT_MS` | 否 | `2000` | 单次 Ping 超时毫秒数（`200`–`5000`，传给 `-W` 时向上取整秒） |
| `--auto-update` / `--no-auto-update` | `AUTO_UPDATE` | 否 | `true` | 开启或关闭后台自动检测与无缝自更新 |
| `--update-interval <SECS>` | `AUTO_UPDATE_INTERVAL_SECS` | 否 | `21600` | 后台自动检测更新周期秒数（`300`–`604800`，默认 6 小时） |
| `--update-repo <OWNER/REPO>` | `UPDATE_REPO` | 否 | `yvbai233/prts-beacon` | 自更新检查所用的 GitHub 仓库 |
| `--self-update` | — | 否 | `false` | 立即检查并更新当前二进制一次后退出 |
| `--once` | — | 否 | `false` | 上报一次后立即退出（用于测试连通性与鉴权） |
| `--print` | — | 否 | `false` | 仅在终端打印一帧 JSON 并退出，不发起 HTTP 上报 |
| `-V, --version` | — | 否 | — | 显示探针版本号并退出 |
| `-h, --help` | — | 否 | — | 显示帮助信息并退出 |
| — | `HOST_PROC` | 否 | `"/proc"` | `/proc` 挂载路径 |
| — | `HOST_ROOTFS` | 否 | `"/"` | 用于 `statvfs` 磁盘统计与系统识别的根路径 |
| — | `HOST_OS_RELEASE` | 否 | 自动探测 | 显式指定 `os-release` 文件路径 |
| — | `NET_IGNORE` | 否 | `lo,docker,veth,br-,cni,podman,flannel,cali,tunl` | 网卡流量统计时忽略的接口名前缀（逗号分隔） |

---

## API 接口与日常运维

### 面板 API 端点

| 方法与路径 | 鉴权方式 | 说明 |
| --- | --- | --- |
| `GET /api/health` | 无 | 健康检查，返回 `{ ok: true, version, ts }` |
| `GET /api/nodes` | 若设 `VIEW_TOKEN` 则需 `Authorization: Bearer` | 获取全部节点最新状态、60 点历史数据、`panel_version` 与更新轮次 |
| `GET /api/ws` | 若设 `VIEW_TOKEN` 则需 Bearer 或子协议传递；禁止跨站 Origin | 实时推送初始快照及 5s 增量状态 |
| `GET /api/update/status` | 若设 `VIEW_TOKEN` 则需 `Authorization: Bearer` | 查询 GitHub 最新正式版与面板对比（30 分钟缓存，`?refresh=1` 强制刷新） |
| `POST /api/update/probes` | 必须 `Authorization: Bearer <INGEST_TOKEN>` | 递增 DO `probe_update_epoch`，通知在线探针在下次上报后立即自更新 |
| `POST /api/update/panel` | 必须 `Authorization: Bearer <INGEST_TOKEN>` | 当已设 `GITHUB_DEPLOY_TOKEN` 时触发 GitHub Actions `deploy-panel.yml` 自动部署 |
| `POST /api/ingest` | 必须 `Authorization: Bearer <INGEST_TOKEN>` | 接收探针遥测 JSON（单次上限 `16 KiB`），并在开启更新推送时返回 `update_epoch` |
| `DELETE /api/nodes/:id` | 必须 `Authorization: Bearer <INGEST_TOKEN>` | 永久删除指定节点及其历史记录 |

### 常见运维问题

- **节点显示「离线」**：浏览器端判定最后上报时间超过 **20 秒** 显示离线。点击离线节点进入「节点详细档案」，点击右上角 **移除节点** 并输入 `INGEST_TOKEN` 即可从 SQLite 中清理。
- **探针日志出现 `HTTP 401`**：检查探针 `--token` / `--token-file` 是否与 Cloudflare Worker Secrets 中配置的 `INGEST_TOKEN` 一致（注意尾部不要有多余换行或引号）。
- **启用了 `VIEW_TOKEN` 后页面不显示数据**：页面上方会自动弹出 `[AUTH_REQUIRED]` 认证栏，输入 `VIEW_TOKEN` 解锁即可，令牌仅保存在当前浏览器 `localStorage`。
- **更新探针版本**：`v1.1.0+` 已内置自动更新，通常无需人工干预；若需将 `v1.0.0` 旧版节点升级为自动更新版本，仅需重新执行一次方式 A 的 `probe/install.sh` 一键命令即可就地升级并接管后续自动更新。

---

## 本地开发、更新日志与开源协议

面板端常用开发与校验指令：

```sh
cd panel
npm run dev        # 启动本地 Wrangler 开发调试环境
npm run typecheck  # 运行 TypeScript 类型检查 (tsc --noEmit)
npm test           # 运行 Payload 校验与工具函数单元测试 (node --test)
```

版本变更记录见 [`CHANGELOG.md`](CHANGELOG.md)。本项目基于 **[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)** 开源：允许自由使用、修改与分发；若将修改版本部署为网络服务对外提供使用，需以相同协议开源对应的后端与前端完整源代码。
