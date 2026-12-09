# PRTS Beacon

[![Release](https://img.shields.io/github/v/release/yvbai233/prts-beacon?style=flat-square&color=00b8d9)](https://github.com/yvbai233/prts-beacon/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/yvbai233/prts-beacon/build-probe.yml?branch=main&style=flat-square)](https://github.com/yvbai233/prts-beacon/actions/workflows/build-probe.yml)
[![License](https://img.shields.io/github/license/yvbai233/prts-beacon?style=flat-square)](LICENSE)
![Rust](https://img.shields.io/badge/Probe-Rust%20musl%20Static-f97316?style=flat-square)
![Cloudflare Workers](https://img.shields.io/badge/Panel-Cloudflare%20Workers-f38020?style=flat-square)

[简体中文](README.md) | **English** | [日本語](README.ja.md)

A real-time server telemetry suite built for lightweight Linux / Alpine / container hosts and serverless **Cloudflare Workers**. The agent has zero runtime dependencies, and the dashboard runs on the Cloudflare Free Plan with no origin VPS or external database required.

### Core Highlights

- **Ultra-light static Rust (`musl`) probe (`probe/`)**: Statically linked (`x86_64` ~1.8 MB / `aarch64` ~1.5 MB) with zero Tokio or serde runtime overhead, consuming ~**2–4 MB** RSS memory; automatically reads **cgroup v2** limits when running inside containers.
- **Zero-cost serverless panel (`panel/`)**: Powered by **Cloudflare Workers + Static Assets + a single SQLite Durable Object (`MonitorHub`) + WebSocket Hibernation API**, supporting real-time updates and 60-sample history charts on the Free Plan.
- **Standard ICMP `ping` latency & packet-loss monitoring**: A dedicated background worker runs system `ping` concurrently (compatible with Alpine BusyBox and Debian/Ubuntu `iputils`) across 5 default regions, tracking loss over a 20-sample sliding window without blocking telemetry reports.
- **Dual themes with cloud cross-device sync**: Switch between **PRTS Dark (`prts`)** and **Precision Daylight (`daylight`)**. Selection is stored in Durable Object SQLite, injected zero-FOUC on the first byte via `HTMLRewriter`, and broadcast live over WebSocket — **no cookies or `localStorage` used for theme**.
- **End-to-end auto-updates**: The probe checks GitHub Releases every 6 hours, verifies SHA-256 + ELF integrity, and hot-replaces itself via `execv` under the same PID (or updates fleet-wide within 5s from the web UI). The panel supports Cloudflare Workers Builds, zero-CI Worker self-update, or GitHub Actions.

---

## 1. 3-Minute Quickstart (Recommended Path)

### Step 1: Deploy the Panel in 30 Seconds (Browser Only)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/yvbai233/prts-beacon/tree/main/panel)

1. Click **Deploy to Cloudflare**, sign in, and authorize GitHub (Cloudflare automatically forks/clones the repo to your account and provisions the `MonitorHub` SQLite Durable Object).
2. In the **`INGEST_TOKEN`** field, enter a **strong random secret that you create** (32+ chars recommended, e.g. `openssl rand -hex 32`). Probes use this shared bearer token to push metrics, and you also enter it when deleting nodes or triggering updates in the dashboard.
3. Click deploy to go live.

> If you skipped `INGEST_TOKEN` during initial setup, a red `[SETUP_REQUIRED]` banner will appear at the top of the panel. Add `INGEST_TOKEN` as a Secret in Cloudflare Dashboard → **Workers & Pages → your Worker → Settings → Variables and Secrets** and refresh the page.

### Step 2: Bind a Custom Domain (Recommended)

Default `*.workers.dev` subdomains can be throttled or unreachable on certain networks. Binding your own domain takes seconds:

1. Open Cloudflare Dashboard → **Workers & Pages → your Worker (`pulse-monitor`)**.
2. Go to **Settings → Domains & Routes → Add → Custom Domain**.
3. Enter your subdomain (e.g. `status.example.com`) and wait a few seconds for automatic SSL issuance.

### Step 3: Connect Your First Linux / Alpine / Container Node

*(Note: Dashboard UI labels are currently in Simplified Chinese.)*

1. **Easiest way (Recommended)**: Open your deployed dashboard, click **`+ 接入探针`** (Add Probe) in the top-right bar, fill in node name, group, reporting interval, ping mode, and `INGEST_TOKEN` (for Mainland China hosts, check **中国大陆加速拉取** to fetch `install.sh` via an acceleration mirror; assembled purely in local browser memory — never uploaded), copy the generated command, and run it as `root` on your server.
2. **Or copy the universal one-liner directly**:

```sh
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- \
  --url "https://status.example.com" \
  --token "<your-ingest-token>" \
  --name "node-01" \
  --group "default"
```

The installer detects `x86_64` / `aarch64`, **auto-detects Mainland China hosts to download via GitHub acceleration mirrors (multi-mirror fallback + ELF/SHA-256 verification)**, stops any legacy/stale probe process, and configures **systemd** (Debian/Ubuntu/CentOS/Rocky/Alma), **OpenRC** (Alpine Linux), or a container background/foreground process automatically.

> **Mainland China network tip**: If `raw.githubusercontent.com` itself is unreachable on the host, prepend a GitHub mirror to the installer URL (e.g. `https://gh-proxy.com/https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh`). Once running, the script automatically detects CN hosts and accelerates binary downloads, or you can override manually with `--gh-proxy <URL|none>` (`GH_PROXY`) or `--cn` / `--no-cn` (`CN=true|false`; combine `--cn --gh-proxy <URL>` to prioritize that mirror with automatic fallback).

Common service commands:

```sh
journalctl -u pulse-probe -f       # Stream logs on systemd hosts
tail -f /var/log/pulse-probe.log   # Stream logs on OpenRC / containers

# Stop service and uninstall cleanly
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- --uninstall
```

---

## 2. Cloudflare Free Plan Quota & Interval Sizing

The Cloudflare Workers Free Plan includes **`100,000` Worker requests/day**. CSS and JS assets are served by Cloudflare Static Assets without consuming Worker invocations (only SSR HTML injection on `/` invokes the Worker). `MonitorHub` stores up to `256` nodes with `60` history samples each:

| `--interval` | Worker Requests / Node / Day | Comfortable Nodes on Free Plan | Notes |
| --- | --- | --- | --- |
| **`5s` (default)** | `17,280` | **4–5 nodes** | Fastest updates for small fleets |
| **`10s` (recommended)** | `8,640` | **~10 nodes** | Best balance of responsiveness and quota |
| **`15s`** | `5,760` | **15+ nodes** | Ideal for larger homelabs |
| **`30s`** | `2,880` | **30+ nodes** | Low-frequency monitoring for large fleets |

> **Note**: The dashboard marks a node offline when no report arrives for >20 seconds. Intervals up to `15s` stay continuously online; a `30s` interval will show brief offline gaps between reports.

---

## 3. Automatic Updates (Probes & Panel)

### 1. Probe Auto-Update (Enabled by Default)

`pulse-probe v1.1.0+` ships a zero-dependency pure-Rust TLS self-updater:

- **Scheduled background checks with CN proxy fallback**: Checks GitHub `/releases/latest` 302 redirects (avoiding GitHub API rate limits) `60–120s` after boot and every `6` hours thereafter. Mainland China hosts automatically use multi-mirror GitHub proxy fallback (configurable via `--update-proxy <URL|auto|none>`, `UPDATE_PROXY`, `GH_PROXY`, or `CN`).
- **Verified in-place replacement**: Verifies the downloaded ELF binary against `SHA256SUMS.txt` (**SHA-256**), runs `--version` on the temp file as a smoke test, atomically renames it into place, and calls `execv` — **upgrading in place under the exact same PID** on systemd, OpenRC, and container `PID 1`.
- **Instant cluster-wide push**: Click the version badge (e.g. `v1.2.0`) in the panel top bar to open the Update Center, enter `INGEST_TOKEN`, and click **`推送探针立即更新`** (Push Probe Update). Online probes receive the signal in their next `/api/ingest` response (≤ 5s) and upgrade immediately.
- **Manual / opt-out controls**:
  - Trigger one-shot self-update now: `/usr/local/bin/pulse-probe --self-update`
  - Disable auto-update: pass `--no-auto-update` (or set `AUTO_UPDATE=false`)

### 2. Panel Auto-Deploy & Updates (Choose 1 of 3 Modes)

The web UI also performs **seamless reload**: when WebSocket `snapshot` or `/api/nodes` reports a newer `panel_version`, open browser tabs automatically reload after `1.5s`.

| Mode | Requires Stored CF API Token | Trigger | Best For |
| --- | --- | --- | --- |
| **A. Fork + Cloudflare Workers Builds** | **No** | Pushes to `main` or daily upstream sync | **Best security & lowest maintenance**; runs TypeScript & unit tests cleanly |
| **B. Zero-CI Worker Self-Update** | Yes (`CF_API_TOKEN` in Worker) | Every 6h Cron or manual button in UI | Direct-deploy users without Fork/CI |
| **C. GitHub Actions (`deploy-panel.yml`)** | Yes (GitHub Secrets) | Pushing `v*` tags or manual dispatch | Custom GitHub CI pipelines |

#### Mode A: Exact Cloudflare Workers Builds Monorepo Settings

Whether created by the 1-Click Deploy button or linked manually via **Workers & Pages → your Worker → Settings → Builds**, configure the following (**missing Root directory causes build failure**):

- **Production branch**: `main`
- **Build command**: `npm run typecheck && npm test` (or leave blank)
- **Deploy command**: `npx wrangler deploy` ([panel/wrangler.toml](panel/wrangler.toml) sets `keep_vars = true`, preserving your secrets automatically)
- **Preview builds**: **Uncheck / Disable**
- **Advanced → Root directory (Path)**: **`panel`** *(required)*
- **After saving → Build watch paths**: Include **`panel/*`** (skips panel builds when only `probe/` or README files change)

> To sync upstream automatically: enable [`Sync Fork with Upstream`](.github/workflows/sync-upstream.yml) in your fork's **Actions** tab (runs daily at 04:00 UTC) or click **Sync fork** on GitHub anytime.

#### Mode B: Zero-CI Worker Self-Update

1. Create a scoped Cloudflare API Token with account-level **Workers Scripts: Edit** permission.
2. Add these variables in your Worker's **Settings → Variables and Secrets**:
   - `CF_API_TOKEN` (Secret, required)
   - `CF_ACCOUNT_ID` (32-char hex Account ID, required)
   - `CF_WORKER_NAME` (optional, default `pulse-monitor`)
   - `PANEL_AUTO_UPDATE` (optional, default `true`; set `"false"` to disable the 6-hour Cron while keeping the manual button)
3. On Cron (`0 */6 * * *`) or when clicking **`立即热更新面板`** (Hot-Update Panel Now), the Worker downloads `panel-bundle.json` and `SHA256SUMS.txt` from the latest GitHub Release, verifies SHA-256 and `MonitorHub` DO binding safety, and uploads assets + script via Cloudflare REST API while keeping secrets/bindings intact.

> **Security note**: Zero-CI mode stores a Worker-modifying `CF_API_TOKEN` inside the Worker environment. Prefer **Mode A (Workers Builds)** if you want stricter privilege isolation.

#### Mode C: GitHub Actions (`deploy-panel.yml`)

Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in your fork's **Settings → Secrets and variables → Actions** to deploy automatically on `v*` tags or manual runs of [`.github/workflows/deploy-panel.yml`](.github/workflows/deploy-panel.yml). Optionally set `GITHUB_DEPLOY_TOKEN` (`Actions: Read and write`) on the Worker to trigger it directly from the panel UI.

---

## 4. Alternative Deployment & Build Methods

<details>
<summary>Panel: Manual Wrangler CLI Deployment &amp; Optional Read-Only Password (VIEW_TOKEN)</summary>

Requires Node.js 20+ and `npm`:

```sh
git clone https://github.com/yvbai233/prts-beacon.git
cd prts-beacon/panel
npm install

npx wrangler login
openssl rand -hex 32
npx wrangler secret put INGEST_TOKEN

# Optional: protect read access to the dashboard with a viewer token
npx wrangler secret put VIEW_TOKEN

npm run deploy
```

Verify deployment:

```sh
curl -fsS https://status.example.com/api/health
# Expected: {"ok":true,"version":"...","configured":true,"ts":...}
```

</details>

<details>
<summary>Probe: Custom Ping Targets, Offline Install, Manual Binary, Alpine Script &amp; Building from Source</summary>

#### 1. Customize or Disable Ping Targets (`--ping`)

By default the probe pings 5 global IPv4 addresses concurrently (`中国=101.6.15.130,香港=45.125.0.6,日本=150.65.7.130,美国=64.50.233.100,欧洲=145.220.21.40`; IPv6 targets automatically pass `-6`). Override labels and hosts with `--ping` (e.g. English labels) or pass `--ping none` to disable:

```sh
(command -v curl >/dev/null 2>&1 && curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh || wget -qO- https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh) | sh -s -- \
  --url "https://status.example.com" \
  --token "<your-ingest-token>" \
  --name "tok-edge-01" \
  --group "prod" \
  --interval 10 \
  --ping "Cloudflare=1.1.1.1,Tokyo=150.65.7.130,US-West=64.50.233.100"
```

#### 2. Offline / Air-Gapped Installation (`--local`)

Upload the prebuilt binary from [GitHub Releases](https://github.com/yvbai233/prts-beacon/releases) to your server and run:

```sh
curl -fsSL https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh | sh -s -- \
  --local /tmp/pulse-probe-linux-amd64 \
  --url "https://status.example.com" \
  --token "<your-ingest-token>" \
  --name "internal-01"
```

#### 3. Manual Static Binary + `--token-file`

Keep the token out of process arguments (`ps`):

```sh
# Replace amd64 with arm64 on aarch64 hosts
wget -O /usr/local/bin/pulse-probe \
  https://github.com/yvbai233/prts-beacon/releases/latest/download/pulse-probe-linux-amd64
chmod +x /usr/local/bin/pulse-probe

# Optional: verify SHA-256 and print one local JSON telemetry frame
wget -qO- https://github.com/yvbai233/prts-beacon/releases/latest/download/SHA256SUMS.txt
sha256sum /usr/local/bin/pulse-probe
/usr/local/bin/pulse-probe --print

printf '%s\n' '<your-ingest-token>' > /etc/pulse-probe.token
chmod 600 /etc/pulse-probe.token

/usr/local/bin/pulse-probe \
  --url "https://status.example.com" \
  --token-file /etc/pulse-probe.token \
  --name "tok-edge-01" \
  --group "prod" \
  --interval 5
```

#### 4. Alpine Linux / Container Env-Var Script (`install-alpine.sh`)

[`probe/install-alpine.sh`](probe/install-alpine.sh) targets Alpine OpenRC and init-less containers:

```sh
wget -O install-alpine.sh \
  https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install-alpine.sh

PANEL_URL="https://status.example.com" \
  INGEST_TOKEN="<your-ingest-token>" \
  NODE_NAME="alpine-01" \
  NODE_GROUP="default" \
  sh ./install-alpine.sh

# Run as foreground container PID 1 with FOREGROUND=1
FOREGROUND=1 PANEL_URL="https://status.example.com" \
  INGEST_TOKEN="<your-ingest-token>" NODE_NAME="pod-01" sh ./install-alpine.sh
```

#### 5. Build Static `musl` Binary from Source

```sh
apk add --no-cache rust cargo build-base
cd probe
ARCH=$(uname -m)
RUSTFLAGS="-C target-feature=+crt-static" \
  cargo build --release --target "${ARCH}-unknown-linux-musl"
install -m 755 "target/${ARCH}-unknown-linux-musl/release/pulse-probe" /usr/local/bin/pulse-probe
```

> Always pass an explicit `--target <triple>` (e.g. `x86_64-unknown-linux-musl`) so `RUSTFLAGS="-C target-feature=+crt-static"` does not break host proc-macro builds.

</details>

---

## 5. FAQ & Troubleshooting

- **Ping metrics show `--` or `100%` timeout inside containers**:
  Run `ping -c 1 -W 2 1.1.1.1` inside the container. If it reports `permission denied` or `Lacking privilege for icmp socket`, start the container with `--cap-add=NET_RAW`, configure `sysctl net.ipv4.ping_group_range="0 2147483647"` on the host, or pass `--ping none` to disable ping monitoring.
- **Monitoring the host vs. container quota**:
  When running inside a container, `pulse-probe` automatically reads `/sys/fs/cgroup/` so CPU cores and memory limits match the container's cgroup v2 quota. To monitor the underlying host from inside a container instead, mount the host `/proc` and `/` read-only and set `HOST_PROC=/host/proc`, `HOST_ROOTFS=/host`, and `HOST_OS_RELEASE=/host/etc/os-release`.
- **`[SETUP_REQUIRED]` banner or Probe `HTTP 401`**:
  Verify that `INGEST_TOKEN` is configured in Cloudflare Worker **Settings → Variables and Secrets** and matches the probe's `--token` / `--token-file` cleanly (with no trailing quotes or whitespace).
- **Removing offline/retired nodes**:
  Nodes quiet for >20 seconds display as offline. Click the node row to open the inspector drawer, click **`移除节点`** (Remove Node) at the top right, and enter `INGEST_TOKEN`.
- **Theme switch temporarily reverts with an `HTTP 503` notice right after deployment**:
  During Cloudflare's default `deferred` Durable Object code rollover (typically 1–5 minutes while active probes report every 5s), theme writes safely return `503` and roll back cleanly with a notice banner. Wait a couple of minutes for the DO instance to roll over, then theme switches persist across all devices.

---

## 6. Architecture, Configuration & API Reference

```text
[Linux / Alpine / Podman Host]
   └─ pulse-probe (static musl Rust binary · /proc, cgroup v2, system ping)
         │  HTTPS POST /api/ingest (Bearer INGEST_TOKEN, 5s default)
         ▼
[Cloudflare Workers]
   ├─ SSR HTML (/ & /index.html -> HTMLRewriter injects cloud data-theme)
   ├─ Static Assets (/styles.css, /app.js -> edge CDN)
   └─ Durable Object: MonitorHub (SQLite · 60-point history · theme state · WS Hibernation)
         ▲  WSS /api/ws (snapshot, 5s incremental updates & live theme sync)
         │
[Web Dashboard (PRTS Dark & Precision Daylight · Desktop & Mobile Responsive)]
```

<details>
<summary>Repository Structure</summary>

```text
prts-beacon/
├── .github/workflows/
│   ├── build-probe.yml      # Panel checks, panel-bundle.json packing & amd64/arm64 static release
│   ├── deploy-panel.yml     # Optional GitHub Actions deployment on v* tags or manual run
│   └── sync-upstream.yml    # Optional daily upstream sync workflow for forks
├── panel/
│   ├── .dev.vars.example    # 1-Click Deploy secret prompt template
│   ├── public/              # index.html / styles.css (dual themes) / app.js / _headers
│   ├── scripts/             # blake3.mjs & pack-panel-bundle.mjs release bundler
│   ├── src/                 # Worker router & SSR (index.ts), MonitorHub DO (hub.ts), self-update
│   ├── test/                # Unit tests (hub.test.mjs)
│   └── wrangler.toml        # Workers, SSR routes, Cron trigger & Durable Object bindings
├── probe/
│   ├── src/                 # main / metrics / ping / updater / zero-alloc json serializer
│   ├── install.sh           # Universal Linux / Alpine / container installer & uninstaller
│   └── install-alpine.sh    # Env-var based Alpine OpenRC / container installer
├── README.md                # Simplified Chinese README
├── README.en.md             # English README
├── README.ja.md             # Japanese README
├── CHANGELOG.md             # Release changelog
└── LICENSE                  # AGPL-3.0 License
```

</details>

<details>
<summary>Complete Probe CLI Flags &amp; Environment Variables</summary>

CLI flags take precedence over environment variables:

| CLI Flag | Environment Variable | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `-u, --url <URL>` | `PANEL_URL` | Yes* | — | Panel base URL (`https://` or `http://`; optional with `--print`) |
| `-t, --token <TOKEN>` | `INGEST_TOKEN` | Yes* | — | Ingest bearer secret (or use `--token-file`) |
| `--token-file <PATH>` | `INGEST_TOKEN_FILE` | No | — | Read `INGEST_TOKEN` from a chmod `600` file |
| `--id <ID>` | `NODE_ID` | No | Sanitized hostname | Unique node ID (`[A-Za-z0-9][A-Za-z0-9._-]{0,63}`) |
| `-n, --name <NAME>` | `NODE_NAME` | No | `NODE_ID` | Display name shown in the dashboard (max 64 chars) |
| `-g, --group <GROUP>` | `NODE_GROUP` | No | `"default"` | Group tag (max 32 chars) |
| `-i, --interval <SECS>` | `REPORT_INTERVAL_SECS` | No | `5` | Telemetry report interval (`1`–`60` seconds) |
| `-p, --ping <TARGETS>` | `PING_TARGETS` | No | `中国=101.6.15.130,香港=45.125.0.6,日本=150.65.7.130,美国=64.50.233.100,欧洲=145.220.21.40` | Comma-separated ICMP ping targets (`LABEL=HOST` or `HOST`, max `6`; `none`/`off` disables) |
| `--ping-timeout <MS>` | `PING_TIMEOUT_MS` | No | `2000` | Per-target timeout in ms (`200`–`5000`; rounded up to whole seconds for `-W`) |
| `--auto-update` / `--no-auto-update` | `AUTO_UPDATE` | No | `true` | Enable or disable background self-updates |
| `--update-interval <SECS>` | `AUTO_UPDATE_INTERVAL_SECS` | No | `21600` | Auto-update check interval (`300`–`604800`s, default 6h) |
| `--update-repo <OWNER/REPO>` | `UPDATE_REPO` | No | `yvbai233/prts-beacon` | GitHub repository checked for releases |
| `--update-proxy <URL\|auto\|none>` | `UPDATE_PROXY` / `GH_PROXY` | No | `auto` | GitHub proxy prefix for self-updates (`auto` detects CN with multi-mirror fallback, `none` forces direct; also honors `CN=true\|false`) |
| `--self-update` | — | No | `false` | Check & update binary once immediately, then exit |
| `--once` | — | No | `false` | Send a single report and exit (connectivity test) |
| `--print` | — | No | `false` | Print one JSON telemetry frame to stdout and exit |
| `-V, --version` / `-h, --help` | — | No | — | Show version or CLI help |
| — | `HOST_PROC` | No | `"/proc"` | Path to `/proc` |
| — | `HOST_ROOTFS` | No | `"/"` | Root path for `statvfs` disk metrics and OS detection |
| — | `HOST_OS_RELEASE` | No | Auto-detect | Explicit path to `os-release` |
| — | `NET_IGNORE` | No | `lo,docker,veth,br-,cni,podman,flannel,cali,tunl` | Interface prefixes excluded from traffic stats (comma-separated) |

> [`probe/install.sh`](probe/install.sh) also supports installer flags `--repo <OWNER/REPO>`, `--gh-proxy <URL|auto|none>` (`GH_PROXY`), `--cn` / `--no-cn` (`CN=true|false`), `--bin <PATH>` (default `/usr/local/bin/pulse-probe`), `--local <PATH>`, and `--uninstall`. [`probe/install-alpine.sh`](probe/install-alpine.sh) supports automatic Mainland China detection plus `GH_PROXY` and `CN` environment overrides.

</details>

<details>
<summary>Panel Environment Variables, Secrets &amp; HTTP/WebSocket API Reference</summary>

#### Panel Environment Variables & Secrets

| Name | Kind | Required | Default | Purpose |
| --- | --- | --- | --- | --- |
| `INGEST_TOKEN` | Secret | Yes | — | Bearer secret shared across probe ingest, node deletion, and update triggers |
| `VIEW_TOKEN` | Secret | No | — | Optional read-only password gating dashboard APIs, WebSocket, and `/api/theme` |
| `CF_API_TOKEN` | Secret | No | — | Cloudflare Token (`Workers Scripts: Edit`) for zero-CI self-update |
| `CF_ACCOUNT_ID` | Env/Secret | No | — | 32-char Cloudflare Account ID for zero-CI self-update |
| `CF_WORKER_NAME` | Env | No | `"pulse-monitor"` | Worker name targeted by zero-CI self-update |
| `PANEL_AUTO_UPDATE` | Env | No | `"true"` | Set `"false"` to disable the 6h Cron self-update trigger |
| `UPDATE_REPO` | Env | No | `"yvbai233/prts-beacon"` | Upstream GitHub repository for release checks |
| `GITHUB_DEPLOY_TOKEN` | Secret | No | — | Token (`Actions: Read and write`) to dispatch `deploy-panel.yml` from UI |
| `GITHUB_DEPLOY_REPO` / `_WORKFLOW` / `_REF` | Env | No | upstream / `deploy-panel.yml` / `main` | Overrides GitHub Actions workflow dispatch target |

#### HTTP & WebSocket Endpoints

| Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | None | Health check returning `{ ok, version, configured, ts }` |
| `GET /api/nodes` | `VIEW_TOKEN` Bearer (if configured) | Returns current nodes, 60-point history, `panel_version`, `probe_update_epoch`, and `theme` |
| `GET /api/ws` | `VIEW_TOKEN` Bearer or subprotocol (if set); same-origin | Streams initial `snapshot` (including `theme`), 5s `update` frames, and live `{ type: "theme", theme }` events |
| `GET /api/theme` | `VIEW_TOKEN` Bearer (if configured) | Reads the persisted UI theme (`"prts"` or `"daylight"`) |
| `PUT` / `POST /api/theme` | Same-origin `Origin` + `application/json` + optional `VIEW_TOKEN` | Validates, persists theme in DO SQLite, and broadcasts across open clients (returns `503` during DO rollover) |
| `GET /api/update/status` | `VIEW_TOKEN` Bearer (if configured) | Returns latest GitHub Release check, panel update mode, and last update record |
| `POST /api/update/probes` | `Authorization: Bearer <INGEST_TOKEN>` | Bumps DO `probe_update_epoch` so online probes self-update on next report |
| `POST /api/update/panel` | `Authorization: Bearer <INGEST_TOKEN>` | Runs zero-CI self-update or dispatches GitHub Actions deploy (supports `?force=1`) |
| `POST /api/ingest` | `Authorization: Bearer <INGEST_TOKEN>` | Accepts probe JSON telemetry (max `16 KiB`) and returns `update_epoch` when set |
| `DELETE /api/nodes/:id` | `Authorization: Bearer <INGEST_TOKEN>` | Permanently deletes a node and its stored history |

</details>

### Local Development & License

```sh
cd panel
npm run dev          # Start local Wrangler dev server
npm run typecheck    # TypeScript check (tsc --noEmit)
npm test             # Run unit tests (node --test)
npm run pack:bundle  # Build panel-bundle.json for zero-CI self-updates
```

See [`CHANGELOG.md`](CHANGELOG.md) for release notes. Licensed under **[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)**.
