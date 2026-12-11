# 更新日志 (Changelog)

本项目遵循 [语义化版本规范 (SemVer)](https://semver.org/lang/zh-CN/)。

## [v3.0.0] - 2026-12-11

面向桌面端、平板端与移动端的 **iOS 级流畅度重构与暗色主题全面直角化** 大版本：彻底移除暗色主题斜边与警戒条纹、重构两端浮层抽屉与原生手势物理手感、治理渲染抖动并引入 Apple 股票式走势图交互与分层高刷性能优化。

### 暗色主题全面直角化 (`0px`) 与控件规整 (`panel/public/styles.css`, `index.html`)
- **全面移除 5 处 `clip-path` 斜边**：将暗色主题中的常规按钮（`.btn`）、危险删除确认按钮（`.btn-crisis`）、分组筛选标签（`.group-tab`）、连接状态徽章（`.ws-pill`）与节点分组标签（`.group-tag`）统一改为 `0px` 锐利直角长方形；同时移除删除确认按钮斜向警戒条纹，改为简洁纯危机红直角样式；精密白昼主题保持柔和圆角。
- **消除纯白点击闪烁与高度错位**：移除暗色按钮点击态刺眼纯白反色与悬停浮起过冲，改用临界阻尼按压缩放（`scale(0.97)`）与清晰轮廓反馈；对齐访问令牌按钮（`#token-btn`）与中屏时钟高度，并清理危险按钮/更新提醒按钮悬停内边框残留；全面补齐链接、输入框、标签与背景遮罩的点击高亮消除。

### 桌面端、平板端与工具面板流畅浮层体系 (`panel/public/index.html`, `styles.css`, `app.js`, `i18n.js`)
- **桌面与平板右侧浮层抽屉 (`> 720px`)**：节点详情档案改为视口右侧固定浮层抽屉（最大 `520px` 宽、独立固定头部与内滚容器、纯 GPU 弹簧滑入滑出、柔光遮罩与细节边框阴影），彻底消除打开/关闭时的主列表挤压重排与 `1280–1440px` 横向滚动条问题，并统一桌面与平板交互体验；支持 `↑` / `↓` 与 `‹` / `›` 节点原地切换、`Esc` 与遮罩点击关闭及焦点恢复。
- **工具面板升级为浮层模态 / 贴底抽屉**：接入探针（`#deploy-panel`）与系统自动更新中心（`#update-panel`）在桌面端表现为居中纯 GPU 弹窗、移动端自动化身为贴底物理手势抽屉，彻底告别页内折叠推挤列表的垂直跳动；保留互斥切换、遮罩 / `Esc` / 返回键关闭及嵌套表单条件展开。
- **平板汇总栅格对齐**：修复 `721px–1160px` 视口下 5 格汇总栏第 6 格留白空洞，总流量格自动跨列齐平。

### 移动端首屏精简与原生 iOS 物理底部抽屉 (`panel/public/styles.css`, `app.js`, `index.html`)
- **首屏大幅紧凑直出节点卡片**：重新规整移动端（`≤ 720px`）顶栏（超窄屏自动收起图标文字标签与多余装饰）与 `2×2 + 1` 高密度 KPI 汇总条、收紧卡片与表头间距，显著释放垂直空间使首屏即可直接呈现节点卡片；完善四向 `safe-area-inset-*` 适配与舒适触控热区。
- **彻底重构 iOS 物理底部抽屉**：
  - 采用固定不滚动头部（`#insp-chrome` / `.tool-sheet-chrome`，`touch-action: none`）+ 独立滚动内容区结构，修复滚动 `> 2px` 后吸顶拖曳手柄失效的核心缺陷；
  - 拖拽途中暂缓详单 DOM 重写避免拆离触摸目标导致半空冻结，并补齐 `window` 级结束兜底、预缓存高度消除 120Hz `touchmove` 布局读取；
  - 支持滚回顶部连续接力下拉关闭、上拉橡皮筋阻力、解除 420px 拖拽封顶与 8px 跳变、基于滑动时间窗瞬时速度与方向的惯性抛关（按剩余距离匹配脱手收尾时长）、无过冲的 `--ease-spring` 取消回弹、底层主容器景深微缩放（`scale(0.955)` 随拖拽平滑插值），以及可靠的底层滚锁与遮罩防滚动穿透。

### 分段弹簧滑块、交互式走势图与渲染性能治理 (`panel/public/app.js`, `styles.css`)
- **真实分段弹簧滑块**：为主题切换、走势区间（`5m / 1h / 6h / 24h`）与分组筛选加入实体 `seg-thumb` 滑块，自动响应语言文本变更、存储同步、系统主题切换与视口变化；移动端分组栏增加横向溢出边缘渐隐与点选自动居中。
- **走势图去拉伸 + 十字准星读数气泡**：移除 `preserveAspectRatio="none"`，依据容器实际宽度动态更新 `viewBox` 保持文本与方点标记比例不失真；区间数据到达后播放柔和切换过渡；新增桌面端鼠标悬停与移动端横向划动/轻按锁定的 Apple 股票式三图联动十字准星与精确数值气泡（支持实时采样点随动刷新，不与抽屉垂直关闭手势冲突）。
- **底层渲染与高刷纹理优化**：WebSocket 高频快照与更新帧合并至下一 `requestAnimationFrame` 统一提交；彻底消除切分组时的 `O(N)` 逐行同步强制回流与搜索输入未合帧卡顿；为详单规格与 SVG 图层加入脏检查缓存；页面隐藏时暂停定时器刷新、窄屏跳过隐藏时钟更新；补齐桌面端节点行 `tabIndex = 0`、键盘回车/空格打开与滚动安全的移动端卡片按压态；移动端（`≤ 720px`）关闭高耗能 SVG 噪点滤镜与扫描线纹理（桌面端通过 `contain: strict` 隔离），字体栈优先对接系统原生字体并配备细滚动条。

---

## [v2.2.0] - 2026-12-10

为节点详情档案的三张实时走势图新增 **5 分钟 / 1 小时 / 6 小时 / 24 小时** 时间区间选择、基于 Durable Object SQLite 1 分钟聚合桶的 24 小时历史持久化，以及右上角分色真实峰值读数展示。

### 节点详情走势图时间区间选择 (`5分钟 / 1小时 / 6小时 / 24小时`)
- **低写入 Durable Object SQLite 1 分钟聚合持久化 (`panel/src/hub.ts`, `types.ts`, `index.ts`)**：
  - 在 `MonitorHub` DO 中以全增量方式新增 `history_buckets` 1 分钟聚合桶表与时间索引（不改动原有 `nodes`/`meta` 表结构，线上历史数据零损耗），每台探针每分钟跨界时仅写入 1 行 SQLite（保持 24 小时 + 5 分钟冗余滚动窗口并每 30 分钟惰性清理过期桶，节点删除或容量淘汰时同步清理）；
  - 新增鉴权端点 `GET /api/nodes/:id/history?range=5m|1h|6h|24h`（`6h` 降采样至 5 分钟粒度、`24h` 降采样至 15 分钟粒度并合并当前活动分钟累加器与实时 60 点缓冲），内置旧 DO 实例滚动升级期间的 `503 DO_UPGRADING` 兜底提示与前端 30 秒区间缓存（及失败/鉴权守卫）。
- **四档区间切换条与多语言主题适配 (`panel/public/index.html`, `styles.css`, `i18n.js`, `app.js`)**：
  - 节点详情档案图表网格上方新增时间区间切换栏，完整适配 PRTS 暗夜 / 精密白昼双主题、移动端 `≤ 720px` 触控热区、切换微动效及简中 / 繁中 / 英 / 日四语本地化。

### 图表真峰值展示与纵轴刻度优化 (`panel/public/app.js`, `src/types.ts`, `src/hub.ts`)
- **清理易歧义 `MAX //` 前缀**：三张走势图左上角不再拼接 `MAX //`，改为弱化色标显示纯纵轴上界刻度（如 `100%`、`16.2 KiB/s`、`470 ms`），明确区分坐标轴量程与业务峰值；
- **新增分色真实峰值读数**：三张走势图右上角分别按指标线对应配色实时展示当前选定窗口内的真实峰值——CPU 与内存 `峰值 CPU XX.X% · MEM YY.Y%`、网络吞吐 `峰值 ↓ X · ↑ Y`、网络延迟按对应目标线路配色显示 `峰值 <线路> XXms`（无有效测速时显示 `--`）；
- **聚合桶保留 5 秒级真峰值**：1 分钟 SQLite 桶与 5 分钟 / 15 分钟降采样点均同步记录并透传原始 5 秒采样周期最高值（`cpu_max`、`mem_max`、`rx_max`、`tx_max`、`pings_max`），确保 `1h` / `6h` / `24h` 长区间不会因均值平滑而丢失瞬时尖峰。

---

## [v2.1.1] - 2026-12-10

根治探针在长连接静默丢包场景下的主上报线程永久假死问题，修复国内加速镜像版本检查频发 `403` 限流、加固 `execv` 热重启与 systemd 内存限制，并清理面板冗余的固定轮询间隔角标。

### 探针端稳定性与自更新加固 (`probe/`)
- **根治 `ureq` Keep-Alive 连接池超时丢失导致的永久假死 (`probe/src/main.rs` & `updater.rs`)**：
  - 为主上报 `ureq::Agent` 增加全局 `.timeout(15s)`，确保复用池化 Keep-Alive 连接时 `DeadlineStream` 在读取响应头前始终重设 `SO_RCVTIMEO` / `SO_SNDTIMEO`，并在连续 2 次传输失败时重建 `Agent` 清空异常连接池；
  - 为自更新模块全部 5 个 `ureq::Agent` 统一补充全局 `.timeout(...)` 并禁用连接池复用（`.max_idle_connections(0)`），彻底杜绝自更新请求卡死。
- **新增进程内主循环卡死看门狗 (`probe/src/main.rs`)**：新增独立轻量 `watchdog` 线程持续监测主上报循环单调进度，若因 DNS 解析阻塞或其他极端网络/内核异常导致主循环超过 120 秒无推进，自动打印致命日志并以状态码 `1` 退出交由 systemd/容器服务管理器立即拉起。
- **修复国内镜像版本检查频发 `403` 限流 (`probe/src/updater.rs`)**：为镜像源优先接入无 API 速率限制的 `/releases.atom` Atom Feed 解析（仅扫描 `<entry>` 元数据并按严格 SemVer 取最高稳定版），`gh-proxy.com` / `edgeone.gh-proxy.org` / `gh-proxy.org` 无需再回退至共享 IP 易触发 403 的 `api.github.com`，并保留 302 与 API 多级兜底。
- **加固热重启与安装校验 (`probe/src/main.rs`, `ping.rs`, `updater.rs`, `install.sh`)**：
  - `execv` 热重启前限时等待 `PingMonitor` 与 `updater` 后台线程优雅退出并刷新输出缓冲；若 `execv` 瞬时失败则退避重试一次，仍失败时以退出码 `1` 退出（不再以 `0` 静默终止）；
  - 下载阶段新增 ELF64 小端与架构 `e_machine`（`x86_64` / `aarch64`）校验，`--version` 冒烟测试升级为严格比对 `pulse-probe <目标版本>`；
  - systemd 服务单元 `MemoryMax=32M` 放宽为 `MemoryHigh=48M` + `MemoryMax=64M`，避免 Debian 13 cgroup v2 下 5 路并发 `iputils-ping` 叠加 TLS 自更新触发 OOM。

### 面板端细节清理 (`panel/public/index.html`)
- 移除节点状态总览标题栏右上角写死的 `POLL_INTERVAL: 5S` 角标（避免与用户自定义探针上报间隔不一致）。

---

## [v2.1.0] - 2026-12-10

为 PRTS Beacon 网页监控面板全面引入现代丝滑的原生手感过渡动画体系（250–350ms 轻弹性缓动，贴近 iOS / macOS 交互质感），完整兼容桌面端与移动端、PRTS 暗夜与精密白昼双主题及 `prefers-reduced-motion: reduce` 无障碍降级；同步修复移动端顶部汇总栏大数值被省略截断的问题。

### 面板与抽屉双向开合过渡 (`panel/public/app.js` & `styles.css`)
- **可折叠面板双向平滑开合**：接入探针命令生成器（含自定义 Ping 与国内加速镜像条件子区域）、系统自动更新中心、节点删除确认区与授权/热重载/配置横幅在展开与收起两个方向均具备基于实测高度的平滑弹性过渡，支持互斥切换与中途打断反向无缝衔接。
- **节点详情档案双向动效**：桌面端从右侧平滑滑入与滑出，切换节点时呈现柔和内容淡入切换；移动端（`≤ 720px`）底部抽屉与背景遮罩在打开、按钮关闭、点击遮罩、下拉手势关闭及系统返回键关闭时均具备完整进出场动画、拉拽手柄伸缩与轻弹性回弹手感。

### 实时数据、列表与语言切换过渡 (`panel/public/app.js` & `styles.css`)
- **零重排 GPU 进度条缓动**：重构节点行渲染为原地引用更新（不再在 5 秒刷新时重写整格 DOM），CPU / 内存 / 磁盘进度条改用 `transform: scaleX(...)` 结合告警色过渡平滑变化，5 秒高频刷新无重排闪烁。
- **状态灯柔和呼吸与列表轻级联入场**：在线状态棱形灯与连接状态徽标呈现克制的呼吸光晕（兼容暗夜/白昼双主题）；首屏注水、分组切换与检索恢复时节点行/卡片轻盈级联入场；切换界面语言时呈现微淡入过渡。

### 主题切换圆形扩散与优雅降级 (`panel/public/app.js` & `styles.css`)
- **View Transitions API 圆形扩散切换**：点击顶栏主题按钮切换 PRTS 暗夜 ↔ 精密白昼时，以点击按钮位置为圆心向外圆形扩散揭幕目标主题，内置连点抢占防竞态守卫（`skipTransition()` + 令牌隔离）与防卡死超时清理，系统明暗跟随切换同样平滑过渡。
- **自动降级与首屏零闪烁**：不支持 View Transitions API 的浏览器自动回退为 260ms 平滑色彩淡变；页面首屏加载仍保持 `<head>` 同步无闪烁应用；系统开启 `prefers-reduced-motion: reduce` 时彻底关闭全部位移、扩散与循环呼吸动画。

### 交互微反馈与移动端汇总排版修复 (`panel/public/styles.css` & `app.js`)
- 按钮、分组标签、主题/语言控件与移动端节点卡片增加按压缩放与悬浮反馈；复制命令按钮支持成功弹跳 / 失败轻抖反馈，删除确认错误提示支持轻抖警示，输入框与下拉框聚焦态呈现平滑边框与角标微动效。
- 取消顶部汇总栏数值省略截断，移动端将集群内存占用与实时网络吞吐行调整为整行展示，并在数值与单位间使用不换行空格保持清晰排版。

---

## [v2.0.0] - 2026-12-10

全面重构面板交互与移动端体验：引入本地记忆三态主题与五态语言切换、WebSocket 无感轮询降级机制、全语言统一 Ping 地区缩写，以及专为触屏打造的移动端卡片列表与上滑抽屉式节点档案。

### 移动端操作逻辑全面重构 (`panel/public/`)
- **零横向滚动卡片矩阵（`≤ 720px`）**：窄屏自动隐藏 7 列宽表头并将每个节点重排为 2 列紧凑卡片（节点标识 + `›` 引导图标、CPU / 内存、磁盘 / 负载与运行、网络与总流量、5 地 Ping 芯片），自带四语言字段微标签（`data-label`）并保留原有 `tr._cellCache` 零闪烁更新机制与暗夜/白昼双主题选中高亮。
- **原生感底部上滑抽屉式节点档案**：手机端点击节点立即弹出 `90dvh` 上滑抽屉（背景遮罩、防底层穿透滚动、顶部吸顶拖曳手柄与 `safe-area-inset-bottom` 安全区适配），支持点击关闭、点击遮罩、下拉手势跟手关闭与手机系统返回键 / 侧滑返回（`history.pushState` + `popstate` 含防误关并发守卫）；平板端点击节点自动平滑滚动定位至档案区，全局支持 `Escape` 逐级关闭。
- **触控与表单体验优化**：分组筛选栏在移动端切换为单行横滑轨道；全站交互元素启用 `touch-action: manipulation` 与 34–40px 拇指热区；移动端 `<input>` / `<select>` 字号统一 `16px` 杜绝 iOS Safari 自动放大；「+ 接入探针」与「自动更新中心」改为互斥展开并自动滚动定位。

### 顶栏本地主题 / 语言切换（默认跟随系统，零 Worker SSR 消耗）
- **三态主题切换（`自动` / `暗夜` / `白昼`）+ 五态语言切换（`跟随系统` / `简体中文` / `繁體中文` / `English` / `日本語`）**：默认均跟随设备设置（`prefers-color-scheme` 与 `navigator.languages`），手动切换通过浏览器 `localStorage` 本地记忆并在 `<head>` 同步零闪烁生效，支持系统切换实时联动与同浏览器跨标签页 `storage` 同步（且在 `localStorage` 受限环境下仍保持会话内正常切换）。
- **「跟随系统」选项原生语种展示**：语言下拉菜单首项始终按浏览器自身语言显示（不随手动切换的界面语言翻译），避免误切陌生语言后找不到回退入口。
- **默认 5 地 Ping 标签统一缩写**：全部四种语言下的默认 5 地 Ping 芯片、悬浮提示、趋势图图例、节点档案规格与部署生成器选项统一映射为 `CN / HK / JP / US / EU`，同时完整保留用户自定义 Ping 名称与历史曲线兼容。

### WebSocket 稳定性与无感 HTTP 轮询降级 (`panel/public/app.js` & `src/index.ts`)
- **消除公开面板多余子协议与状态灯抖动**：未配置 `VIEW_TOKEN` 时不再发送 `Sec-WebSocket-Protocol: pulse-v1`（规避部分代理/网关剥离响应头导致连接闪断）；`Origin` 校验改为大小写无关比对。
- **健康轮询降级与静默恢复**：新增 8 秒握手看门狗；若 WS 连续 2 次不可用但 `GET /api/nodes` 正常，自动切入 5 秒 HTTP 轮询（带 `pollInFlight` 防并发锁），状态灯显示健康态 **`轮询同步 // POLL`** 消除红黄反复闪烁，并每 60 秒在后台静默探测 WS，恢复后无缝切回 **`实时连接 // LIVE`**。

---

## [v1.3.2] - 2026-12-10

面板端升级为四语言自动适配与设备明暗自动主题、彻底清除旧云端主题同步冗余代码、修复面板更新版本号提示异常，并新增繁体中文文档与通用化项目定位描述。

### 四语言界面与文档体系 (`panel/public/i18n.js` & `README*.md`)
- **自动跟随设备语言的四语面板（简中 / 繁中 / 英 / 日）**：新增独立 `panel/public/i18n.js` 字典模块（完整覆盖全部静态页面文案、占位符、`aria-label`、动态表格、节点档案、更新中心与接入命令生成器），依据 BCP 47 优先级自动解析 `navigator.languages`（支持 `zh-CN`/`zh-TW`/`en`/`ja`，未支持语种默认回退 `en`），并监听 `languagechange` 事件实时重绘；同步在 `styles.css` 中补全繁中/日文/英文字体回退栈。
- **新增繁体中文文档与通用化描述**：新增 [README.zh-TW.md](README.zh-TW.md)，并统一更新中/繁/英/日四份 README 及前端空状态文案，明确体现项目作为跨发行版通用 Linux 服务器与容器监控套件的定位。

### 主题自动跟随设备设置与冗余清理 (`panel/`)
- **原生 `prefers-color-scheme` 零闪烁自适应双主题**：将 `styles.css` 中的精密白昼主题迁移至 `@media (prefers-color-scheme: light)`，并在 `index.html` 中使用双 `<meta name="theme-color" media="...">` 自动适配暗/浅色状态栏；无需 Cookie、`localStorage` 或任何服务端请求。
- **全面清除旧手动主题切换与云端同步逻辑**：移除 `GET/PUT/POST /api/theme` 接口、Worker 首页 `HTMLRewriter` SSR 拦截、Durable Object `ui_theme` 读写与 WebSocket `theme` 广播，以及前端 `#theme-switch` / `#theme-banner` 控件与相关样式；`panel/wrangler.toml` 的 `run_worker_first` 恢复为 `["/api/*"]`，首页与全部前端资源完全回归 Static Assets CDN 零额度直出（不触碰线上 DO SQLite 表结构与历史节点数据）。

### 面板热重载与版本徽标修复 (`panel/public/app.js`)
- 严格校验仅当后端版本号大于前端 `APP_VERSION` 时才弹出热重载横幅与自动刷新，修复 Durable Object 滚动切换窗口期把旧版本号误报为新版的问题；同步通过 `/api/health` 与 `/api/update/status` 捕获新版提示，并在仅探针待升级时展示本地化的探针可更新徽标而非 `vX.Y.Z -> vX.Y.Z`。

---

## [v1.3.1] - 2026-12-09

修复中国大陆加速镜像源列表与面板所选镜像未同步透传给安装脚本的问题。

- **移除失效镜像 `ghfast.top`**：从 `probe/install.sh`、`probe/install-alpine.sh`、`probe/src/updater.rs`、面板命令生成器及三语文档中全面移除 `ghfast.top`，默认内置镜像池调整为 `gh-proxy.com`、`edgeone.gh-proxy.org`、`gh-proxy.org`、`wget.la`。
- **面板所选镜像全链路同步与回退**：在网页端「+ 接入探针」勾选中国大陆加速并选择内置镜像源时，生成的命令同步附带 `--cn --gh-proxy "<所选镜像>"`；安装脚本与探针 Rust 自更新模块将 `--gh-proxy` 指定的镜像置顶为第一优先源，并在失败时自动去重回退至其余内置镜像与直连 GitHub。

---

## [v1.3.0] - 2026-12-09

引入双主题云端同步、三语文档体系以及面向中国大陆网络环境的探针全链路 GitHub 加速回退机制。

### 中国大陆地区判定与全链路 GitHub 加速回退 (`probe/` & `panel/`)
- **探针安装脚本自动加速 (`probe/install.sh` & `probe/install-alpine.sh`)**：
  - 下载二进制前自动执行五级轻量地区判定（Cloudflare CN → Cloudflare Global → `ipinfo.io` → `qualcomm.cn` → `myip.ipip.net`，显式排除港澳台误判）；检测到中国大陆节点时自动走内置四源加速镜像并逐级回退直连 GitHub。
  - 强化安装前完整性验证：下载至目标目录临时文件（规避 `/tmp` 挂载 `noexec`），依次通过 **Linux ELF 魔数**、`SHA256SUMS.txt` 校验及 `--version` 冒烟测试后再停止旧进程并原子替换，同时兼容 `curl`、GNU `wget` 与 Alpine BusyBox `wget`。
  - 新增 `--gh-proxy <URL|auto|none>`、`--cn` / `--no-cn` 参数及 `GH_PROXY` / `CN` 环境变量覆盖，并将显式配置自动透传写入 systemd / OpenRC / 容器运行环境。
- **网页端「+ 接入探针」国内加速开关 (`panel/public/`)**：
  - 交互式命令生成器新增 **「中国大陆加速拉取」** 复选框、内置镜像源选择与自定义代理前缀输入（严格字符白名单校验与引号转义防注入），一键生成带加速前缀拉取 `install.sh` 并透传 `--cn` / `--gh-proxy` 的部署命令。
- **探针 Rust 自更新模块代理回退 (`probe/src/updater.rs` & `main.rs`)**：
  - 零新增依赖接入同款地区判定与进程级缓存、`/releases/latest` 302 跳转 + Releases API JSON 双协议版本解析与多源校验下载回退，保留全部 ELF / SHA-256 / `--version` 校验与同 PID `execv` 热重启。
  - 新增 `--update-proxy <URL|auto|none>` 与 `UPDATE_PROXY` / `GH_PROXY` / `CN` 策略控制，并补充完整 Rust 单元测试。

### 双主题切换与云端跨设备持久同步 (`panel/`)
- **PRTS 暗夜 (`prts`) + 精密白昼 (`daylight`) 双主题**：新增高对比仪器控制台风格白昼主题（阳极氧化铝灰底、白瓷卡片、钴蓝与琥珀橙信号及细刻度进度条），并优化移动端窄屏顶栏布局。
- **零设备存储服务端同步**：主题状态保存在 `MonitorHub` DO SQLite `meta` 表，不写入 `localStorage` / Cookie；`panel/wrangler.toml` 配置 `run_worker_first = ["/", "/index.html", "/api/*"]`，由 Worker 通过 `HTMLRewriter` 首屏零闪烁注入 `<html data-theme>` 与 `<meta name="theme-color">`，并通过 `/api/theme` 与 WebSocket `{ type: "theme", theme }` 实现多端实时联动（内置并发保存防回退及 DO 滚动升级窗口 `503` 兜底提示）。

### 多语言文档改版
- 重构 3 分钟新手快速上手版简体中文 [README.md](README.md)，并新增完整英文版 [README.en.md](README.en.md) 与日文版 [README.ja.md](README.ja.md)。

---

## [v1.2.0] - 2026-12-09

聚焦零门槛开源部署体验与面板端无 CI 原地自我热更新。

### 开箱即用体验与 UI (`panel/`)
- **Cloudflare 一键部署支持**：新增 `panel/.dev.vars.example` 与 `panel/package.json` 的 `cloudflare.bindings` 配置说明，在 [README.md](README.md) 顶部接入官方 **Deploy to Cloudflare** 按钮，浏览器授权后仅需填写 `INGEST_TOKEN` 即可自动创建 SQLite Durable Object 并上线。
- **交互式探针命令生成器 (`+ 接入探针`)**：顶栏与空状态卡片新增命令配置器，可在浏览器本地自定义节点名称、分组、上报间隔、Ping 模式（默认五地/关闭/自定义）、自动更新开关与可选 `INGEST_TOKEN`，使用安全 POSIX `sh` 引号转义实时生成一键部署命令（绝不上传或保存任何令牌）。
- **初始配置健康提示**：`/api/health` 新增 `configured` 字段；未配置 `INGEST_TOKEN` Secret 时，面板自动展示 `[SETUP_REQUIRED]` 引导横幅。
- **Fork 自动追更工作流 (`.github/workflows/sync-upstream.yml`)**：为 Fork 用户提供每日定时及手动上游同步工作流，配合 Cloudflare Workers Builds 实现零 API Token 自动部署。

### 无 CI 面板原地自我热更新 (`panel/src/self-update.ts` & `scripts/`)
- **Release 预打包发布 (`panel-bundle.json`)**：新增零外部依赖纯 JS **BLAKE3-256** (`panel/scripts/blake3.mjs`) 与打包脚本 `npm run pack:bundle`，随每次 `v*` Release 自动生成包含 Worker 脚本、Static Assets Manifest 与哈希校验的 `panel-bundle.json` 并写入 `SHA256SUMS.txt`。
- **Cron 自动追更 + 手动按钮原地升级**：配置 `CF_API_TOKEN` 与 `CF_ACCOUNT_ID`（及可选 `CF_WORKER_NAME`、`PANEL_AUTO_UPDATE`）后，Worker 每 6 小时自动检测新 Release（或点击更新中心「立即热更新面板」），完成 `SHA256SUMS.txt` 验签、资产差量上传与 Worker 模块原地覆盖（内置 `MonitorHub` 绑定存在性安全门禁、`90s` DO 并发锁、`keep_bindings` 与 `immediate` DO 代码切换，并持久化最近一次更新记录）。

---

## [v1.1.0] - 2026-12-09

为探针端与面板端全面引入自动更新能力。

### 探针端 (`probe/`)
- **内置纯 Rust 自更新引擎 (`src/updater.rs`)**：
  - 后台周期性（默认每 `6` 小时，含 `60–120` 秒启动随机抖动）检测 GitHub `/releases/latest` 正式版本；
  - 拉取同版本 `SHA256SUMS.txt` 并用内置 FIPS 180-4 SHA-256 严格校验二进制完整性、验证 Linux ELF 魔数及执行 `--version` 冒烟测试；
  - 原子重命名替换二进制并通过 `libc::execv` 原地替换进程映像，**在 systemd / OpenRC / 容器 PID 1 下保持原 PID 无缝热重启**；
  - 新增 `--auto-update` / `--no-auto-update`、`--update-interval`、`--update-repo`、`--self-update` 参数与对应环境变量，并在 `probe/install.sh` / `probe/install-alpine.sh` 同步支持。
- **版本上报与即时推送响应**：遥测载荷新增 `version` 字段；接收 `/api/ingest` 响应中的 `update_epoch` 增量变化，实现面板点击「推送探针立即更新」后约 `5` 秒内触发全集群更新。

### 面板端 (`panel/`)
- **版本感知与更新中心 UI**：
  - `/api/health`、`/api/nodes` 与 WebSocket `snapshot` 携带 `panel_version`；节点总览与详情档案直观展示探针版本；
  - 浏览器检测到后端 `panel_version` 升级后展示 `[SYS_UPDATE]` 提示并在 `1.5` 秒后自动刷新界面加载新版资源；
  - 顶栏新增版本徽标与可展开的 **系统与探针自动更新中心**（支持 30 分钟缓存的 GitHub Releases 比对、`INGEST_TOKEN` 鉴权的「推送探针立即更新」及「触发面板自动部署」）。
- **自动化部署流水线 (`.github/workflows/deploy-panel.yml`)**：
  - 支持在配置 `CLOUDFLARE_API_TOKEN` 与 `CLOUDFLARE_ACCOUNT_ID` Secrets 后，于发布 `v*` 标签或手动调度时自动测试并执行 `npx wrangler deploy --keep-vars`；未配置 Secrets 时自动跳过不阻断 Fork CI；
  - `build-probe.yml` 同步启用 `cargo test --target ...` 验证全部 Rust 单元测试，并更新 `wrangler.toml` 启用 `keep_vars` 与 Workers Observability。

---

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
