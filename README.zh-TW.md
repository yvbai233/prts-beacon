# PRTS Beacon

[![Release](https://img.shields.io/github/v/release/yvbai233/prts-beacon?style=flat-square&color=00b8d9)](https://github.com/yvbai233/prts-beacon/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/yvbai233/prts-beacon/build-probe.yml?branch=main&style=flat-square)](https://github.com/yvbai233/prts-beacon/actions/workflows/build-probe.yml)
[![License](https://img.shields.io/github/license/yvbai233/prts-beacon?style=flat-square)](LICENSE)
![Rust](https://img.shields.io/badge/Probe-Rust%20musl%20Static-f97316?style=flat-square)
![Cloudflare Workers](https://img.shields.io/badge/Panel-Cloudflare%20Workers-f38020?style=flat-square)

[简体中文](README.md) | **繁體中文** | [English](README.en.md) | [日本語](README.ja.md)

輕量、通用的跨發行版 **Linux 伺服器與容器**即時監控套件，搭配 **Cloudflare Workers** 無伺服器面板——單一靜態二進位探針開箱即用、零外部執行期相依，適用幾乎所有主流 Linux（實體機、VPS、虛擬機與 Docker / Podman / LXC 容器）；面板無需自備主機或外置資料庫，Cloudflare 免費方案即可穩定運行。

### 核心特色

- **全發行版通用的極輕靜態 Rust 探針（`probe/`）**：採用 `musl` 純靜態編譯（`x86_64` ~1.8 MB / `aarch64` ~1.5 MB），不依賴宿主機 `glibc` 版本或任何外部執行環境，可直接運行於 Debian / Ubuntu / RHEL / CentOS / Rocky / Alma / Arch / Alpine 等主流 Linux 發行版與精簡容器；無 Tokio / serde 相依，常駐記憶體僅約 **2–4 MB**，並支援 `cgroup v2` 自動辨識容器真實 CPU／記憶體配額。
- **零成本 Cloudflare 無伺服器面板（`panel/`）**：由 **Cloudflare Workers + Static Assets + 單一 SQLite Durable Object (`MonitorHub`) + WebSocket Hibernation API** 驅動，免費方案即可承載多台節點即時更新與 60 點歷史走勢。
- **標準 ICMP `ping` 多線延遲與遺失率監測**：獨立背景執行緒並行呼叫系統 `ping`（自動相容常見 `iputils` 與 `BusyBox` 實作），預設監測中國、香港、日本、美國、歐洲 5 地，採最近 20 次滑動視窗統計封包遺失率。
- **四語介面、雙主題切換與行動端原生感互動**：內建 **简体中文 / 繁體中文 / English / 日本語** 四套介面語言與 **PRTS 暗夜 / 精密白晝** 兩套主題，預設**跟隨系統**並支援頂欄隨時手動切換（`localStorage` 本機零閃爍記憶，零 Worker SSR 消耗）；手機端自動切換為零橫滑卡片矩陣與支援下拉手勢／返回鍵關閉的底部抽屜式節點檔案，且於 WebSocket 受阻時自動平滑降級為 5 秒 HTTP 輪詢。
- **端對端自動更新**：探針每 6 小時背景檢查新版並經 SHA-256 校驗與 `execv` 同 PID 無縫熱重啟（亦支援從面板一鍵推送 5 秒內全叢集升級）；面板提供 Workers Builds、無 CI 原地自我熱更新與 GitHub Actions 三種自動化方案。

---

## 一、3 分鐘快速上手（推薦路線）

### 步驟 1：30 秒網頁一鍵部署面板（免指令列）

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/yvbai233/prts-beacon/tree/main/panel)

1. 點擊上方 **Deploy to Cloudflare** 按鈕，登入 Cloudflare 並授權你的 GitHub 帳號（Cloudflare 會自動將儲存庫複製到你的帳號下，並建立 `MonitorHub` SQLite Durable Object）。
2. 在部署表單的 **`INGEST_TOKEN`** 欄位中，填入一段**自行產生的隨機高強度金鑰**（建議 32 字元以上，例如本機執行 `openssl rand -hex 32` 取得十六進位字串）。它既是探針回報資料的驗證金鑰，也是在網頁上移除節點與推送更新的管理權杖。
3. 確認部署即可上線。

> 若部署時不小心略過或填錯金鑰，開啟面板後上方會出現紅色 `[SETUP_REQUIRED]` 提示；前往 Cloudflare 控制台 **Workers & Pages → 你的 Worker → Settings → Variables and Secrets** 補上 `INGEST_TOKEN`（Secret）後重新整理頁面即可，無須重新部署。

### 步驟 2：綁定自訂網域（強烈建議）

預設分配的 `*.workers.dev` 網域在部分網路環境下可能受限，建議順手綁定自己的子網域：

1. 進入 Cloudflare 控制台 **Workers & Pages → 你的 Worker（預設 `pulse-monitor`）**。
2. 開啟 **Settings（設定）→ Domains & Routes（網域與路由）→ Add（新增）→ Custom Domain（自訂網域）**。
3. 輸入子網域（例如 `status.example.com`），等待數秒自動簽發 SSL 憑證即可存取。

### 步驟 3：一鍵接入第一台伺服器 / 容器

1. **最省心方式（推薦）**：開啟部署好的面板網頁，點擊右上角 **`+ 接入探針`**，依需求填寫節點名稱、分組、回報間隔、Ping 模式與 `INGEST_TOKEN`（若目標主機位於中國大陸，勾選 **中國大陸加速拉取** 即可透過鏡像拉取 `install.sh`；所有參數**僅在瀏覽器本機記憶體中拼接，絕不上傳或儲存任何金鑰**），點擊 **複製指令** 後至目標伺服器 `root` 終端機貼上執行即可。
2. **直接複製通用指令碼**：

```sh
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- \
  --url "https://status.example.com" \
  --token "<你的 INGEST_TOKEN>" \
  --name "node-01" \
  --group "default"
```

指令碼會自動辨識 `x86_64` / `aarch64` 架構、**自動偵測中國大陸地區並改走 GitHub 加速鏡像下載（多源自動回退 + ELF/SHA-256 校驗）**、清理殘留舊行程，並自動適配 **systemd**（Debian / Ubuntu / RHEL / CentOS / Rocky / Alma / Arch 等主流發行版）、**OpenRC** 或無 init 容器背景服務。

> **中國大陸伺服器拉取指令碼提示**：若目標主機直連 `raw.githubusercontent.com` 逾時，可直接替指令碼網址加上加速前綴（例如 `https://gh-proxy.com/https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh`）；進入指令碼後會自動偵測地區並加速下載二進位檔，亦可透過 `--gh-proxy <URL|none>`（環境變數 `GH_PROXY`）或 `--cn` / `--no-cn`（環境變數 `CN=true|false`）手動覆寫（同時傳入 `--cn --gh-proxy <URL>` 可將該鏡像置頂並保留多源回退）。

常用日常管理指令：

```sh
journalctl -u pulse-probe -f       # systemd 系統檢視即時日誌
tail -f /var/log/pulse-probe.log   # OpenRC / 容器檢視即時日誌

# 一鍵停止服務並解除安裝探針
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- --uninstall
```

---

## 二、Cloudflare 免費額度與回報間隔建議

Cloudflare Workers 免費版每日提供 **`100,000` 次** Worker 請求額度。前端 HTML / CSS / JS 全部由 Static Assets 邊緣 CDN 直接提供，完全不計入 Worker 呼叫配額。`MonitorHub` 單一執行個體最多支援 `256` 台節點、每台保留最近 `60` 點歷史走勢：

| `--interval` 回報間隔 | 單節點每日 Worker 請求數 | 免費版建議承載節點數 | 說明 |
| --- | --- | --- | --- |
| **`5` 秒（預設）** | `17,280` 次/日 | **4–5 台** | 即時感最強，適合少數主力主機 |
| **`10` 秒（推薦）** | `8,640` 次/日 | **約 10 台** | 兼顧靈敏度與額度餘裕 |
| **`15` 秒** | `5,760` 次/日 | **15+ 台** | 多主機叢集實用檔位 |
| **`30` 秒** | `2,880` 次/日 | **30+ 台** | 低頻巡檢、大型機群 |

> **小提示**：面板預設超過 20 秒未收到回報即判定為「離線」，因此將 `--interval` 調整至 `10` 或 `15` 秒仍會持續維持線上狀態；若超過 `20` 秒（例如 `30` 秒），節點會在兩次回報間隙短暫顯示離線。

---

## 三、自動更新機制（探針端 & 面板端）

### 1. 探針端自動更新（預設開啟）

`pulse-probe v1.1.0+` 內建純 Rust TLS 自更新模組，無任何外部 CLI 相依：

- **定期靜默巡檢與多源代理回退**：背景執行緒於啟動 `60–120` 秒後及每 `6` 小時檢查一次 GitHub `/releases/latest` 重新導向（繞過 API 速率限制）；遇到中國大陸節點或直連受阻時，自動透過內建多源加速代理檢查並回退下載（支援 `--update-proxy <URL|auto|none>` / `UPDATE_PROXY` / `GH_PROXY` / `CN` 覆寫）。
- **三重安全校驗 + 同 PID 熱重啟**：核對 `SHA256SUMS.txt` 中的 **SHA-256** 與 Linux ELF 魔數 → 對暫存檔執行 `--version` 煙霧測試 → 原子替換二進位檔並呼叫 `execv` 原地重啟，在 systemd / OpenRC / 容器 PID 1 下皆保持原 PID 不斷線。
- **全叢集即時推送**：點擊面板右上角版本按鈕（例如 `v1.3.2`）開啟 **系統與探針自動更新中心**，輸入 `INGEST_TOKEN` 後點擊 **推送探針立即更新**，線上探針將於下一次回報回應（通常 ≤ 5 秒）中同步觸發檢查並升級。
- **手動控制指令**：
  - 立即手動檢查更新一次：`/usr/local/bin/pulse-probe --self-update`
  - 停用自動更新：安裝或執行時加上 `--no-auto-update`（或環境變數 `AUTO_UPDATE=false`）

### 2. 面板端自動部署與更新（三選一）

面板亦內建**無感重載**：偵測到後端版本號提升後，已開啟的瀏覽器分頁會在 `1.5` 秒後自動重新整理以載入新版資源。可依需求任選以下一種更新方案：

| 方案 | 是否需儲存 Cloudflare API Token | 觸發時機 | 推薦情境 |
| --- | --- | --- | --- |
| **A. Fork + Cloudflare Workers Builds** | **否（零高權限金鑰）** | 推送 `main` 或每日排程同步上游時自動部署 | **最安全、最推薦**，測試也能於雲端一併跑完 |
| **B. Worker 無 CI 原地自我熱更新** | 是（Worker 內建 `CF_API_TOKEN`） | 每 6 小時 Cron 自動追新 Release，或點網頁按鈕 | 不想維護 Fork / GitHub Actions 的直裝使用者 |
| **C. GitHub Actions (`deploy-panel.yml`)** | 是（GitHub Secrets） | 打 `v*` 標籤或於 Actions 頁面手動觸發 | 習慣以 GitHub Actions 統一管理多環境的開發者 |

#### 方案 A：Cloudflare Workers Builds monorepo 正確欄位設定

不論是透過一鍵部署自動產生的儲存庫，或自行 Fork 後於 **Workers & Pages → 你的 Worker → Settings → Builds** 綁定 Git 儲存庫，關鍵設定如下（**未填根目錄將建置失敗**）：

- **生產分支（Production branch）**：`main`
- **建置指令（Build command）**：`npm run typecheck && npm test`（或留空）
- **部署指令（Deploy command）**：`npx wrangler deploy`（[panel/wrangler.toml](panel/wrangler.toml) 已內建 `keep_vars = true`，不會覆蓋既有 Secret）
- **預覽建置（Preview builds）**：**取消勾選**
- **進階設定 → 根目錄（Root directory）**：**必須填 `panel`**（因設定檔位於 `panel/` 子目錄下）
- **連線儲存後 → 建置監視路徑（Build watch paths）**：將包含路徑設為 **`panel/*`**，避免僅修改探針或 README 時觸發無意義的面板重新部署

> 啟用上游自動同步：前往你的 Fork 儲存庫 **Actions** 分頁啟用 [`Sync Fork with Upstream`](.github/workflows/sync-upstream.yml)，每日 UTC 04:00 會自動將上游 `main` 同步至你的 Fork 並觸發 Workers Builds 部署；亦可隨時手動點擊 GitHub 的 **Sync fork**。

#### 方案 B：Worker 無 CI 原地自我熱更新

1. 於 Cloudflare 建立僅具備該帳號 **Workers Scripts: Edit** 最小權限的 API Token。
2. 於 Worker 的 **Settings → Variables and Secrets** 新增：
   - `CF_API_TOKEN`（Secret，必填）
   - `CF_ACCOUNT_ID`（32 位元帳號 ID，必填）
   - `CF_WORKER_NAME`（選填，預設 `pulse-monitor`；若改過 Worker 名稱須保持一致）
   - `PANEL_AUTO_UPDATE`（選填，預設 `true`；設為 `false` 可停用每 6 小時 Cron 自動更新，僅保留手動按鈕）
3. Cron（`0 */6 * * *`）或於網頁更新中心點擊 **立即熱更新面板** 時，Worker 會從 GitHub Release 下載 `panel-bundle.json` 與 `SHA256SUMS.txt`，驗證 SHA-256 與 `MonitorHub` 繫結安全後直接原地升級並保留現有 Secret。

> **安全提醒**：此模式會將具修改 Worker 程式碼權限的 `CF_API_TOKEN` 置於 Worker 執行環境變數中。若對金鑰最小暴露面要求較高，請優先使用 **方案 A（Workers Builds）**。

#### 方案 C：GitHub Actions（`deploy-panel.yml`）

於 Fork 儲存庫 **Settings → Secrets and variables → Actions** 設定 `CLOUDFLARE_API_TOKEN` 與 `CLOUDFLARE_ACCOUNT_ID` 後，推送 `v*` 標籤或手動執行 [`.github/workflows/deploy-panel.yml`](.github/workflows/deploy-panel.yml) 即可自動執行測試與 `npx wrangler deploy --keep-vars`。若另為 Worker 設定具 `Actions: Read and write` 權限的 `GITHUB_DEPLOY_TOKEN`，便可從網頁更新中心直接按鈕觸發。

---

## 四、更多部署與建置方式（依需展開）

<details>
<summary>面板端：本機 CLI 手動部署 &amp; 啟用全站唯讀密碼保護（VIEW_TOKEN）</summary>

需要 Node.js 20+ 與 `npm`：

```sh
git clone https://github.com/yvbai233/prts-beacon.git
cd prts-beacon/panel
npm install

npx wrangler login
openssl rand -hex 32
npx wrangler secret put INGEST_TOKEN

# （選用）若不希望面板公開瀏覽，可增設存取密碼：
npx wrangler secret put VIEW_TOKEN

npm run deploy
```

驗證上線狀態：

```sh
curl -fsS https://status.example.com/api/health
# 預期回傳: {"ok":true,"version":"...","configured":true,"ts":...}
```

</details>

<details>
<summary>探針端：自訂 Ping 目標、離線安裝、手動部署、環境變數指令碼與原始碼編譯</summary>

#### 1. 自訂或關閉延遲探測（`--ping`）

探針預設並行呼叫系統 `ping` 偵測 5 個節點：`中国=101.6.15.130,香港=45.125.0.6,日本=150.65.7.130,美国=64.50.233.100,欧洲=145.220.21.40`（IPv6 目標自動加上 `-6`，逾時可透過 `--ping-timeout` 於 `200`–`5000` 毫秒間調整）。可於安裝時自訂標籤與主機：

```sh
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- \
  --url "https://status.example.com" \
  --token "<你的 INGEST_TOKEN>" \
  --name "tw-edge-01" \
  --group "prod" \
  --interval 10 \
  --ping "中華=168.95.1.1,香港=45.125.0.6,日本=150.65.7.130"
```

如需完全關閉 Ping 偵測，請傳入 `--ping none`。

#### 2. 無 GitHub 連線環境離線安裝（`--local`）

從 [GitHub Releases](https://github.com/yvbai233/prts-beacon/releases) 下載對應架構二進位檔並上傳至目標伺服器後執行：

```sh
curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh | sh -s -- \
  --local /tmp/pulse-probe-linux-amd64 \
  --url "https://status.example.com" \
  --token "<你的 INGEST_TOKEN>" \
  --name "internal-01"
```

#### 3. 手動下載靜態二進位檔 + `--token-file` 啟動

將金鑰置於權限 `600` 的獨立檔案，避免出現在 `ps` 行程清單中：

```sh
# ARM64 請將 amd64 替換為 arm64
wget -O /usr/local/bin/pulse-probe \
  https://github.com/yvbai233/prts-beacon/releases/latest/download/pulse-probe-linux-amd64
chmod +x /usr/local/bin/pulse-probe

# （選用）核對 SHA-256 校驗碼與本機採集測試
wget -qO- https://github.com/yvbai233/prts-beacon/releases/latest/download/SHA256SUMS.txt
sha256sum /usr/local/bin/pulse-probe
/usr/local/bin/pulse-probe --print

printf '%s\n' '<你的 INGEST_TOKEN>' > /etc/pulse-probe.token
chmod 600 /etc/pulse-probe.token

/usr/local/bin/pulse-probe \
  --url "https://status.example.com" \
  --token-file /etc/pulse-probe.token \
  --name "tw-edge-01" \
  --group "prod" \
  --interval 5
```

#### 4. 純環境變數部署（OpenRC / 無 init 容器選用指令碼）

除通用的 [`probe/install.sh`](probe/install.sh) 外，儲存庫另提供 [`probe/install-alpine.sh`](probe/install-alpine.sh) 供 OpenRC 系統或精簡容器透過純環境變數快速部署：

```sh
wget -O install-alpine.sh \
  https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install-alpine.sh

PANEL_URL="https://status.example.com" \
  INGEST_TOKEN="<你的 INGEST_TOKEN>" \
  NODE_NAME="edge-01" \
  NODE_GROUP="default" \
  sh ./install-alpine.sh

# 容器中作為 PID 1 前景執行可加上 FOREGROUND=1
FOREGROUND=1 PANEL_URL="https://status.example.com" \
  INGEST_TOKEN="<你的 INGEST_TOKEN>" NODE_NAME="pod-01" sh ./install-alpine.sh
```

#### 5. 本機從原始碼編譯純靜態 `musl` 二進位檔

```sh
cd probe
ARCH=$(uname -m)
TARGET="${ARCH}-unknown-linux-musl"
rustup target add "$TARGET"   # 若使用系統內建 musl 工具鏈可略過此行
RUSTFLAGS="-C target-feature=+crt-static" \
  cargo build --release --target "$TARGET"
install -m 755 "target/${TARGET}/release/pulse-probe" /usr/local/bin/pulse-probe
```

> 務必明確傳入 `--target <triple>`（例如 `x86_64-unknown-linux-musl`），避免 `RUSTFLAGS="-C target-feature=+crt-static"` 影響宿主機 proc-macro 編譯。

</details>

---

## 五、常見問題與排障（FAQ）

- **容器內 Ping 全部顯示 `--` 或 `100%` 逾時**：
  先在容器內執行 `ping -c 1 -W 2 1.1.1.1`。若出現 `ping: permission denied` 或 `Lacking privilege for icmp socket`，請於啟動容器時加上 `--cap-add=NET_RAW`、於宿主機放寬 `sysctl net.ipv4.ping_group_range="0 2147483647"`，或在探針傳入 `--ping none` 關閉 Ping。
- **在容器內執行探針時，監控的是容器本身還是宿主機？**
  預設會讀取 `/sys/fs/cgroup/`，回報容器自身分配到的 CPU 與記憶體上限。若希望透過容器內的探針監控整台宿主機，請以唯讀方式掛載宿主機 `/proc` 與根目錄 `/`，並設定環境變數 `HOST_PROC=/host/proc`、`HOST_ROOTFS=/host`、`HOST_OS_RELEASE=/host/etc/os-release`。
- **頁面上方出現 `[SETUP_REQUIRED]` 或探針報錯 `HTTP 401`**：
  檢查 Worker 的 **Variables and Secrets** 是否已設定 `INGEST_TOKEN` 且與探針傳入的金鑰完全一致（留意結尾勿多出引號或換行）。
- **已下線的伺服器如何從清單移除？**
  超過 `20` 秒未回報的節點會標記為離線。點擊該列開啟右側「節點詳細檔案」，點擊右上角 **移除節點** 並輸入 `INGEST_TOKEN` 即可徹底刪除紀錄。

---

## 六、架構與完整參數 / API 參考

```text
[任意 Linux 伺服器 / VPS / 容器節點]
   └─ pulse-probe (靜態 musl Rust 二進位檔 · /proc, cgroup v2, 系統 ping)
         │  HTTPS POST /api/ingest (Bearer INGEST_TOKEN，預設 5s)
         ▼
[Cloudflare Workers]
   ├─ Static Assets (/, /index.html, /styles.css, /i18n.js, /app.js -> 邊緣 CDN 直出)
   └─ Durable Object: MonitorHub (SQLite 儲存 · 60 點走勢 · WS Hibernation)
         ▲  WSS /api/ws (即時快照與 5s 增量推送)
         │
[瀏覽器儀表板（簡中 / 繁中 / 英 / 日自適應 · 裝置深淺雙主題 · 桌面/行動端自適應）]
```

<details>
<summary>儲存庫目錄結構與核心模組說明</summary>

```text
prts-beacon/
├── .github/workflows/
│   ├── build-probe.yml      # 面板校驗、panel-bundle.json 打包與雙架構靜態探針 Release 建置
│   ├── deploy-panel.yml     # v* 標籤或手動觸發時部署面板至 Cloudflare Workers
│   └── sync-upstream.yml    # Fork 儲存庫每日自動同步上游分支（選用）
├── panel/
│   ├── .dev.vars.example    # Cloudflare 一鍵部署表單 Secret 範本
│   ├── public/              # index.html / styles.css（裝置自適應雙主題）/ i18n.js（四語）/ app.js / _headers
│   ├── scripts/             # blake3.mjs 與 pack-panel-bundle.mjs 發行套件打包指令碼
│   ├── src/                 # Worker API 路由 (index.ts)、MonitorHub DO (hub.ts)、自更新 (self-update.ts)
│   ├── test/                # 單元測試 (hub.test.mjs)
│   └── wrangler.toml        # Workers、API 路由優先權、Cron 與 Durable Object 設定
├── probe/
│   ├── src/                 # main / metrics / ping / updater / 零配置 JSON 序列化
│   ├── install.sh           # 通用 Linux / 容器一鍵安裝與解除安裝指令碼（自動適配 systemd / OpenRC / 容器）
│   └── install-alpine.sh    # OpenRC / 無 init 容器環境變數安裝指令碼（選用）
├── README.md                # 简体中文文档
├── README.zh-TW.md          # 繁體中文文件
├── README.en.md             # English documentation
├── README.ja.md             # 日本語ドキュメント
├── CHANGELOG.md             # 版本更新日誌
└── LICENSE                  # AGPL-3.0 開源授權
```

</details>

<details>
<summary>探針端完整 CLI 參數與環境變數速查表</summary>

命令列參數優先權高於環境變數：

| CLI 參數 | 環境變數 | 必填 | 預設值 | 說明 |
| --- | --- | --- | --- | --- |
| `-u, --url <URL>` | `PANEL_URL` | 是* | — | 面板基礎位址（`https://` 或 `http://`；`--print` 時可略） |
| `-t, --token <TOKEN>` | `INGEST_TOKEN` | 是* | — | 回報 Bearer 金鑰（或改用 `--token-file`） |
| `--token-file <PATH>` | `INGEST_TOKEN_FILE` | 否 | — | 從權限 `600` 的檔案讀取 `INGEST_TOKEN` |
| `--id <ID>` | `NODE_ID` | 否 | 淨化後的主機名稱 | 節點唯一 ID（`[A-Za-z0-9][A-Za-z0-9._-]{0,63}`） |
| `-n, --name <NAME>` | `NODE_NAME` | 否 | `NODE_ID` | 面板顯示名稱（最多 64 字元） |
| `-g, --group <GROUP>` | `NODE_GROUP` | 否 | `"default"` | 節點分組標籤（最多 32 字元） |
| `-i, --interval <SECS>` | `REPORT_INTERVAL_SECS` | 否 | `5` | 回報週期秒數（`1`–`60`） |
| `-p, --ping <TARGETS>` | `PING_TARGETS` | 否 | `中国=101.6.15.130,香港=45.125.0.6,日本=150.65.7.130,美国=64.50.233.100,欧洲=145.220.21.40` | 逗號分隔的 Ping 目標（`標籤=主機` 或 `主機`，最多 `6` 個；傳 `none`/`off` 停用） |
| `--ping-timeout <MS>` | `PING_TIMEOUT_MS` | 否 | `2000` | 單次 Ping 逾時毫秒數（`200`–`5000`，傳給 `-W` 時無條件進位秒） |
| `--auto-update` / `--no-auto-update` | `AUTO_UPDATE` | 否 | `true` | 啟用或停用背景自動升級 |
| `--update-interval <SECS>` | `AUTO_UPDATE_INTERVAL_SECS` | 否 | `21600` | 背景檢查更新週期（`300`–`604800` 秒，預設 6 小時） |
| `--update-repo <OWNER/REPO>` | `UPDATE_REPO` | 否 | `yvbai233/prts-beacon` | 自更新檢查所用的 GitHub 儲存庫 |
| `--update-proxy <URL\|auto\|none>` | `UPDATE_PROXY` / `GH_PROXY` | 否 | `auto` | 自更新 GitHub 加速代理前綴（`auto` 自動地區判定並多源回退，`none` 強制直連；亦可由 `CN=true\|false` 控制） |
| `--self-update` | — | 否 | `false` | 立即檢查並更新目前二進位檔一次後結束 |
| `--once` | — | 否 | `false` | 回報一次後立即結束（測試連通性用） |
| `--print` | — | 否 | `false` | 在終端機列印一幀採樣 JSON 後結束 |
| `-V, --version` / `-h, --help` | — | 否 | — | 顯示版本號或說明資訊 |
| — | `HOST_PROC` | 否 | `"/proc"` | `/proc` 路徑 |
| — | `HOST_ROOTFS` | 否 | `"/"` | 磁碟與系統資訊根路徑 |
| — | `HOST_OS_RELEASE` | 否 | 自動偵測 | 明確指定 `os-release` 路徑 |
| — | `NET_IGNORE` | 否 | `lo,docker,veth,br-,cni,podman,flannel,cali,tunl` | 流量統計忽略的網卡前綴（逗號分隔） |

> [`probe/install.sh`](probe/install.sh) 另外提供安裝專用參數：`--repo <OWNER/REPO>`、`--gh-proxy <URL|auto|none>`（環境變數 `GH_PROXY`，自訂或關閉 GitHub 下載加速代理）、`--cn` / `--no-cn`（環境變數 `CN=true|false`，手動啟用或停用中國大陸鏡像加速）、`--bin <PATH>`（預設 `/usr/local/bin/pulse-probe`）、`--local <PATH>`（離線包安裝）、`--uninstall`（停止並解除安裝服務）。[`probe/install-alpine.sh`](probe/install-alpine.sh) 亦支援 `GH_PROXY` 與 `CN` 環境變數及自動地區判定。

</details>

<details>
<summary>面板端環境變數 / Secrets 與 HTTP · WebSocket API 速查表</summary>

#### 面板端環境變數與金鑰

| 變數名稱 | 類型 | 必填 | 預設值 | 說明 |
| --- | --- | --- | --- | --- |
| `INGEST_TOKEN` | Secret | 是 | — | 探針回報、刪除節點與管理操作共用的 Bearer 金鑰 |
| `VIEW_TOKEN` | Secret | 否 | — | 選用唯讀面板存取密碼（限制檢視節點、WebSocket 與更新狀態） |
| `CF_API_TOKEN` | Secret | 否 | — | 無 CI 自更新用 Token（需 `Workers Scripts: Edit`） |
| `CF_ACCOUNT_ID` | Env/Secret | 否 | — | 無 CI 自更新用 32 位元 Cloudflare 帳號 ID |
| `CF_WORKER_NAME` | Env | 否 | `"pulse-monitor"` | 無 CI 自更新目標 Worker 名稱 |
| `PANEL_AUTO_UPDATE` | Env | 否 | `"true"` | 設為 `"false"` 可停用 Cron 排程自更新 |
| `UPDATE_REPO` | Env | 否 | `"yvbai233/prts-beacon"` | 檢查新 Release 的 GitHub 儲存庫 |
| `GITHUB_DEPLOY_TOKEN` | Secret | 否 | — | 觸發 GitHub Actions `deploy-panel.yml` 部署面板 |
| `GITHUB_DEPLOY_REPO` / `_WORKFLOW` / `_REF` | Env | 否 | 上游 / `deploy-panel.yml` / `main` | 覆寫 GitHub Actions 觸發目標 |

#### API 端點

| 方法與路徑 | 驗證方式 | 說明 |
| --- | --- | --- |
| `GET /api/health` | 無 | 健康檢查，回傳 `{ ok, version, configured, ts }` |
| `GET /api/nodes` | 若設 `VIEW_TOKEN` 則需 Bearer | 取得節點清單、60 點歷史、`panel_version` 與 `probe_update_epoch` |
| `GET /api/ws` | 若設 `VIEW_TOKEN` 則需 Bearer 或子協定；限同源 | 即時推送初始 `snapshot` 與 5 秒增量 `update` |
| `GET /api/update/status` | 若設 `VIEW_TOKEN` 則需 Bearer | 查詢最新 Release、面板更新模式與最近一次自動更新紀錄 |
| `POST /api/update/probes` | 必須 `Authorization: Bearer <INGEST_TOKEN>` | 遞增 `probe_update_epoch`，通知線上探針於下一幀回報後立即自更新 |
| `POST /api/update/panel` | 必須 `Authorization: Bearer <INGEST_TOKEN>` | 執行無 CI 原地熱更新或觸發 GitHub Actions 部署（支援 `?force=1`） |
| `POST /api/ingest` | 必須 `Authorization: Bearer <INGEST_TOKEN>` | 接收探針遙測 JSON（上限 `16 KiB`），依需下發 `update_epoch` |
| `DELETE /api/nodes/:id` | 必須 `Authorization: Bearer <INGEST_TOKEN>` | 永久刪除指定節點與其歷史走勢紀錄 |

</details>

### 本機開發與開源授權

```sh
cd panel
npm run dev          # 啟動本機 Wrangler 開發伺服器
npm run typecheck    # TypeScript 型別檢查 (tsc --noEmit)
npm test             # 執行單元測試 (node --test)
npm run pack:bundle  # 建置無 CI 自更新發行套件 panel-bundle.json
```

版本歷程詳見 [`CHANGELOG.md`](CHANGELOG.md)。本專案以 **[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)** 授權開源。
