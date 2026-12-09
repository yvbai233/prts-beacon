# PRTS Beacon

[![Release](https://img.shields.io/github/v/release/yvbai233/prts-beacon?style=flat-square&color=00b8d9)](https://github.com/yvbai233/prts-beacon/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/yvbai233/prts-beacon/build-probe.yml?branch=main&style=flat-square)](https://github.com/yvbai233/prts-beacon/actions/workflows/build-probe.yml)
[![License](https://img.shields.io/github/license/yvbai233/prts-beacon?style=flat-square)](LICENSE)
![Rust](https://img.shields.io/badge/Probe-Rust%20musl%20Static-f97316?style=flat-square)
![Cloudflare Workers](https://img.shields.io/badge/Panel-Cloudflare%20Workers-f38020?style=flat-square)

[简体中文](README.md) | [English](README.en.md) | **日本語**

軽量 Linux / Alpine / コンテナ環境とサーバーレスの **Cloudflare Workers** 向けに設計されたリアルタイムサーバー監視スイートです。プローブは外部ランタイム不要、管理パネルもオリジン VPS や外部データベース不要で、Cloudflare 無料プランのまま運用できます。

### 主な特徴

- **超軽量な静的 Rust (`musl`) プローブ（`probe/`）**：完全静的リンク（`x86_64` 約 1.8 MB / `aarch64` 約 1.5 MB）、Tokio・serde 依存ゼロで常駐メモリはわずか **2〜4 MB**。コンテナ内では **cgroup v2** の CPU・メモリ上限を自動認識します。
- **Cloudflare 無料プラン対応のサーバーレス構成（`panel/`）**：**Cloudflare Workers + Static Assets + 単一 SQLite Durable Object (`MonitorHub`) + WebSocket Hibernation API** で動作し、リアルタイム更新と直近 60 点の履歴グラフを無料枠で維持できます。
- **標準 ICMP `ping` による多拠点遅延・パケットロス監視**：独立したバックグラウンドスレッドでシステムの `ping` を並列実行（Alpine BusyBox / Debian・Ubuntu `iputils` 両対応）。標準で 5 拠点を計測し、直近 20 回ウィンドウでロス率を算出します。
- **デュアルテーマ & サーバー側クロスデバイス永続化**：**PRTS ダーク（`prts`）** と **精密デイライト（`daylight`）** の 2 テーマを搭載。選択テーマは Durable Object SQLite に保存され、`HTMLRewriter` により初回 HTML 応答へちらつきなく（Zero-FOUC）注入、さらに WebSocket で開いている別端末へも即時同期されます（**Cookie や `localStorage` は一切使用しません**）。
- **プローブ・パネル双方の自動更新**：プローブは 6 時間ごとに GitHub Release を確認し、SHA-256 検証後に同一 PID のまま `execv` で無停止自己更新します（Web パネルから 5 秒以内の即時一斉配信も可能）。パネルも Workers Builds、Zero-CI 自己更新、GitHub Actions の 3 方式に対応しています。

---

## 1. 3 分クイックスタート（推奨手順）

### ステップ 1：ブラウザだけで 30 秒デプロイ

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/yvbai233/prts-beacon/tree/main/panel)

1. 上の **Deploy to Cloudflare** ボタンをクリックし、Cloudflare にサインインして GitHub 連携を許可します（リポジトリの複製と `MonitorHub` SQLite Durable Object が自動作成されます）。
2. **`INGEST_TOKEN`** 欄に、**ご自身で決めた強力なランダム文字列**（32 文字以上推奨。例：`openssl rand -hex 32`）を入力します。プローブが計測値を送信する際の認証キー兼、画面上でノード削除・更新配信を行う管理パスワードになります。
3. デプロイを確定して公開します。

> 初期入力をスキップした場合は画面上部に赤い `[SETUP_REQUIRED]` バナーが表示されます。Cloudflare ダッシュボードの **Workers & Pages → 該当 Worker → Settings → Variables and Secrets** から `INGEST_TOKEN`（Secret）を追加して再読み込みしてください。

### ステップ 2：独自ドメインの割り当て（推奨）

デフォルトの `*.workers.dev` サブドメインはネットワーク環境によって通信が制限される場合があるため、独自サブドメインの設定をおすすめします。

1. Cloudflare ダッシュボードの **Workers & Pages → 対象 Worker（標準では `pulse-monitor`）** を開きます。
2. **Settings（設定）→ Domains & Routes → Add → Custom Domain** を選択します。
3. `status.example.com` などのドメインを入力すると、数秒で SSL 証明書が自動発行されます。

### ステップ 3：最初の Linux / Alpine / コンテナノードを接続

*(補足：現在の Web 画面表記は簡体字中国語です。該当ボタンの日本語訳を併記しています。)*

1. **最も簡単な方法（推奨）**：デプロイしたパネルを開き、右上の **`+ 接入探针`**（プローブ追加）をクリックして、ノード名・グループ・送信間隔・Ping 設定・`INGEST_TOKEN` を入力します（中国本土サーバーでは **中国大陆加速拉取** にチェックを入れるとミラー経由の `install.sh` 取得コマンドが生成されます。コマンドは**ブラウザ内のローカルメモリのみで組み立てられ、トークンは一切送信・保存されません**）。生成されたコマンドをコピーし、監視対象サーバーの `root` 端末でそのまま実行してください。
2. **直接コマンドを使う場合**：

```sh
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- \
  --url "https://status.example.com" \
  --token "<あなたの INGEST_TOKEN>" \
  --name "node-01" \
  --group "default"
```

インストーラーが `x86_64` / `aarch64` を自動判別し、**中国本土サーバーを自動検知して GitHub 加速ミラー経由で取得（複数ミラー自動フォールバック + ELF/SHA-256 検証）**、旧プロセスを停止したうえで **systemd**（Debian / Ubuntu / CentOS / Rocky / Alma）、**OpenRC**（Alpine Linux）、またはコンテナ常駐プロセスとして自動登録します。

> **中国本土環境でのヒント**：`raw.githubusercontent.com` 自体へ接続しづらい場合は、スクリプト URL の先頭にミラーを付与して取得できます（例：`https://gh-proxy.com/https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh`）。実行後は地域を自動判定してバイナリを加速ダウンロードし、`--gh-proxy <URL|none>`（環境変数 `GH_PROXY`）や `--cn` / `--no-cn`（環境変数 `CN=true|false`）で手動制御も可能です（`--cn --gh-proxy <URL>` 併用で指定ミラーを最優先しつつフォールバックを維持）。

よく使う管理コマンド：

```sh
journalctl -u pulse-probe -f       # systemd 環境でのログ確認
tail -f /var/log/pulse-probe.log   # OpenRC / コンテナ環境でのログ確認

# サービス停止とアンインストール
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- --uninstall
```

---

## 2. Cloudflare 無料プラン上限と送信間隔の目安

Cloudflare Workers 無料プランの上限は **1 日 `100,000` リクエスト**です。CSS / JS は Static Assets CDN から配信され Worker 呼び出し回数を消費しません（`/` の SSR テーマ注入のみ Worker を通過）。`MonitorHub` 1 インスタンスで最大 `256` ノード・各 `60` 点の履歴を保持できます：

| `--interval` 送信間隔 | 1 ノードあたり日次リクエスト数 | 無料枠での快適運用台数 | 用途の目安 |
| --- | --- | --- | --- |
| **`5` 秒（既定）** | `17,280` 回/日 | **4〜5 台** | リアルタイム重視の少数ホスト向け |
| **`10` 秒（推奨）** | `8,640` 回/日 | **約 10 台** | 応答性と無料枠のバランスが最適 |
| **`15` 秒** | `5,760` 回/日 | **15 台以上** | 中規模クラスター向け |
| **`30` 秒** | `2,880` 回/日 | **30 台以上** | 大規模ノードの低頻度監視向け |

> **メモ**：画面では最終報告から 20 秒超で「オフライン」表示になります。`15` 秒間隔までは常時オンライン表示となり、`30` 秒間隔では送信合間に一時的なオフライン表示が入ります。

---

## 3. 自動更新（プローブ & パネル）

### 1. プローブ自動更新（標準で有効）

`pulse-probe v1.1.0+` には外部 CLI に依存しない純 Rust 製 TLS 自動更新エンジンが組み込まれています。

- **バックグラウンド定期確認と中国本土プロキシフォールバック**：起動 `60〜120` 秒後（ジッター付き）およびその後 `6` 時間ごとに、GitHub API レート制限を回避しつつ `/releases/latest` のリダイレクト先を確認します。中国本土環境では自動的に複数ミラーのプロキシフォールバックを使用します（`--update-proxy <URL|auto|none>`・`UPDATE_PROXY`・`GH_PROXY`・`CN` で制御可能）。
- **厳格な検証と無停止 `execv` 置換**：`SHA256SUMS.txt` による **SHA-256** と ELF ヘッダー検証 → 一時ファイルでの `--version` スモークテスト → アトミックリネームと `execv` により、systemd / OpenRC / コンテナ `PID 1` いずれでも**同じ PID のまま無停止アップグレード**します。
- **パネルからの一斉即時更新**：画面右上のバージョンボタン（例：`v1.2.0`）から自動更新センターを開き、`INGEST_TOKEN` を入力して **`推送探针立即更新`**（プローブ更新を配信）を押すと、オンライン中の全プローブが次回 `/api/ingest` 応答（通常 5 秒以内）で即座に更新を開始します。
- **手動実行・無効化**：
  - 即時手動更新を 1 回実行：`/usr/local/bin/pulse-probe --self-update`
  - 自動更新を無効化：インストール／起動時に `--no-auto-update`（または環境変数 `AUTO_UPDATE=false`）を指定

### 2. パネル自動更新（3 方式から選択）

パネルも WebSocket `snapshot` や `/api/nodes` でバックエンドの版数変化を検知すると、`1.5` 秒後に開いているブラウザを自動リロードして最新版 UI を読み込みます。

| 方式 | CF API トークン保管 | 更新トリガー | おすすめ対象 |
| --- | --- | --- | --- |
| **A. Fork + Cloudflare Workers Builds** | **不要（トークンレス）** | `main` への push または日次上流同期 | **最も安全・高信頼**（テストも自動実行可能） |
| **B. Zero-CI Worker 自己更新** | 必要（Worker 内 `CF_API_TOKEN`） | 6 時間ごとの Cron または画面ボタン | Fork や GitHub Actions を管理したくない場合 |
| **C. GitHub Actions (`deploy-panel.yml`)** | 必要（GitHub Secrets） | `v*` タグ push または手動実行 | 独自の GitHub CI ワークフローに組み込みたい場合 |

#### 方式 A：Cloudflare Workers Builds のモノレポ推奨設定

ワンクリックデプロイで自動作成された環境、またはご自身の Fork を **Workers & Pages → Worker → Settings → Builds** から接続する場合は、以下を設定してください（**ルートディレクトリ未設定だと失敗します**）：

- **Production branch（本番ブランチ）**：`main`
- **Build command（ビルドコマンド）**：`npm run typecheck && npm test`（空欄でも可）
- **Deploy command（デプロイコマンド）**：`npx wrangler deploy`（[panel/wrangler.toml](panel/wrangler.toml) で `keep_vars = true` が有効なため既存の Secret は消えません）
- **Preview builds（プレビュービルド）**：**チェックを外して無効化**
- **Advanced → Root directory / 路径**：**必ず `panel` を指定**
- **接続後の設定 → Build watch paths**：Include に **`panel/*`** を指定（プローブや README だけの更新時にパネルを再ビルドしないため）

> 上流への自動追従：Fork リポジトリの **Actions** タブで [`Sync Fork with Upstream`](.github/workflows/sync-upstream.yml) を有効にすると、毎日 UTC 04:00 に自動で上流 `main` を取り込み、そのまま Workers Builds が再デプロイします（GitHub 画面から手動 **Sync fork** も可能です）。

#### 方式 B：Zero-CI Worker 自己更新

1. Cloudflare で該当アカウントの **Workers Scripts: Edit** 権限のみを持つ API Token を発行します。
2. Worker の **Settings → Variables and Secrets** に以下を追加します：
   - `CF_API_TOKEN`（Secret・必須）
   - `CF_ACCOUNT_ID`（32 桁アカウント ID・必須）
   - `CF_WORKER_NAME`（任意・既定 `pulse-monitor`）
   - `PANEL_AUTO_UPDATE`（任意・既定 `true`。`false` にすると 6 時間ごとの Cron を止め、画面ボタンの手動更新のみ有効になります）
3. Cron（`0 */6 * * *`）または画面の **`立即热更新面板`**（今すぐホットアップデート）を押すと、最新 Release から `panel-bundle.json` と `SHA256SUMS.txt` を取得・検証し、`MonitorHub` バインディング保持を確認したうえで Cloudflare REST API 経由で自己更新します。

> **セキュリティ注意**：方式 B は Worker コードを変更可能な `CF_API_TOKEN` を Worker の環境変数に保存します。権限分離を重視する場合は **方式 A（Workers Builds）** を優先してください。

#### 方式 C：GitHub Actions（`deploy-panel.yml`）

Fork リポジトリの **Settings → Secrets and variables → Actions** に `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を登録すると、`v*` タグの push または [`.github/workflows/deploy-panel.yml`](.github/workflows/deploy-panel.yml) の手動実行でテストと `npx wrangler deploy --keep-vars` が走ります。さらに Worker 側に `GITHUB_DEPLOY_TOKEN`（`Actions: Read and write`）を設定すると画面ボタンからも起動できます。

---

## 4. その他のデプロイ・ビルド方法

<details>
<summary>パネル側：ローカル CLI 手動デプロイ &amp; 閲覧パスワード（VIEW_TOKEN）の有効化</summary>

Node.js 20+ と `npm` が必要です：

```sh
git clone https://github.com/yvbai233/prts-beacon.git
cd prts-beacon/panel
npm install

npx wrangler login
openssl rand -hex 32
npx wrangler secret put INGEST_TOKEN

# （任意）ダッシュボードの閲覧にも認証をかけたい場合
npx wrangler secret put VIEW_TOKEN

npm run deploy
```

動作確認：

```sh
curl -fsS https://status.example.com/api/health
# 期待値: {"ok":true,"version":"...","configured":true,"ts":...}
```

</details>

<details>
<summary>プローブ側：Ping 先のカスタマイズ、オフライン導入、手動配置、Alpine 用スクリプト、ソースビルド</summary>

#### 1. Ping 監視先の変更・無効化（`--ping`）

既定では 5 拠点（`中国=101.6.15.130,香港=45.125.0.6,日本=150.65.7.130,美国=64.50.233.100,欧洲=145.220.21.40`。IPv6 には `-6` を自動付与）を並列監視します。日本語ラベルや独自ホストを指定する場合や無効化（`--ping none`）する場合は以下のように指定します：

```sh
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- \
  --url "https://status.example.com" \
  --token "<あなたの INGEST_TOKEN>" \
  --name "tok-edge-01" \
  --group "prod" \
  --interval 10 \
  --ping "Cloudflare=1.1.1.1,東京=150.65.7.130,米国=64.50.233.100"
```

#### 2. GitHub へ接続できない環境へのオフライン導入（`--local`）

[GitHub Releases](https://github.com/yvbai233/prts-beacon/releases) からバイナリを手動取得して対象サーバーへ転送したうえで実行します：

```sh
curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh | sh -s -- \
  --local /tmp/pulse-probe-linux-amd64 \
  --url "https://status.example.com" \
  --token "<あなたの INGEST_TOKEN>" \
  --name "internal-01"
```

#### 3. 静的バイナリの手動ダウンロード + `--token-file` 起動

`ps` コマンド等で引数からトークンが漏れないよう、`600` 権限ファイル経由で読み込めます：

```sh
# ARM64 環境では amd64 を arm64 に置き換えてください
wget -O /usr/local/bin/pulse-probe \
  https://github.com/yvbai233/prts-beacon/releases/latest/download/pulse-probe-linux-amd64
chmod +x /usr/local/bin/pulse-probe

# （任意）SHA-256 検証とローカル 1 フレーム計測テスト
wget -qO- https://github.com/yvbai233/prts-beacon/releases/latest/download/SHA256SUMS.txt
sha256sum /usr/local/bin/pulse-probe
/usr/local/bin/pulse-probe --print

printf '%s\n' '<あなたの INGEST_TOKEN>' > /etc/pulse-probe.token
chmod 600 /etc/pulse-probe.token

/usr/local/bin/pulse-probe \
  --url "https://status.example.com" \
  --token-file /etc/pulse-probe.token \
  --name "tok-edge-01" \
  --group "prod" \
  --interval 5
```

#### 4. Alpine Linux / コンテナ向け環境変数インストーラー（`install-alpine.sh`）

[`probe/install-alpine.sh`](probe/install-alpine.sh) は Alpine OpenRC と init なしコンテナ向けの環境変数ベーススクリプトです：

```sh
wget -O install-alpine.sh \
  https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install-alpine.sh

PANEL_URL="https://status.example.com" \
  INGEST_TOKEN="<あなたの INGEST_TOKEN>" \
  NODE_NAME="alpine-01" \
  NODE_GROUP="default" \
  sh ./install-alpine.sh

# コンテナの PID 1 フォアグラウンド実行には FOREGROUND=1 を付与
FOREGROUND=1 PANEL_URL="https://status.example.com" \
  INGEST_TOKEN="<あなたの INGEST_TOKEN>" NODE_NAME="pod-01" sh ./install-alpine.sh
```

#### 5. ソースコードから完全静的 `musl` バイナリをビルド

```sh
apk add --no-cache rust cargo build-base
cd probe
ARCH=$(uname -m)
RUSTFLAGS="-C target-feature=+crt-static" \
  cargo build --release --target "${ARCH}-unknown-linux-musl"
install -m 755 "target/${ARCH}-unknown-linux-musl/release/pulse-probe" /usr/local/bin/pulse-probe
```

> `RUSTFLAGS="-C target-feature=+crt-static"` がホスト用 proc-macro ビルドへ影響しないよう、必ず明示的に `--target <triple>`（例：`x86_64-unknown-linux-musl`）を指定してください。

</details>

---

## 5. よくある質問・トラブルシューティング（FAQ）

- **コンテナ内で Ping がすべて `--` または `100%` タイムアウトになる**
  コンテナ内で `ping -c 1 -W 2 1.1.1.1` を試してください。`permission denied` や `Lacking privilege for icmp socket` が出る場合は、コンテナ起動時に `--cap-add=NET_RAW` を与えるか、ホスト側で `sysctl net.ipv4.ping_group_range="0 2147483647"` を設定してください（無効化する場合は `--ping none`）。
- **コンテナ内から監視した際、コンテナ自身とホスト全体のどちらの数値が出る？**
  標準では `/sys/fs/cgroup/` を参照し、コンテナに割り当てられた cgroup v2 上限ベースの CPU・メモリを表示します。ホスト全体を監視したい場合はホストの `/proc` と `/` を読み取り専用でマウントし、`HOST_PROC=/host/proc`・`HOST_ROOTFS=/host`・`HOST_OS_RELEASE=/host/etc/os-release` を設定してください。
- **`[SETUP_REQUIRED]` バナーまたはプローブの `HTTP 401` エラーが出る**
  Cloudflare Worker の **Settings → Variables and Secrets** に `INGEST_TOKEN` が正しく設定されているか、プローブ側の `--token` / `--token-file` に余分な引用符や改行が含まれていないか確認してください。
- **撤去済み・オフラインノードを一覧から削除したい**
  20 秒以上報告のないノードはオフライン表示になります。対象行をクリックして詳細パネルを開き、右上の **`移除节点`**（ノード削除）を押して `INGEST_TOKEN` を入力すると SQLite から完全に削除されます。
- **パネル更新直後にテーマを切り替えると `HTTP 503` 通知が出て元に戻る**
  `wrangler deploy` 直後は Cloudflare Durable Object の標準 `deferred` ローリング切り替え（5 秒ごとにプローブ通信がある場合、最大 1〜5 分程度）が進行中のため、安全のため `503` を返します。数分待ってから切り替えると全デバイスに永続保存されます。

---

## 6. アーキテクチャ・設定パラメータ・API リファレンス

```text
[Linux / Alpine / Podman ノード]
   └─ pulse-probe (静的 musl Rust バイナリ · /proc, cgroup v2, システム ping)
         │  HTTPS POST /api/ingest (Bearer INGEST_TOKEN, 既定 5 秒)
         ▼
[Cloudflare Workers]
   ├─ SSR HTML (/ & /index.html -> HTMLRewriter でクラウド上の data-theme を注入)
   ├─ Static Assets (/styles.css, /app.js -> エッジ CDN 配信)
   └─ Durable Object: MonitorHub (SQLite · 60 点履歴 · テーマ永続化 · WS Hibernation)
         ▲  WSS /api/ws (初回スナップショット・5 秒差分更新・テーマ即時同期)
         │
[Web ダッシュボード（PRTS ダーク / 精密デイライト対応・デスクトップ/モバイル両対応）]
```

<details>
<summary>リポジトリ構成</summary>

```text
prts-beacon/
├── .github/workflows/
│   ├── build-probe.yml      # パネル検証、panel-bundle.json 生成、静的プローブ Release 公開
│   ├── deploy-panel.yml     # v* タグまたは手動実行時の Cloudflare Workers デプロイ（任意）
│   └── sync-upstream.yml    # Fork 用日次上流同期ワークフロー（任意）
├── panel/
│   ├── .dev.vars.example    # ワンクリックデプロイ用 Secret テンプレート
│   ├── public/              # index.html / styles.css（2 テーマ）/ app.js / _headers
│   ├── scripts/             # blake3.mjs と pack-panel-bundle.mjs バンドル生成スクリプト
│   ├── src/                 # Worker ルーティング・SSR (index.ts)、MonitorHub DO (hub.ts)、自己更新
│   ├── test/                # ユニットテスト (hub.test.mjs)
│   └── wrangler.toml        # Workers、SSR ルート優先設定、Cron、Durable Object 設定
├── probe/
│   ├── src/                 # main / metrics / ping / updater / ゼロアロケーション JSON シリアライザ
│   ├── install.sh           # 汎用 Linux / Alpine / コンテナ向け導入・削除スクリプト
│   └── install-alpine.sh    # 環境変数ベースの Alpine OpenRC / コンテナ向けスクリプト
├── README.md                # 簡体字中国語版ドキュメント
├── README.en.md             # English README
├── README.ja.md             # 日本語ドキュメント
├── CHANGELOG.md             # 変更履歴
└── LICENSE                  # AGPL-3.0 ライセンス
```

</details>

<details>
<summary>プローブ CLI オプション・環境変数一覧</summary>

コマンドライン引数は環境変数より優先されます：

| CLI 引数 | 環境変数 | 必須 | 既定値 | 説明 |
| --- | --- | --- | --- | --- |
| `-u, --url <URL>` | `PANEL_URL` | はい* | — | パネルのベース URL（`https://` または `http://`、`--print` 時は省略可） |
| `-t, --token <TOKEN>` | `INGEST_TOKEN` | はい* | — | 送信認証用 Bearer トークン（または `--token-file`） |
| `--token-file <PATH>` | `INGEST_TOKEN_FILE` | いいえ | — | `600` 権限ファイルから `INGEST_TOKEN` を読み込み |
| `--id <ID>` | `NODE_ID` | いいえ | 整形済みホスト名 | 一意のノード ID（`[A-Za-z0-9][A-Za-z0-9._-]{0,63}`） |
| `-n, --name <NAME>` | `NODE_NAME` | いいえ | `NODE_ID` | 画面表示名（最大 64 文字） |
| `-g, --group <GROUP>` | `NODE_GROUP` | いいえ | `"default"` | グループタグ（最大 32 文字） |
| `-i, --interval <SECS>` | `REPORT_INTERVAL_SECS` | いいえ | `5` | 送信間隔秒数（`1`〜`60`） |
| `-p, --ping <TARGETS>` | `PING_TARGETS` | いいえ | `中国=101.6.15.130,香港=45.125.0.6,日本=150.65.7.130,美国=64.50.233.100,欧洲=145.220.21.40` | カンマ区切りの ICMP Ping 対象（`ラベル=ホスト` または `ホスト`、最大 `6` 件、`none`/`off` で無効） |
| `--ping-timeout <MS>` | `PING_TIMEOUT_MS` | いいえ | `2000` | 1 回のタイムアウト ms（`200`〜`5000`、`-W` へは切り上げ秒で渡す） |
| `--auto-update` / `--no-auto-update` | `AUTO_UPDATE` | いいえ | `true` | バックグラウンド自動自己更新の有効／無効 |
| `--update-interval <SECS>` | `AUTO_UPDATE_INTERVAL_SECS` | いいえ | `21600` | 自動更新チェック間隔（`300`〜`604800` 秒、既定 6 時間） |
| `--update-repo <OWNER/REPO>` | `UPDATE_REPO` | いいえ | `yvbai233/prts-beacon` | リリース確認対象の GitHub リポジトリ |
| `--update-proxy <URL\|auto\|none>` | `UPDATE_PROXY` / `GH_PROXY` | いいえ | `auto` | 自己更新用 GitHub プロキシ接頭辞（`auto` は地域自動判定 + 複数ミラーフォールバック、`none` で直結、`CN=true\|false` にも対応） |
| `--self-update` | — | いいえ | `false` | 即座に 1 回だけ自己更新を確認・適用して終了 |
| `--once` | — | いいえ | `false` | 1 回のみ送信して終了（疎通・認証確認用） |
| `--print` | — | いいえ | `false` | 計測 JSON 1 フレームを標準出力に表示して終了 |
| `-V, --version` / `-h, --help` | — | いいえ | — | バージョンまたはヘルプを表示 |
| — | `HOST_PROC` | いいえ | `"/proc"` | `/proc` のパス |
| — | `HOST_ROOTFS` | いいえ | `"/"` | `statvfs` と OS 判定に使うルートパス |
| — | `HOST_OS_RELEASE` | いいえ | 自動検出 | `os-release` ファイルの明示指定 |
| — | `NET_IGNORE` | いいえ | `lo,docker,veth,br-,cni,podman,flannel,cali,tunl` | 通信量集計から除外する NIC プレフィックス（カンマ区切り） |

> [`probe/install.sh`](probe/install.sh) には追加で `--repo <OWNER/REPO>`、`--gh-proxy <URL|auto|none>`（環境変数 `GH_PROXY`）、`--cn` / `--no-cn`（環境変数 `CN=true|false`）、`--bin <PATH>`（既定 `/usr/local/bin/pulse-probe`）、`--local <PATH>`、`--uninstall` オプションがあります。[`probe/install-alpine.sh`](probe/install-alpine.sh) も自動地域判定および `GH_PROXY` / `CN` 環境変数に対応しています。

</details>

<details>
<summary>パネル環境変数・Secrets および HTTP / WebSocket API 一覧</summary>

#### パネル環境変数 / Secrets

| 変数名 | 種別 | 必須 | 既定値 | 役割 |
| --- | --- | --- | --- | --- |
| `INGEST_TOKEN` | Secret | はい | — | 計測値送信、ノード削除、更新トリガー共通の Bearer キー |
| `VIEW_TOKEN` | Secret | いいえ | — | 閲覧 API・WebSocket・`/api/theme` を保護する任意の閲覧パスワード |
| `CF_API_TOKEN` | Secret | いいえ | — | Zero-CI 自己更新用トークン（`Workers Scripts: Edit`） |
| `CF_ACCOUNT_ID` | Env/Secret | いいえ | — | Zero-CI 自己更新用の 32 桁 Cloudflare アカウント ID |
| `CF_WORKER_NAME` | Env | いいえ | `"pulse-monitor"` | Zero-CI 自己更新の対象 Worker 名 |
| `PANEL_AUTO_UPDATE` | Env | いいえ | `"true"` | `"false"` 指定で 6 時間ごとの Cron 自動更新を停止 |
| `UPDATE_REPO` | Env | いいえ | `"yvbai233/prts-beacon"` | Release 確認先の GitHub リポジトリ |
| `GITHUB_DEPLOY_TOKEN` | Secret | いいえ | — | パネル UI から `deploy-panel.yml` を起動するための GitHub トークン |
| `GITHUB_DEPLOY_REPO` / `_WORKFLOW` / `_REF` | Env | いいえ | 上流 / `deploy-panel.yml` / `main` | GitHub Actions 起動先の上書き設定 |

#### HTTP・WebSocket エンドポイント

| エンドポイント | 認証 | 概要 |
| --- | --- | --- |
| `GET /api/health` | 不要 | ヘルスチェック（`{ ok, version, configured, ts }`） |
| `GET /api/nodes` | `VIEW_TOKEN` 設定時は Bearer 必須 | 全ノード最新状態、60 点履歴、`panel_version`、`probe_update_epoch`、`theme` を取得 |
| `GET /api/ws` | `VIEW_TOKEN` 設定時は Bearer またはサブプロトコル；同一 Origin 制限 | 初回 `snapshot`（`theme` 含む）、5 秒ごとの差分 `update`、テーマ同期 `{ type: "theme", theme }` を配信 |
| `GET /api/theme` | `VIEW_TOKEN` 設定時は Bearer 必須 | サーバー側で保持中のテーマ（`"prts"` / `"daylight"`）を取得 |
| `PUT` / `POST /api/theme` | 同一 `Origin` + `application/json` + 任意の `VIEW_TOKEN` | テーマを検証し SQLite に永続化、接続中の全端末へブロードキャスト（DO 切り替え中は `503`） |
| `GET /api/update/status` | `VIEW_TOKEN` 設定時は Bearer 必須 | 最新 GitHub Release 状況、パネル更新方式、直近の自動更新履歴を返す |
| `POST /api/update/probes` | `Authorization: Bearer <INGEST_TOKEN>` | `probe_update_epoch` を更新し、全オンラインプローブへ即時自己更新を通知 |
| `POST /api/update/panel` | `Authorization: Bearer <INGEST_TOKEN>` | Zero-CI 自己更新または GitHub Actions デプロイを実行（`?force=1` 対応） |
| `POST /api/ingest` | `Authorization: Bearer <INGEST_TOKEN>` | プローブの JSON 計測値（上限 `16 KiB`）を受信し、更新指示があれば `update_epoch` を返却 |
| `DELETE /api/nodes/:id` | `Authorization: Bearer <INGEST_TOKEN>` | 指定ノードとその履歴データを完全に削除 |

</details>

### ローカル開発・ライセンス

```sh
cd panel
npm run dev          # ローカル Wrangler 開発サーバー起動
npm run typecheck    # TypeScript 型チェック (tsc --noEmit)
npm test             # ユニットテスト実行 (node --test)
npm run pack:bundle  # Zero-CI 自己更新用バンドル panel-bundle.json を生成
```

変更履歴は [`CHANGELOG.md`](CHANGELOG.md) をご覧ください。本プロジェクトは **[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)** のもとで公開されています。
