(() => {
  "use strict";

  const SUPPORTED_LOCALES = ["zh-CN", "zh-TW", "en", "ja"];
  const VALID_LOCALE_PREFS = ["system", ...SUPPORTED_LOCALES];
  const VALID_THEME_PREFS = ["system", "prts", "daylight"];
  const LANG_STORAGE_KEY = "prts_lang_pref";
  const THEME_STORAGE_KEY = "prts_theme_pref";
  const THEME_META_COLORS = {
    prts: "#111215",
    daylight: "#E4E9EF",
  };

  const MESSAGES = {
    "zh-CN": {
      pageTitle: "PRTS // 节点遥测终端",
      brandTitle: "服务器实时遥测终端",
      wsConnecting: "连接中 // SYNC",
      wsOpen: "实时连接 // LIVE",
      wsPolling: "轮询同步 // POLL",
      wsLocked: "需要令牌 // LOCKED",
      wsOffline: "连接断开 // OFFLINE",
      wsRetry: "重连中 // RETRY",
      deployBtn: "+ 接入探针",
      deployBtnTitle: "配置参数并生成探针一键安装命令",
      updateBtnTitle: "查看面板与探针版本状态及推送更新",
      updateBtnProbesReady: "v{version} · 探针可更",
      tokenBtn: "设置访问令牌",
      themeSwitchAria: "界面主题切换",
      themeAuto: "自动",
      themeAutoTitle: "跟随系统明暗设置（仅本地记忆）",
      themeDark: "暗夜",
      themeDarkTitle: "切换至 PRTS 暗夜主题（仅本地记忆）",
      themeLight: "白昼",
      themeLightTitle: "切换至精密白昼主题（仅本地记忆）",
      langSelectAria: "界面语言切换",
      langSelectTitle: "切换界面语言（仅本地记忆）",
      langSystem: "跟随系统",

      aggAria: "集群实时汇总",
      aggOnlineNodes: "在线节点",
      aggAvgCpu: "平均 CPU 负载",
      aggFleetMem: "集群内存占用",
      aggLiveNet: "实时网络吞吐",
      aggTotalTraffic: "总出入站流量",
      aggTrafficCombined: "累计总计 {total}",

      groupTabsAria: "按节点分组筛选",
      groupAll: "全部节点 ({count})",
      searchPlaceholder: "检索节点名称、ID、系统或分组...",
      searchAria: "检索节点",

      authMsg: "当前终端已启用访问令牌保护，请输入 VIEW_TOKEN 解锁遥测数据。",
      authPlaceholder: "输入 VIEW_TOKEN",
      authSubmit: "// 解锁终端",

      reloadBannerDefault: "[SYS_UPDATE] 检测到面板新版本，正在同步重载界面...",
      reloadBannerVersion: "[SYS_UPDATE] 面板后端已更新至 v{version}，1.5 秒后自动重载界面...",

      setupBannerHtml:
        '<strong class="mono">[SETUP_REQUIRED]</strong> 尚未检测到 <code class="mono">INGEST_TOKEN</code> 密钥，探针暂无法上报数据。请在 Cloudflare 控制台 <strong>Workers &amp; Pages → 当前 Worker → Settings → Variables and Secrets</strong> 中添加 <code class="mono">INGEST_TOKEN</code> 后刷新页面。',

      updatePanelAria: "系统自动更新中心",
      updateSectionTitle: "系统与探针自动更新中心",
      updateRefreshBtn: "检测更新",
      collapseBtn: "收起",
      updateCardPanelLabel: "PANEL_RUNTIME // 面板版本",
      updateCardProbeLabel: "PROBE_FLEET // 探针版本分布",
      updateReleaseLink: "查看 GitHub Release",
      updateProbeDesc: "新版探针启用 SHA-256 校验与无缝 execv 热重启，亦可在下方输入令牌立即推送检查更新。",
      updateTokenPlaceholder: "输入 INGEST_TOKEN 以推送探针更新或触发面板部署",
      triggerProbesBtn: "推送探针立即更新",
      triggerPanelBtnDefault: "触发面板自动部署",
      triggerPanelBtnSelf: "立即热更新面板",
      triggerPanelTitleSelf: "从 GitHub Release 下载校验后直接更新当前 Worker",
      triggerPanelBtnActions: "触发面板自动部署",
      triggerPanelTitleActions: "触发 GitHub Actions deploy-panel.yml 部署面板",
      triggerPanelBtnNone: "触发面板自动更新",
      triggerPanelTitleNone: "需配置 CF_API_TOKEN+CF_ACCOUNT_ID 或 GITHUB_DEPLOY_TOKEN 后可从面板直接更新",

      updateStatusChecking: "当前 v{version} · 正在检测 GitHub Releases...",
      updateStatusAvailable: "当前 v{version} · 发现新版 v{latest}",
      updateStatusLatest: "当前 v{version} · 已是最新 (v{latest})",
      updateStatusError: "当前 v{version} · 检测失败 ({error})",
      updateStatusWaiting: "当前 v{version} · 等待检测",
      updateModeDetecting: "更新模式检测中...",
      updateModeSelfCronOn: "模式: 无 CI 原地自我热更新（每 6 小时 Cron 自动追更）",
      updateModeSelfCronOff: "模式: 无 CI 原地自我热更新（Cron 已禁用，支持手动按钮更新）",
      updateModeActions: "模式: GitHub Actions (deploy-panel.yml)",
      updateModeNone: "模式: 仅检测提示（可配置 CF Workers Builds 或 CF_API_TOKEN 启用自动更新）",
      updateLastUpdated: "已更新 {from} -> {to}",
      updateLastFailed: "上次更新失败 ({error})",
      updateLastLatest: "已是最新",
      updateTriggerCron: "定时任务",
      updateTriggerManual: "手动触发",
      updateLastRecord: "最近记录 ({trigger} · {ago}): {verb}",
      unknownError: "未知错误",
      probeVersionUnreportedShort: "未上报(<v1.1.0)",
      probeVersionUnreported: "未上报 (< v1.1.0)",
      updateProbeEmpty: "暂无在线探针 · 后台每 6 小时自动检测",
      updateProbeOutdated: " · {count} 台可更新至 v{latest}",
      updateProbeSynced: " · 均与最新版同步",
      updateProbeSummary: "在线 {count} 台 ({dist}){tail}",

      updateFeedbackChecking: "正在检测最新发行版...",
      updateFeedbackRefreshed: "已刷新: 最新版本 v{latest}",
      updateFeedbackCheckFailed: "检测失败: {error}",
      updateFeedbackProcessing: "请求处理中...",
      updateFeedbackHttpFail: "请求失败 (HTTP {status})",
      updateFeedbackProbesSent: "已下发更新指令 (epoch={epoch})，在线探针将在 5 秒内自动检查并无缝升级。",
      updateFeedbackPanelAlreadyLatest: "当前面板 v{version} 已是最新版 (v{latest})，无需更新。",
      updateFeedbackPanelUpdated: "面板已原地热更新：v{from} -> v{to}，2.5 秒后自动重载界面...",
      updateFeedbackActionsDispatched: "已触发 {workflow} 自动部署 ({ref})，完成后页面将自动重载。",
      updateFeedbackNetworkError: "网络异常，请求未发送成功。",
      updateFeedbackNeedToken: "请先输入 INGEST_TOKEN。",

      deployPanelAria: "接入新探针",
      deploySectionTitle: "接入新探针 · 交互式命令生成器",
      deployNameLabel: "NODE_NAME // 节点名称",
      deployNamePlaceholder: "例如: hk-01",
      deployGroupLabel: "NODE_GROUP // 节点分组",
      deployGroupPlaceholder: "例如: prod",
      deployIntervalLabel: "INTERVAL // 上报间隔",
      deployInterval5: "5 秒（默认，免费额度约 4-5 台）",
      deployInterval10: "10 秒（推荐，免费额度约 10 台）",
      deployInterval15: "15 秒（省额度，免费额度约 15+ 台）",
      deployInterval30: "30 秒（低频巡检，30+ 台）",
      deployPingModeLabel: "PING_MODE // 延迟检测",
      deployPingDefault: "默认五地（CN/HK/JP/US/EU）",
      deployPingNone: "关闭延迟探测（--ping none）",
      deployPingCustom: "自定义探测目标",
      deployPingCustomLabel: "PING_TARGETS // 自定义目标 (名称=IP或域名,逗号分隔)",
      deployPingCustomPlaceholder: "例如: 电信=114.114.114.114,Cloudflare=1.1.1.1",
      deployTokenLabel: "INGEST_TOKEN // 上报密钥（仅本地拼接，绝不上传或保存）",
      deployTokenPlaceholder: "留空则保留 <your-ingest-token> 占位符",
      tokenShow: "显示",
      tokenHide: "隐藏",
      deployAutoUpdateLabel: "启用探针后台自动更新（每 6 小时检查 Release + SHA-256 校验，默认开启）",
      deployCnMirrorLabel: "中国大陆加速拉取（通过国内加速镜像拉取 install.sh，并启用国内镜像回退）",
      deployMirrorLabel: "CN_MIRROR // 脚本加速镜像源",
      deployMirrorDefaultOpt: "gh-proxy.com（默认推荐）",
      deployMirrorCustomOpt: "自定义加速代理前缀",
      deployMirrorCustomLabel: "GH_PROXY // 自定义加速地址",
      deployMirrorCustomPlaceholder: "例如: https://gh-proxy.com",
      deploySnippetHead: "POSIX SH // 复制到目标服务器终端执行",
      copyCmd: "复制命令",
      copied: "已复制",
      copyFailed: "复制失败",
      deploySecurityNote: "SECURITY_NOTE: 面板部署地址已自动匹配当前域名；令牌仅留在当前浏览器页面内存中。",

      fleetSectionAria: "节点遥测矩阵",
      fleetSectionTitle: "节点状态总览",
      emptyTitle: "尚未检测到在线探针",
      emptyDesc: "在任意主流 Linux 服务器或容器环境（自动适配 systemd、OpenRC 等初始化系统）中执行一键部署脚本，即可自动配置并实时推送 CPU、内存、磁盘、出入站流量、TCP 连接数及多地 Ping 延迟遥测数据。",
      emptySnippetHead: "ONE-CLICK // 一键部署脚本",
      emptyCustomizeBtn: "自定义参数",

      colNode: "节点标识 / NODE",
      colCpu: "处理器 / CPU",
      colMem: "内存 / MEMORY",
      colDisk: "磁盘 / DISK",
      colTraffic: "网络与总流量 / TRAFFIC",
      colPing: "延迟 / PING",
      colLoadUptime: "负载与运行 / LOAD & UPTIME",
      cardCpu: "CPU",
      cardMem: "内存",
      cardDisk: "磁盘",
      cardTraffic: "网络与总流量",
      cardPing: "延迟",
      cardLoad: "负载与运行",
      tableNoMatch: "未匹配到符合当前筛选条件的节点。",

      nodeOfflineMeta: "离线 · 最后上报 {ago}",
      nodeTrafficTotal: "总 ↓ {rx} / ↑ {tx}",
      nodeUptimeShort: "运行 {duration}",

      pingTimeout: "超时",
      pingChipTitle: "{name} ({target}) · {val} · 丢包 {loss}%",

      inspectorAria: "节点详细档案",
      inspectorSectionTitle: "节点详细档案",
      inspectorDefaultName: "节点",
      prevNodeBtn: "上一个节点",
      nextNodeBtn: "下一个节点",
      removeNodeBtn: "移除节点",
      closeArchiveBtn: "关闭档案",
      removePrompt: "请输入 INGEST_TOKEN 以确认删除该节点记录：",
      removeTokenPlaceholder: "输入 INGEST_TOKEN",
      removeConfirmBtn: "确认删除",
      cancelBtn: "取消",
      removeInvalidToken: "INGEST_TOKEN 无效，拒绝删除。",
      removeHttpFail: "删除失败 (HTTP {status})。",
      removeNetworkError: "网络异常，删除失败。",

      chartRangeLabel: "TIME_WINDOW // 走势区间",
      chartRangeAria: "图表时间区间",
      range5m: "5分钟",
      range1h: "1小时",
      range6h: "6小时",
      range24h: "24小时",
      chartPeakLabel: "峰值",
      chartLoading: "LOADING // 加载历史数据...",
      chartRangeEmpty: "NO_DATA // 该区间暂无历史记录",
      chartComputeTitle: "CPU 与内存走势",
      chartLegendCpu: "CPU",
      chartLegendMem: "内存",
      chartNetworkTitle: "实时网络吞吐",
      chartLegendRx: "入站 RX",
      chartLegendTx: "出站 TX",
      chartPingTitle: "网络延迟走势",
      pingNotConfigured: "未配置",
      pingEmptyChart: "NO_PING_DATA // 探针未上报延迟",

      inspectorOnline: "在线运行",
      specRxTotal: "累计入站流量 (RX)",
      specTxTotal: "累计出站流量 (TX)",
      specTotalTraffic: "节点总流量 (合计)",
      specNetRate: "实时网络速率",
      specCpu: "CPU 核心与使用率",
      specCpuVal: "{cores} 核 · {usage}%",
      specLoad: "系统负载 (1 / 5 / 15m)",
      specMem: "物理内存",
      specSwap: "Swap 交换区",
      swapDisabled: "未启用",
      specDisk: "根分区磁盘",
      specTcp: "TCP 活跃连接",
      specUptime: "持续运行时长",
      specUptimeVal: "{duration} · {ago}上报",
      specProbeVersion: "探针版本",
      specNodeId: "节点唯一标识 (ID)",
      specPingPrefix: "延迟 // {name}",
      specPingVal: "{rtt} · 丢包 {loss}% · {target}",

      durDaysHours: "{d}天 {h}时",
      durHoursMins: "{h}时 {m}分",
      durMinsSecs: "{m}分 {s}秒",
      durSecs: "{s}秒",
      agoSecs: "{n}秒前",
      agoMins: "{n}分钟前",
      agoHours: "{n}小时前",
      agoDays: "{n}天前",
    },

    "zh-TW": {
      pageTitle: "PRTS // 節點遙測終端",
      brandTitle: "伺服器即時遙測終端",
      wsConnecting: "連線中 // SYNC",
      wsOpen: "即時連線 // LIVE",
      wsPolling: "輪詢同步 // POLL",
      wsLocked: "需要權杖 // LOCKED",
      wsOffline: "連線中斷 // OFFLINE",
      wsRetry: "重連中 // RETRY",
      deployBtn: "+ 接入探針",
      deployBtnTitle: "設定參數並產生探針一鍵安裝指令",
      updateBtnTitle: "檢視面板與探針版本狀態及推送更新",
      updateBtnProbesReady: "v{version} · 探針可更",
      tokenBtn: "設定存取權杖",
      themeSwitchAria: "介面主題切換",
      themeAuto: "自動",
      themeAutoTitle: "跟隨系統深淺色設定（僅本機記憶）",
      themeDark: "暗夜",
      themeDarkTitle: "切換至 PRTS 暗夜主題（僅本機記憶）",
      themeLight: "白晝",
      themeLightTitle: "切換至精密白晝主題（僅本機記憶）",
      langSelectAria: "介面語言切換",
      langSelectTitle: "切換介面語言（僅本機記憶）",
      langSystem: "跟隨系統",

      aggAria: "叢集即時彙總",
      aggOnlineNodes: "線上節點",
      aggAvgCpu: "平均 CPU 負載",
      aggFleetMem: "叢集記憶體佔用",
      aggLiveNet: "即時網路吞吐",
      aggTotalTraffic: "總出入站流量",
      aggTrafficCombined: "累計總計 {total}",

      groupTabsAria: "依節點分組篩選",
      groupAll: "全部節點 ({count})",
      searchPlaceholder: "搜尋節點名稱、ID、系統或分組...",
      searchAria: "搜尋節點",

      authMsg: "目前終端已啟用存取權杖保護，請輸入 VIEW_TOKEN 解鎖遙測資料。",
      authPlaceholder: "輸入 VIEW_TOKEN",
      authSubmit: "// 解鎖終端",

      reloadBannerDefault: "[SYS_UPDATE] 偵測到面板新版本，正在同步重載介面...",
      reloadBannerVersion: "[SYS_UPDATE] 面板後端已更新至 v{version}，1.5 秒後自動重載介面...",

      setupBannerHtml:
        '<strong class="mono">[SETUP_REQUIRED]</strong> 尚未偵測到 <code class="mono">INGEST_TOKEN</code> 金鑰，探針暫無法回報資料。請在 Cloudflare 控制台 <strong>Workers &amp; Pages → 目前 Worker → Settings → Variables and Secrets</strong> 中新增 <code class="mono">INGEST_TOKEN</code> 後重新整理頁面。',

      updatePanelAria: "系統自動更新中心",
      updateSectionTitle: "系統與探針自動更新中心",
      updateRefreshBtn: "檢測更新",
      collapseBtn: "收合",
      updateCardPanelLabel: "PANEL_RUNTIME // 面板版本",
      updateCardProbeLabel: "PROBE_FLEET // 探針版本分佈",
      updateReleaseLink: "檢視 GitHub Release",
      updateProbeDesc: "新版探針啟用 SHA-256 校驗與無縫 execv 熱重啟，亦可在下方輸入權杖立即推送檢查更新。",
      updateTokenPlaceholder: "輸入 INGEST_TOKEN 以推送探針更新或觸發面板部署",
      triggerProbesBtn: "推送探針立即更新",
      triggerPanelBtnDefault: "觸發面板自動部署",
      triggerPanelBtnSelf: "立即熱更新面板",
      triggerPanelTitleSelf: "從 GitHub Release 下載校驗後直接更新目前 Worker",
      triggerPanelBtnActions: "觸發面板自動部署",
      triggerPanelTitleActions: "觸發 GitHub Actions deploy-panel.yml 部署面板",
      triggerPanelBtnNone: "觸發面板自動更新",
      triggerPanelTitleNone: "需設定 CF_API_TOKEN+CF_ACCOUNT_ID 或 GITHUB_DEPLOY_TOKEN 後可從面板直接更新",

      updateStatusChecking: "目前 v{version} · 正在檢測 GitHub Releases...",
      updateStatusAvailable: "目前 v{version} · 發現新版 v{latest}",
      updateStatusLatest: "目前 v{version} · 已是最新 (v{latest})",
      updateStatusError: "目前 v{version} · 檢測失敗 ({error})",
      updateStatusWaiting: "目前 v{version} · 等待檢測",
      updateModeDetecting: "更新模式偵測中...",
      updateModeSelfCronOn: "模式: 無 CI 原地自我熱更新（每 6 小時 Cron 自動追更）",
      updateModeSelfCronOff: "模式: 無 CI 原地自我熱更新（Cron 已停用，支援手動按鈕更新）",
      updateModeActions: "模式: GitHub Actions (deploy-panel.yml)",
      updateModeNone: "模式: 僅檢測提示（可設定 CF Workers Builds 或 CF_API_TOKEN 啟用自動更新）",
      updateLastUpdated: "已更新 {from} -> {to}",
      updateLastFailed: "上次更新失敗 ({error})",
      updateLastLatest: "已是最新",
      updateTriggerCron: "排程任務",
      updateTriggerManual: "手動觸發",
      updateLastRecord: "最近紀錄 ({trigger} · {ago}): {verb}",
      unknownError: "未知錯誤",
      probeVersionUnreportedShort: "未回報(<v1.1.0)",
      probeVersionUnreported: "未回報 (< v1.1.0)",
      updateProbeEmpty: "暫無線上探針 · 背景每 6 小時自動檢測",
      updateProbeOutdated: " · {count} 台可更新至 v{latest}",
      updateProbeSynced: " · 均與最新版同步",
      updateProbeSummary: "線上 {count} 台 ({dist}){tail}",

      updateFeedbackChecking: "正在檢測最新發行版...",
      updateFeedbackRefreshed: "已重新整理: 最新版本 v{latest}",
      updateFeedbackCheckFailed: "檢測失敗: {error}",
      updateFeedbackProcessing: "請求處理中...",
      updateFeedbackHttpFail: "請求失敗 (HTTP {status})",
      updateFeedbackProbesSent: "已下發更新指令 (epoch={epoch})，線上探針將在 5 秒內自動檢查並無縫升級。",
      updateFeedbackPanelAlreadyLatest: "目前面板 v{version} 已是最新版 (v{latest})，無需更新。",
      updateFeedbackPanelUpdated: "面板已原地熱更新：v{from} -> v{to}，2.5 秒後自動重載介面...",
      updateFeedbackActionsDispatched: "已觸發 {workflow} 自動部署 ({ref})，完成後頁面將自動重載。",
      updateFeedbackNetworkError: "網路異常，請求未傳送成功。",
      updateFeedbackNeedToken: "請先輸入 INGEST_TOKEN。",

      deployPanelAria: "接入新探針",
      deploySectionTitle: "接入新探針 · 互動式指令產生器",
      deployNameLabel: "NODE_NAME // 節點名稱",
      deployNamePlaceholder: "例如: hk-01",
      deployGroupLabel: "NODE_GROUP // 節點分組",
      deployGroupPlaceholder: "例如: prod",
      deployIntervalLabel: "INTERVAL // 回報間隔",
      deployInterval5: "5 秒（預設，免費額度約 4-5 台）",
      deployInterval10: "10 秒（推薦，免費額度約 10 台）",
      deployInterval15: "15 秒（省額度，免費額度約 15+ 台）",
      deployInterval30: "30 秒（低頻巡檢，30+ 台）",
      deployPingModeLabel: "PING_MODE // 延遲偵測",
      deployPingDefault: "預設五地（CN/HK/JP/US/EU）",
      deployPingNone: "關閉延遲探測（--ping none）",
      deployPingCustom: "自訂探測目標",
      deployPingCustomLabel: "PING_TARGETS // 自訂目標 (名稱=IP或網域,逗號分隔)",
      deployPingCustomPlaceholder: "例如: 中華=168.95.1.1,Cloudflare=1.1.1.1",
      deployTokenLabel: "INGEST_TOKEN // 回報金鑰（僅本機拼接，絕不上傳或儲存）",
      deployTokenPlaceholder: "留空則保留 <your-ingest-token> 佔位符",
      tokenShow: "顯示",
      tokenHide: "隱藏",
      deployAutoUpdateLabel: "啟用探針背景自動更新（每 6 小時檢查 Release + SHA-256 校驗，預設開啟）",
      deployCnMirrorLabel: "中國大陸加速拉取（透過加速鏡像拉取 install.sh，並啟用多源回退）",
      deployMirrorLabel: "CN_MIRROR // 指令碼加速鏡像源",
      deployMirrorDefaultOpt: "gh-proxy.com（預設推薦）",
      deployMirrorCustomOpt: "自訂加速代理前綴",
      deployMirrorCustomLabel: "GH_PROXY // 自訂加速位址",
      deployMirrorCustomPlaceholder: "例如: https://gh-proxy.com",
      deploySnippetHead: "POSIX SH // 複製到目標伺服器終端執行",
      copyCmd: "複製指令",
      copied: "已複製",
      copyFailed: "複製失敗",
      deploySecurityNote: "SECURITY_NOTE: 面板部署位址已自動符合目前網域；權杖僅留在目前瀏覽器頁面記憶體中。",

      fleetSectionAria: "節點遙測矩陣",
      fleetSectionTitle: "節點狀態總覽",
      emptyTitle: "尚未偵測到線上探針",
      emptyDesc: "在任意主流 Linux 伺服器或容器環境（自動適配 systemd、OpenRC 等初始化系統）中執行一鍵部署指令碼，即可自動設定並即時推送 CPU、記憶體、磁碟、出入站流量、TCP 連線數及多地 Ping 延遲遙測資料。",
      emptySnippetHead: "ONE-CLICK // 一鍵部署指令碼",
      emptyCustomizeBtn: "自訂參數",

      colNode: "節點識別 / NODE",
      colCpu: "處理器 / CPU",
      colMem: "記憶體 / MEMORY",
      colDisk: "磁碟 / DISK",
      colTraffic: "網路與總流量 / TRAFFIC",
      colPing: "延遲 / PING",
      colLoadUptime: "負載與執行 / LOAD & UPTIME",
      cardCpu: "CPU",
      cardMem: "記憶體",
      cardDisk: "磁碟",
      cardTraffic: "網路與總流量",
      cardPing: "延遲",
      cardLoad: "負載與執行",
      tableNoMatch: "未符合目前篩選條件的節點。",

      nodeOfflineMeta: "離線 · 最後回報 {ago}",
      nodeTrafficTotal: "總 ↓ {rx} / ↑ {tx}",
      nodeUptimeShort: "執行 {duration}",

      pingTimeout: "逾時",
      pingChipTitle: "{name} ({target}) · {val} · 遺失率 {loss}%",

      inspectorAria: "節點詳細檔案",
      inspectorSectionTitle: "節點詳細檔案",
      inspectorDefaultName: "節點",
      prevNodeBtn: "上一個節點",
      nextNodeBtn: "下一個節點",
      removeNodeBtn: "移除節點",
      closeArchiveBtn: "關閉檔案",
      removePrompt: "請輸入 INGEST_TOKEN 以確認刪除該節點紀錄：",
      removeTokenPlaceholder: "輸入 INGEST_TOKEN",
      removeConfirmBtn: "確認刪除",
      cancelBtn: "取消",
      removeInvalidToken: "INGEST_TOKEN 無效，拒絕刪除。",
      removeHttpFail: "刪除失敗 (HTTP {status})。",
      removeNetworkError: "網路異常，刪除失敗。",

      chartRangeLabel: "TIME_WINDOW // 走勢區間",
      chartRangeAria: "圖表時間區間",
      range5m: "5分鐘",
      range1h: "1小時",
      range6h: "6小時",
      range24h: "24小時",
      chartPeakLabel: "峰值",
      chartLoading: "LOADING // 載入歷史資料...",
      chartRangeEmpty: "NO_DATA // 該區間暫無歷史記錄",
      chartComputeTitle: "CPU 與記憶體走勢",
      chartLegendCpu: "CPU",
      chartLegendMem: "記憶體",
      chartNetworkTitle: "即時網路吞吐",
      chartLegendRx: "入站 RX",
      chartLegendTx: "出站 TX",
      chartPingTitle: "網路延遲走勢",
      pingNotConfigured: "未設定",
      pingEmptyChart: "NO_PING_DATA // 探針未回報延遲",

      inspectorOnline: "線上執行中",
      specRxTotal: "累計入站流量 (RX)",
      specTxTotal: "累計出站流量 (TX)",
      specTotalTraffic: "節點總流量 (合計)",
      specNetRate: "即時網路速率",
      specCpu: "CPU 核心與使用率",
      specCpuVal: "{cores} 核心 · {usage}%",
      specLoad: "系統負載 (1 / 5 / 15m)",
      specMem: "實體記憶體",
      specSwap: "Swap 交換區",
      swapDisabled: "未啟用",
      specDisk: "根目錄磁碟",
      specTcp: "TCP 活躍連線",
      specUptime: "持續執行時間",
      specUptimeVal: "{duration} · {ago}回報",
      specProbeVersion: "探針版本",
      specNodeId: "節點唯一識別 (ID)",
      specPingPrefix: "延遲 // {name}",
      specPingVal: "{rtt} · 遺失率 {loss}% · {target}",

      durDaysHours: "{d}天 {h}時",
      durHoursMins: "{h}時 {m}分",
      durMinsSecs: "{m}分 {s}秒",
      durSecs: "{s}秒",
      agoSecs: "{n}秒前",
      agoMins: "{n}分鐘前",
      agoHours: "{n}小時前",
      agoDays: "{n}天前",
    },

    en: {
      pageTitle: "PRTS // Node Telemetry Terminal",
      brandTitle: "Server Telemetry Terminal",
      wsConnecting: "Connecting // SYNC",
      wsOpen: "Live // CONNECTED",
      wsPolling: "Polling // HTTP",
      wsLocked: "Auth Required // LOCKED",
      wsOffline: "Disconnected // OFFLINE",
      wsRetry: "Reconnecting // RETRY",
      deployBtn: "+ Add Probe",
      deployBtnTitle: "Configure options and generate a one-click probe install command",
      updateBtnTitle: "Inspect panel & probe versions and trigger updates",
      updateBtnProbesReady: "v{version} · Probes ↑",
      tokenBtn: "Set Access Token",
      themeSwitchAria: "Theme selector",
      themeAuto: "Auto",
      themeAutoTitle: "Follow system appearance (saved locally)",
      themeDark: "Dark",
      themeDarkTitle: "Switch to PRTS Dark theme (saved locally)",
      themeLight: "Light",
      themeLightTitle: "Switch to Precision Daylight theme (saved locally)",
      langSelectAria: "Language selector",
      langSelectTitle: "Switch interface language (saved locally)",
      langSystem: "System",

      aggAria: "Fleet live summary",
      aggOnlineNodes: "Online Nodes",
      aggAvgCpu: "Avg CPU Load",
      aggFleetMem: "Fleet Memory",
      aggLiveNet: "Live Throughput",
      aggTotalTraffic: "Total Traffic",
      aggTrafficCombined: "Combined {total}",

      groupTabsAria: "Filter by node group",
      groupAll: "All Nodes ({count})",
      searchPlaceholder: "Search node name, ID, OS, or group...",
      searchAria: "Search nodes",

      authMsg: "Access token protection is enabled. Enter VIEW_TOKEN to unlock telemetry.",
      authPlaceholder: "Enter VIEW_TOKEN",
      authSubmit: "// Unlock",

      reloadBannerDefault: "[SYS_UPDATE] Newer panel version detected. Reloading interface...",
      reloadBannerVersion: "[SYS_UPDATE] Panel backend updated to v{version}. Reloading in 1.5s...",

      setupBannerHtml:
        '<strong class="mono">[SETUP_REQUIRED]</strong> <code class="mono">INGEST_TOKEN</code> is not configured yet, so probes cannot ingest metrics. Add <code class="mono">INGEST_TOKEN</code> in Cloudflare Dashboard → <strong>Workers &amp; Pages → your Worker → Settings → Variables and Secrets</strong>, then refresh.',

      updatePanelAria: "System & Probe Auto-Update Center",
      updateSectionTitle: "System & Probe Auto-Update Center",
      updateRefreshBtn: "Check Updates",
      collapseBtn: "Collapse",
      updateCardPanelLabel: "PANEL_RUNTIME // PANEL VERSION",
      updateCardProbeLabel: "PROBE_FLEET // PROBE VERSIONS",
      updateReleaseLink: "View GitHub Release",
      updateProbeDesc: "Probes verify SHA-256 checksums and hot-restart under the same PID via execv. Enter INGEST_TOKEN below to push an immediate check.",
      updateTokenPlaceholder: "Enter INGEST_TOKEN to push probe updates or update panel",
      triggerProbesBtn: "Push Probe Update",
      triggerPanelBtnDefault: "Trigger Panel Deploy",
      triggerPanelBtnSelf: "Hot-Update Panel Now",
      triggerPanelTitleSelf: "Download and verify from GitHub Release, then update this Worker in-place",
      triggerPanelBtnActions: "Trigger Panel Deploy",
      triggerPanelTitleActions: "Dispatch GitHub Actions deploy-panel.yml workflow",
      triggerPanelBtnNone: "Trigger Panel Update",
      triggerPanelTitleNone: "Configure CF_API_TOKEN + CF_ACCOUNT_ID or GITHUB_DEPLOY_TOKEN to trigger updates from UI",

      updateStatusChecking: "Current v{version} · Checking GitHub Releases...",
      updateStatusAvailable: "Current v{version} · Update available: v{latest}",
      updateStatusLatest: "Current v{version} · Up to date (v{latest})",
      updateStatusError: "Current v{version} · Check failed ({error})",
      updateStatusWaiting: "Current v{version} · Pending check",
      updateModeDetecting: "Detecting update mode...",
      updateModeSelfCronOn: "Mode: Zero-CI in-place self-update (6h Cron enabled)",
      updateModeSelfCronOff: "Mode: Zero-CI in-place self-update (Cron disabled; manual trigger ready)",
      updateModeActions: "Mode: GitHub Actions (deploy-panel.yml)",
      updateModeNone: "Mode: Notify only (connect CF Workers Builds or set CF_API_TOKEN for auto-updates)",
      updateLastUpdated: "Updated {from} -> {to}",
      updateLastFailed: "Last update failed ({error})",
      updateLastLatest: "Already latest",
      updateTriggerCron: "Cron",
      updateTriggerManual: "Manual",
      updateLastRecord: "Last run ({trigger} · {ago}): {verb}",
      unknownError: "Unknown error",
      probeVersionUnreportedShort: "Unreported (<v1.1.0)",
      probeVersionUnreported: "Unreported (< v1.1.0)",
      updateProbeEmpty: "No online probes · Background check every 6h",
      updateProbeOutdated: " · {count} upgradable to v{latest}",
      updateProbeSynced: " · All up to date",
      updateProbeSummary: "{count} online ({dist}){tail}",

      updateFeedbackChecking: "Checking latest release...",
      updateFeedbackRefreshed: "Refreshed: latest release v{latest}",
      updateFeedbackCheckFailed: "Check failed: {error}",
      updateFeedbackProcessing: "Processing request...",
      updateFeedbackHttpFail: "Request failed (HTTP {status})",
      updateFeedbackProbesSent: "Update broadcast sent (epoch={epoch}). Online probes will upgrade within ~5s.",
      updateFeedbackPanelAlreadyLatest: "Panel v{version} is already up to date (v{latest}).",
      updateFeedbackPanelUpdated: "Panel hot-updated: v{from} -> v{to}. Reloading in 2.5s...",
      updateFeedbackActionsDispatched: "Dispatched {workflow} ({ref}). Page will reload automatically once deployed.",
      updateFeedbackNetworkError: "Network error: request could not be sent.",
      updateFeedbackNeedToken: "Please enter INGEST_TOKEN first.",

      deployPanelAria: "Add New Probe",
      deploySectionTitle: "Add Probe · Interactive Command Generator",
      deployNameLabel: "NODE_NAME // DISPLAY NAME",
      deployNamePlaceholder: "e.g. tok-01",
      deployGroupLabel: "NODE_GROUP // GROUP TAG",
      deployGroupPlaceholder: "e.g. prod",
      deployIntervalLabel: "INTERVAL // REPORT INTERVAL",
      deployInterval5: "5s (Default · ~4–5 nodes on Free Plan)",
      deployInterval10: "10s (Recommended · ~10 nodes on Free Plan)",
      deployInterval15: "15s (Quota saver · 15+ nodes)",
      deployInterval30: "30s (Low-frequency · 30+ nodes)",
      deployPingModeLabel: "PING_MODE // LATENCY PROBE",
      deployPingDefault: "Default 5 regions (CN/HK/JP/US/EU)",
      deployPingNone: "Disable ping (--ping none)",
      deployPingCustom: "Custom targets",
      deployPingCustomLabel: "PING_TARGETS // CUSTOM TARGETS (LABEL=HOST, comma-separated)",
      deployPingCustomPlaceholder: "e.g. Cloudflare=1.1.1.1,Tokyo=150.65.7.130",
      deployTokenLabel: "INGEST_TOKEN // SECRET (assembled locally in memory; never uploaded)",
      deployTokenPlaceholder: "Leave blank to keep <your-ingest-token> placeholder",
      tokenShow: "Show",
      tokenHide: "Hide",
      deployAutoUpdateLabel: "Enable background probe auto-updates (6h release check + SHA-256 verification)",
      deployCnMirrorLabel: "Mainland China acceleration (fetch install.sh via mirror with multi-mirror fallback)",
      deployMirrorLabel: "CN_MIRROR // SCRIPT MIRROR",
      deployMirrorDefaultOpt: "gh-proxy.com (Recommended)",
      deployMirrorCustomOpt: "Custom proxy prefix",
      deployMirrorCustomLabel: "GH_PROXY // CUSTOM PROXY URL",
      deployMirrorCustomPlaceholder: "e.g. https://gh-proxy.com",
      deploySnippetHead: "POSIX SH // RUN AS ROOT ON TARGET HOST",
      copyCmd: "Copy Command",
      copied: "Copied",
      copyFailed: "Copy Failed",
      deploySecurityNote: "SECURITY_NOTE: Panel URL auto-matches current origin; token stays in browser memory only.",

      fleetSectionAria: "Fleet telemetry matrix",
      fleetSectionTitle: "Fleet Overview",
      emptyTitle: "No Online Probes Detected",
      emptyDesc: "Run the one-click installer on any mainstream Linux server or container (auto-detecting systemd, OpenRC, or init-less environments) to stream CPU, memory, disk, network traffic, TCP connections, and multi-region ICMP ping latency in real time.",
      emptySnippetHead: "ONE-CLICK // INSTALL SCRIPT",
      emptyCustomizeBtn: "Customize",

      colNode: "NODE",
      colCpu: "CPU",
      colMem: "MEMORY",
      colDisk: "DISK",
      colTraffic: "NETWORK & TRAFFIC",
      colPing: "LATENCY / PING",
      colLoadUptime: "LOAD & UPTIME",
      cardCpu: "CPU",
      cardMem: "MEMORY",
      cardDisk: "DISK",
      cardTraffic: "TRAFFIC",
      cardPing: "PING",
      cardLoad: "LOAD & UP",
      tableNoMatch: "No nodes match the current filter.",

      nodeOfflineMeta: "Offline · Last seen {ago}",
      nodeTrafficTotal: "Total ↓ {rx} / ↑ {tx}",
      nodeUptimeShort: "Up {duration}",

      pingTimeout: "Timeout",
      pingChipTitle: "{name} ({target}) · {val} · Loss {loss}%",

      inspectorAria: "Node details archive",
      inspectorSectionTitle: "Node Details",
      inspectorDefaultName: "Node",
      prevNodeBtn: "Previous node",
      nextNodeBtn: "Next node",
      removeNodeBtn: "Remove Node",
      closeArchiveBtn: "Close",
      removePrompt: "Enter INGEST_TOKEN to permanently delete this node record:",
      removeTokenPlaceholder: "Enter INGEST_TOKEN",
      removeConfirmBtn: "Confirm Delete",
      cancelBtn: "Cancel",
      removeInvalidToken: "Invalid INGEST_TOKEN. Deletion rejected.",
      removeHttpFail: "Deletion failed (HTTP {status}).",
      removeNetworkError: "Network error: deletion failed.",

      chartRangeLabel: "TIME_WINDOW // RANGE",
      chartRangeAria: "Chart time range",
      range5m: "5m",
      range1h: "1h",
      range6h: "6h",
      range24h: "24h",
      chartPeakLabel: "PEAK",
      chartLoading: "LOADING // FETCHING HISTORY...",
      chartRangeEmpty: "NO_DATA // NO SAMPLES IN RANGE",
      chartComputeTitle: "CPU & Memory Trend",
      chartLegendCpu: "CPU",
      chartLegendMem: "Memory",
      chartNetworkTitle: "Live Network Throughput",
      chartLegendRx: "Inbound RX",
      chartLegendTx: "Outbound TX",
      chartPingTitle: "Ping Latency Trend",
      pingNotConfigured: "Not configured",
      pingEmptyChart: "NO_PING_DATA // NO LATENCY REPORTED",

      inspectorOnline: "Online",
      specRxTotal: "Total Inbound (RX)",
      specTxTotal: "Total Outbound (TX)",
      specTotalTraffic: "Total Traffic (Combined)",
      specNetRate: "Live Network Rate",
      specCpu: "CPU Cores & Usage",
      specCpuVal: "{cores} cores · {usage}%",
      specLoad: "Load Avg (1 / 5 / 15m)",
      specMem: "Memory",
      specSwap: "Swap",
      swapDisabled: "Disabled",
      specDisk: "Root Disk",
      specTcp: "Active TCP Conns",
      specUptime: "Uptime",
      specUptimeVal: "{duration} · Reported {ago}",
      specProbeVersion: "Probe Version",
      specNodeId: "Node ID",
      specPingPrefix: "Ping // {name}",
      specPingVal: "{rtt} · Loss {loss}% · {target}",

      durDaysHours: "{d}d {h}h",
      durHoursMins: "{h}h {m}m",
      durMinsSecs: "{m}m {s}s",
      durSecs: "{s}s",
      agoSecs: "{n}s ago",
      agoMins: "{n}m ago",
      agoHours: "{n}h ago",
      agoDays: "{n}d ago",
    },

    ja: {
      pageTitle: "PRTS // ノードテレメトリ端末",
      brandTitle: "サーバーリアルタイム監視端末",
      wsConnecting: "接続中 // SYNC",
      wsOpen: "リアルタイム // LIVE",
      wsPolling: "ポーリング // POLL",
      wsLocked: "認証が必要 // LOCKED",
      wsOffline: "切断 // OFFLINE",
      wsRetry: "再接続中 // RETRY",
      deployBtn: "+ プローブ追加",
      deployBtnTitle: "パラメータを設定しワンクリック導入コマンドを生成",
      updateBtnTitle: "パネルとプローブのバージョン確認・更新配信",
      updateBtnProbesReady: "v{version} · 更新あり",
      tokenBtn: "トークン設定",
      themeSwitchAria: "テーマ切替",
      themeAuto: "自動",
      themeAutoTitle: "システム外観設定に従う（ローカル保存）",
      themeDark: "ダーク",
      themeDarkTitle: "PRTS ダークテーマへ切替（ローカル保存）",
      themeLight: "ライト",
      themeLightTitle: "精密デイライトテーマへ切替（ローカル保存）",
      langSelectAria: "表示言語の切替",
      langSelectTitle: "表示言語を切替（ローカル保存）",
      langSystem: "システム",

      aggAria: "クラスターリアルタイム集計",
      aggOnlineNodes: "オンラインノード",
      aggAvgCpu: "平均 CPU 負荷",
      aggFleetMem: "クラスターメモリ",
      aggLiveNet: "リアルタイム帯域",
      aggTotalTraffic: "累計トラフィック",
      aggTrafficCombined: "合計 {total}",

      groupTabsAria: "グループで絞り込み",
      groupAll: "すべて ({count})",
      searchPlaceholder: "ノード名・ID・OS・グループで検索...",
      searchAria: "ノードを検索",

      authMsg: "この端末はアクセストークンで保護されています。VIEW_TOKEN を入力して解除してください。",
      authPlaceholder: "VIEW_TOKEN を入力",
      authSubmit: "// 解除",

      reloadBannerDefault: "[SYS_UPDATE] パネルの新バージョンを検出しました。再読み込みしています...",
      reloadBannerVersion: "[SYS_UPDATE] バックエンドが v{version} に更新されました。1.5 秒後に再読み込みします...",

      setupBannerHtml:
        '<strong class="mono">[SETUP_REQUIRED]</strong> <code class="mono">INGEST_TOKEN</code> が未設定のためプローブから受信できません。Cloudflare ダッシュボードの <strong>Workers &amp; Pages → 該当 Worker → Settings → Variables and Secrets</strong> に <code class="mono">INGEST_TOKEN</code> を追加して再読み込みしてください。',

      updatePanelAria: "システム・プローブ自動更新センター",
      updateSectionTitle: "システム・プローブ自動更新センター",
      updateRefreshBtn: "更新を確認",
      collapseBtn: "閉じる",
      updateCardPanelLabel: "PANEL_RUNTIME // パネル版数",
      updateCardProbeLabel: "PROBE_FLEET // プローブ版数分布",
      updateReleaseLink: "GitHub Release を開く",
      updateProbeDesc: "プローブは SHA-256 検証後に同一 PID のまま execv で無停止更新します。下にトークンを入力すると即時一斉更新を配信できます。",
      updateTokenPlaceholder: "INGEST_TOKEN を入力してプローブ更新またはパネル更新を実行",
      triggerProbesBtn: "プローブ更新を配信",
      triggerPanelBtnDefault: "パネル自動デプロイ",
      triggerPanelBtnSelf: "今すぐパネルを更新",
      triggerPanelTitleSelf: "GitHub Release から取得・検証して現在の Worker を直接更新",
      triggerPanelBtnActions: "パネル自動デプロイ",
      triggerPanelTitleActions: "GitHub Actions deploy-panel.yml を起動してデプロイ",
      triggerPanelBtnNone: "パネル自動更新を実行",
      triggerPanelTitleNone: "CF_API_TOKEN+CF_ACCOUNT_ID または GITHUB_DEPLOY_TOKEN を設定すると画面から更新できます",

      updateStatusChecking: "現在 v{version} · GitHub Releases を確認中...",
      updateStatusAvailable: "現在 v{version} · 新バージョン v{latest} が利用可能",
      updateStatusLatest: "現在 v{version} · 最新です (v{latest})",
      updateStatusError: "現在 v{version} · 確認失敗 ({error})",
      updateStatusWaiting: "現在 v{version} · 確認待ち",
      updateModeDetecting: "更新方式を確認中...",
      updateModeSelfCronOn: "方式: Zero-CI 自己更新（6 時間ごとの Cron 自動追従有効）",
      updateModeSelfCronOff: "方式: Zero-CI 自己更新（Cron 無効・手動ボタンのみ）",
      updateModeActions: "方式: GitHub Actions (deploy-panel.yml)",
      updateModeNone: "方式: 通知のみ（CF Workers Builds または CF_API_TOKEN で自動更新可能）",
      updateLastUpdated: "{from} -> {to} へ更新済み",
      updateLastFailed: "前回更新失敗 ({error})",
      updateLastLatest: "すでに最新",
      updateTriggerCron: "定期実行",
      updateTriggerManual: "手動実行",
      updateLastRecord: "直近の記録 ({trigger} · {ago}): {verb}",
      unknownError: "不明なエラー",
      probeVersionUnreportedShort: "未報告(<v1.1.0)",
      probeVersionUnreported: "未報告 (< v1.1.0)",
      updateProbeEmpty: "オンラインプローブなし · 6 時間ごとに自動確認",
      updateProbeOutdated: " · {count} 台が v{latest} へ更新可能",
      updateProbeSynced: " · すべて最新です",
      updateProbeSummary: "オンライン {count} 台 ({dist}){tail}",

      updateFeedbackChecking: "最新リリースを確認しています...",
      updateFeedbackRefreshed: "更新完了: 最新バージョン v{latest}",
      updateFeedbackCheckFailed: "確認失敗: {error}",
      updateFeedbackProcessing: "処理中...",
      updateFeedbackHttpFail: "リクエスト失敗 (HTTP {status})",
      updateFeedbackProbesSent: "更新指示を配信しました (epoch={epoch})。オンライン中のプローブは約 5 秒以内に自動更新されます。",
      updateFeedbackPanelAlreadyLatest: "現在のパネル v{version} はすでに最新 (v{latest}) です。",
      updateFeedbackPanelUpdated: "パネルを更新しました：v{from} -> v{to}。2.5 秒後に再読み込みします...",
      updateFeedbackActionsDispatched: "{workflow} のデプロイを起動しました ({ref})。完了後に自動再読み込みされます。",
      updateFeedbackNetworkError: "ネットワークエラーにより送信できませんでした。",
      updateFeedbackNeedToken: "先に INGEST_TOKEN を入力してください。",

      deployPanelAria: "新規プローブ追加",
      deploySectionTitle: "新規プローブ追加 · コマンドジェネレーター",
      deployNameLabel: "NODE_NAME // ノード名",
      deployNamePlaceholder: "例: tok-01",
      deployGroupLabel: "NODE_GROUP // グループ",
      deployGroupPlaceholder: "例: prod",
      deployIntervalLabel: "INTERVAL // 送信間隔",
      deployInterval5: "5 秒（既定・無料枠 約 4〜5 台）",
      deployInterval10: "10 秒（推奨・無料枠 約 10 台）",
      deployInterval15: "15 秒（節約・無料枠 15 台以上）",
      deployInterval30: "30 秒（低頻度・30 台以上）",
      deployPingModeLabel: "PING_MODE // 遅延計測",
      deployPingDefault: "標準 5 拠点（CN/HK/JP/US/EU）",
      deployPingNone: "Ping 計測を無効化（--ping none）",
      deployPingCustom: "カスタム計測先",
      deployPingCustomLabel: "PING_TARGETS // 計測先 (名前=IPまたはドメイン,カンマ区切り)",
      deployPingCustomPlaceholder: "例: Cloudflare=1.1.1.1,東京=150.65.7.130",
      deployTokenLabel: "INGEST_TOKEN // 認証キー（ブラウザ内のみで組み立て・送信しません）",
      deployTokenPlaceholder: "空欄の場合は <your-ingest-token> を残します",
      tokenShow: "表示",
      tokenHide: "隠す",
      deployAutoUpdateLabel: "バックグラウンド自動自己更新を有効にする（6 時間ごとに確認 + SHA-256 検証）",
      deployCnMirrorLabel: "中国本土ミラー加速（ミラー経由で install.sh を取得し複数フォールバックを有効化）",
      deployMirrorLabel: "CN_MIRROR // スクリプト取得ミラー",
      deployMirrorDefaultOpt: "gh-proxy.com（推奨）",
      deployMirrorCustomOpt: "カスタムプロキシ接頭辞",
      deployMirrorCustomLabel: "GH_PROXY // カスタムプロキシ URL",
      deployMirrorCustomPlaceholder: "例: https://gh-proxy.com",
      deploySnippetHead: "POSIX SH // 対象サーバーの root 端末で実行",
      copyCmd: "コマンドをコピー",
      copied: "コピーしました",
      copyFailed: "コピー失敗",
      deploySecurityNote: "SECURITY_NOTE: パネル URL は現在のドメインに自動一致します。トークンはブラウザメモリ外へ送信されません。",

      fleetSectionAria: "ノードテレメトリ一覧",
      fleetSectionTitle: "ノード状態一覧",
      emptyTitle: "オンラインプローブが検出されていません",
      emptyDesc: "主要な Linux サーバーやコンテナ環境（systemd・OpenRC・コンテナを自動判別）でワンクリック導入スクリプトを実行すると、CPU・メモリ・ディスク・トラフィック・TCP 接続数・多拠点 Ping 遅延をリアルタイム収集します。",
      emptySnippetHead: "ONE-CLICK // ワンクリック導入スクリプト",
      emptyCustomizeBtn: "設定を調整",

      colNode: "ノード / NODE",
      colCpu: "CPU",
      colMem: "メモリ / MEMORY",
      colDisk: "ディスク / DISK",
      colTraffic: "通信・累計 / TRAFFIC",
      colPing: "遅延 / PING",
      colLoadUptime: "負荷・稼働 / LOAD & UPTIME",
      cardCpu: "CPU",
      cardMem: "メモリ",
      cardDisk: "ディスク",
      cardTraffic: "通信・累計",
      cardPing: "遅延",
      cardLoad: "負荷・稼働",
      tableNoMatch: "条件に一致するノードが見つかりません。",

      nodeOfflineMeta: "オフライン · 最終報告 {ago}",
      nodeTrafficTotal: "累計 ↓ {rx} / ↑ {tx}",
      nodeUptimeShort: "稼働 {duration}",

      pingTimeout: "タイムアウト",
      pingChipTitle: "{name} ({target}) · {val} · ロス {loss}%",

      inspectorAria: "ノード詳細アーカイブ",
      inspectorSectionTitle: "ノード詳細",
      inspectorDefaultName: "ノード",
      prevNodeBtn: "前のノード",
      nextNodeBtn: "次のノード",
      removeNodeBtn: "ノード削除",
      closeArchiveBtn: "閉じる",
      removePrompt: "このノードの記録を完全削除するには INGEST_TOKEN を入力してください：",
      removeTokenPlaceholder: "INGEST_TOKEN を入力",
      removeConfirmBtn: "削除を確定",
      cancelBtn: "キャンセル",
      removeInvalidToken: "INGEST_TOKEN が無効なため削除を拒否しました。",
      removeHttpFail: "削除に失敗しました (HTTP {status})。",
      removeNetworkError: "ネットワークエラーにより削除できませんでした。",

      chartRangeLabel: "TIME_WINDOW // 期間",
      chartRangeAria: "グラフ表示期間",
      range5m: "5分",
      range1h: "1時間",
      range6h: "6時間",
      range24h: "24時間",
      chartPeakLabel: "ピーク",
      chartLoading: "LOADING // 履歴データ読込中...",
      chartRangeEmpty: "NO_DATA // 期間内データなし",
      chartComputeTitle: "CPU・メモリ推移",
      chartLegendCpu: "CPU",
      chartLegendMem: "メモリ",
      chartNetworkTitle: "リアルタイム通信量",
      chartLegendRx: "受信 RX",
      chartLegendTx: "送信 TX",
      chartPingTitle: "Ping 遅延推移",
      pingNotConfigured: "未設定",
      pingEmptyChart: "NO_PING_DATA // 遅延データなし",

      inspectorOnline: "オンライン稼働中",
      specRxTotal: "累計受信トラフィック (RX)",
      specTxTotal: "累計送信トラフィック (TX)",
      specTotalTraffic: "合計トラフィック",
      specNetRate: "リアルタイム通信速度",
      specCpu: "CPU コア・使用率",
      specCpuVal: "{cores} コア · {usage}%",
      specLoad: "ロードアベレージ (1 / 5 / 15m)",
      specMem: "物理メモリ",
      specSwap: "Swap",
      swapDisabled: "無効",
      specDisk: "ルートディスク",
      specTcp: "アクティブ TCP 接続",
      specUptime: "連続稼働時間",
      specUptimeVal: "{duration} · {ago}に報告",
      specProbeVersion: "プローブ版数",
      specNodeId: "ノード ID",
      specPingPrefix: "遅延 // {name}",
      specPingVal: "{rtt} · ロス {loss}% · {target}",

      durDaysHours: "{d}日 {h}時間",
      durHoursMins: "{h}時間 {m}分",
      durMinsSecs: "{m}分 {s}秒",
      durSecs: "{s}秒",
      agoSecs: "{n}秒前",
      agoMins: "{n}分前",
      agoHours: "{n}時間前",
      agoDays: "{n}日前",
    },
  };

  function readStorage(key) {
    try {
      return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      if (typeof localStorage === "undefined") return;
      if (value === null || value === "system") {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, value);
      }
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }

  function normalizeLocalePref(raw) {
    return typeof raw === "string" && VALID_LOCALE_PREFS.includes(raw) ? raw : "system";
  }

  function normalizeThemePref(raw) {
    return typeof raw === "string" && VALID_THEME_PREFS.includes(raw) ? raw : "system";
  }

  function detectLocale(langsInput) {
    const candidates = [];
    if (Array.isArray(langsInput)) {
      for (const item of langsInput) {
        if (typeof item === "string" && item.trim()) candidates.push(item.trim());
      }
    } else if (typeof langsInput === "string" && langsInput.trim()) {
      candidates.push(langsInput.trim());
    } else if (typeof navigator !== "undefined") {
      if (Array.isArray(navigator.languages)) {
        for (const item of navigator.languages) {
          if (typeof item === "string" && item.trim()) candidates.push(item.trim());
        }
      }
      if (typeof navigator.language === "string" && navigator.language.trim()) {
        candidates.push(navigator.language.trim());
      }
    }

    for (const raw of candidates) {
      const parts = raw.toLowerCase().replace(/_/g, "-").split("-").filter(Boolean);
      const primary = parts[0];
      if (!primary) continue;
      if (primary === "ja") return "ja";
      if (primary === "zh") {
        const isTrad = parts.some(
          (sub) => sub === "hant" || sub === "tw" || sub === "hk" || sub === "mo"
        );
        return isTrad ? "zh-TW" : "zh-CN";
      }
      if (primary === "en") return "en";
    }

    return "en";
  }

  function resolveLocale(pref, langsInput) {
    const normalized = normalizeLocalePref(pref);
    return normalized === "system" ? detectLocale(langsInput) : normalized;
  }

  function resolveTheme(pref) {
    const normalized = normalizeThemePref(pref);
    if (normalized === "prts" || normalized === "daylight") {
      return normalized;
    }
    try {
      if (
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-color-scheme: light)").matches
      ) {
        return "daylight";
      }
    } catch {
      // Fallback to dark theme
    }
    return "prts";
  }

  let currentLocalePref = normalizeLocalePref(readStorage(LANG_STORAGE_KEY));
  let currentLocale = resolveLocale(currentLocalePref);
  let currentThemePref = normalizeThemePref(readStorage(THEME_STORAGE_KEY));
  let currentTheme = resolveTheme(currentThemePref);

  function getLocale() {
    return currentLocale;
  }

  function getLocalePreference() {
    return currentLocalePref;
  }

  function setLocalePreference(pref, langsInput) {
    currentLocalePref = normalizeLocalePref(pref);
    writeStorage(LANG_STORAGE_KEY, currentLocalePref);
    currentLocale = resolveLocale(currentLocalePref, langsInput);
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.lang = currentLocale;
    }
    return currentLocale;
  }

  function refreshLocale(langsInput) {
    currentLocale = resolveLocale(currentLocalePref, langsInput);
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.lang = currentLocale;
    }
    return currentLocale;
  }

  function syncLocaleFromStorage(langsInput) {
    currentLocalePref = normalizeLocalePref(readStorage(LANG_STORAGE_KEY));
    return refreshLocale(langsInput);
  }

  function getThemePreference() {
    return currentThemePref;
  }

  function getResolvedTheme() {
    return currentTheme;
  }

  function applyTheme(pref, root) {
    const doc = root || (typeof document !== "undefined" ? document : null);
    if (pref !== undefined) {
      currentThemePref = normalizeThemePref(pref);
    }
    currentTheme = resolveTheme(currentThemePref);
    if (doc && doc.documentElement && typeof doc.documentElement.setAttribute === "function") {
      doc.documentElement.setAttribute("data-theme", currentTheme);
    }
    if (doc && typeof doc.querySelector === "function") {
      const meta = doc.querySelector('meta[name="theme-color"]');
      if (meta && THEME_META_COLORS[currentTheme]) {
        meta.setAttribute("content", THEME_META_COLORS[currentTheme]);
      }
    }
    if (doc && typeof doc.querySelectorAll === "function") {
      for (const btn of doc.querySelectorAll("[data-theme-pref]")) {
        const val = btn.getAttribute("data-theme-pref");
        btn.setAttribute("aria-pressed", val === currentThemePref ? "true" : "false");
      }
    }
    return currentTheme;
  }

  function syncThemeFromStorage(root) {
    currentThemePref = normalizeThemePref(readStorage(THEME_STORAGE_KEY));
    return applyTheme(currentThemePref, root);
  }

  function setThemePreference(pref, root) {
    const normalized = normalizeThemePref(pref);
    writeStorage(THEME_STORAGE_KEY, normalized);
    return applyTheme(normalized, root);
  }

  function tForLocale(locale, key, vars) {
    const dict = MESSAGES[locale] || MESSAGES.en;
    const raw = Object.prototype.hasOwnProperty.call(dict, key)
      ? dict[key]
      : Object.prototype.hasOwnProperty.call(MESSAGES.en, key)
      ? MESSAGES.en[key]
      : key;
    if (!vars) return raw;
    return raw.replace(/\{([A-Za-z0-9_]+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
    );
  }

  function t(key, vars) {
    return tForLocale(currentLocale, key, vars);
  }

  function tSystem(key, vars, langsInput) {
    return tForLocale(detectLocale(langsInput), key, vars);
  }

  const DEFAULT_PING_REGION_LABELS = {
    中国: "CN",
    香港: "HK",
    日本: "JP",
    美国: "US",
    欧洲: "EU",
  };

  function localizePingName(rawName) {
    if (typeof rawName !== "string") return "";
    return Object.prototype.hasOwnProperty.call(DEFAULT_PING_REGION_LABELS, rawName)
      ? DEFAULT_PING_REGION_LABELS[rawName]
      : rawName;
  }

  function applyDocumentI18n(root) {
    const doc = root || (typeof document !== "undefined" ? document : null);
    if (!doc) return;
    if (doc.documentElement) {
      doc.documentElement.lang = currentLocale;
    }
    if ("title" in doc) {
      doc.title = t("pageTitle");
    }
    if (typeof doc.querySelectorAll !== "function") return;
    for (const el of doc.querySelectorAll("[data-i18n]")) {
      const key = el.getAttribute("data-i18n");
      if (key) el.textContent = t(key);
    }
    for (const el of doc.querySelectorAll("[data-i18n-system]")) {
      const key = el.getAttribute("data-i18n-system");
      if (key) el.textContent = tSystem(key);
    }
    for (const el of doc.querySelectorAll("[data-i18n-html]")) {
      const key = el.getAttribute("data-i18n-html");
      if (key) el.innerHTML = t(key);
    }
    for (const el of doc.querySelectorAll("[data-i18n-placeholder]")) {
      const key = el.getAttribute("data-i18n-placeholder");
      if (key) el.setAttribute("placeholder", t(key));
    }
    for (const el of doc.querySelectorAll("[data-i18n-title]")) {
      const key = el.getAttribute("data-i18n-title");
      if (key) el.setAttribute("title", t(key));
    }
    for (const el of doc.querySelectorAll("[data-i18n-aria-label]")) {
      const key = el.getAttribute("data-i18n-aria-label");
      if (key) el.setAttribute("aria-label", t(key));
    }
  }

  // Zero-FOUC head bootstrap: apply saved/system theme & document lang before first paint
  if (typeof document !== "undefined") {
    if (document.documentElement) {
      document.documentElement.lang = currentLocale;
    }
    if ("title" in document) {
      document.title = t("pageTitle");
    }
    applyTheme(currentThemePref, document);
  }

  globalThis.PRTS_I18N = {
    SUPPORTED_LOCALES,
    VALID_LOCALE_PREFS,
    VALID_THEME_PREFS,
    LANG_STORAGE_KEY,
    THEME_STORAGE_KEY,
    THEME_META_COLORS,
    MESSAGES,
    detectLocale,
    resolveLocale,
    resolveTheme,
    getLocale,
    getLocalePreference,
    setLocalePreference,
    refreshLocale,
    syncLocaleFromStorage,
    getThemePreference,
    getResolvedTheme,
    setThemePreference,
    applyTheme,
    syncThemeFromStorage,
    localizePingName,
    t,
    tSystem,
    applyDocumentI18n,
  };
})();
