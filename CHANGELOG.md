# 更新日志 (Changelog)

本项目遵循 [语义化版本规范 (SemVer)](https://semver.org/lang/zh-CN/)。

## [v1.0.0] - 2026-12-08

PRTS Beacon 首个正式稳定版发布。

### 探针端 (`probe/`)
- **纯静态 musl Rust 实现 (`v1.0.0`)**：零 Tokio / serde 运行时依赖，手写零分配 JSON 序列化器，`x86_64` 与 `aarch64` 二进制体积分别仅约 `1.8 MB` / `1.5 MB`，常驻内存仅约 `2–4 MB`。
- **容器与宿主机自适应采集**：自动读取 **cgroup v2**（`memory.max`、`memory.current`、`cpu.max`、`cpu.stat`）汇报真实容器配额与占用，也支持通过环境变量挂载宿主机 `/proc` 与 `/` 进行全局监控。
- **标准 ICMP `ping` 并发延迟与丢包监控**：默认并发检测 **中国 (`101.6.15.130`)、香港 (`45.125.0.6`)、日本 (`150.65.7.130`)、美国 (`64.50.233.100`)、欧洲 (`145.220.21.40`)** 五地节点，兼容 Alpine BusyBox `ping` 与 Debian/Ubuntu `iputils-ping`，基于独立后台线程与最近 20 次滑动窗口实时计算丢包率。
- **通用一键部署与容器脚本**：提供 [`probe/install.sh`](probe/install.sh) 与 [`probe/install-alpine.sh`](probe/install-alpine.sh)，支持 `systemd`、Alpine `OpenRC` 与无 init 容器环境，支持 `--local` 离线部署、`--uninstall` 清理卸载，安装与升级前自动停止旧版/残留进程。

### 面板端 (`panel/`)
- **Cloudflare Workers Free Plan 友好架构**：基于 Workers Static Assets、单一 SQLite Durable Object (`MonitorHub`) 与 WebSocket Hibernation API 构建，最多支持 `256` 台节点、每台保留最近 `60` 点实时趋势（含各区域 Ping 走势）。
- **PRTS 战术工业风交互终端**：支持分组筛选、节点详情抽屉、多区域延迟折线对比、离线断线高亮，以及无节点接入时的快速一键部署命令生成。
- **安全与鉴权机制**：采用恒定时间 `timingSafeEqual` 验证 `INGEST_TOKEN` Bearer 密钥，支持可选只读 `VIEW_TOKEN` 全站访问限制，并在静态响应中强制附带严格 `CSP`、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY` 与 `Referrer-Policy: no-referrer`。

### CI / CD (`.github/workflows/build-probe.yml`)
- **全自动多架构发布流水线**：在 Ubuntu 24.04 (`x86_64` 与 `arm64`) 上运行面板端 TypeScript 类型检查与单元测试，并在 `rust:1-alpine` 容器内构建纯静态 `musl` 二进制，执行 `readelf -l` 确认无动态链接段、完成 `--version` / `--print` 冒烟测试后生成 `SHA256SUMS.txt` 并自动发布至 `v*` 正式 Release。
