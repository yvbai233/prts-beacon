# Pulse Monitor

Real-time server telemetry suite designed for minimal host footprint and serverless edge aggregation:

- **`probe/`**: Standalone static Rust (`musl`) binary (`pulse-probe-linux-amd64` / `pulse-probe-linux-arm64`, ~2–3 MB binary, ~2–4 MB RSS, zero runtime dependencies, zero Tokio/serde overhead). Runs directly on Alpine Linux or inside an Alpine Podman environment, with automatic **cgroup v2** CPU/memory quota awareness and concurrent standard `ping` latency/loss monitoring.
- **`panel/`**: Cloudflare Workers dashboard using **Workers Static Assets** + a single **Durable Object (`MonitorHub`)** backed by **SQLite** and the **WebSocket Hibernation API** (compatible with the Cloudflare Workers Free Plan).

## Architecture

```text
[Alpine Linux / Alpine Podman Environment]
   └─ pulse-probe (standalone static Rust musl binary, reads /proc & cgroup v2)
         │  HTTPS POST /api/ingest (Bearer INGEST_TOKEN, every 5s)
         ▼
[Cloudflare Workers]
   ├─ Static Assets (/ -> public/index.html, styles.css, app.js)
   └─ Durable Object: MonitorHub (SQLite + 60-pt history + WebSocket Hibernation)
         ▲  WSS /api/ws (real-time snapshots & updates)
         │
[Browser Dashboard (PRTS Tactical UI)]
```

---

## 1. Deploy the Panel to Cloudflare Workers

Prerequisites: Node.js 20+ and a Cloudflare account (Free Plan works).

```sh
cd panel
npm install
npx wrangler login
```

Set the required ingest secret (and optional dashboard read token):

```sh
# Required: shared Bearer token used by probes and node deletion
npx wrangler secret put INGEST_TOKEN

# Optional: set if you want to require a token to view the dashboard
npx wrangler secret put VIEW_TOKEN
```

Deploy:

```sh
npm run deploy
```

Wrangler prints your Workers URL, e.g. `https://pulse-monitor.<subdomain>.workers.dev` (recommended: bind a Custom Domain in Cloudflare Workers settings).

---

## 2. Build & Run the Static Probe Binary

### Option A: Download Prebuilt Binary from GitHub Releases (Recommended)

Pushing to `main`/`master` triggers [`.github/workflows/build-probe.yml`](.github/workflows/build-probe.yml), which compiles and verifies statically-linked `musl` binaries for both `x86_64` and `aarch64`, publishing them to **GitHub Releases (`latest`)** and workflow artifacts:

- `pulse-probe-linux-amd64`
- `pulse-probe-linux-arm64`
- `SHA256SUMS.txt`

On your Alpine Linux host or inside an Alpine Podman container:

```sh
# x86_64 (for ARM64, replace amd64 with arm64)
wget -O /usr/local/bin/pulse-probe \
  https://github.com/<owner>/<repo>/releases/latest/download/pulse-probe-linux-amd64
chmod +x /usr/local/bin/pulse-probe

# Run directly via CLI flags
/usr/local/bin/pulse-probe \
  --url "https://status.yourdomain.com" \
  --token "<your-ingest-token>" \
  --name "alpine-edge-01" \
  --group "prod" \
  --interval 5
```

Or install & run as an OpenRC service (or background daemon inside minimal containers) with [`probe/install-alpine.sh`](probe/install-alpine.sh):

```sh
REPO="<owner>/<repo>" \
  PANEL_URL="https://status.yourdomain.com" \
  INGEST_TOKEN="<your-ingest-token>" \
  NODE_NAME="alpine-edge-01" \
  NODE_GROUP="prod" \
  sh ./probe/install-alpine.sh
```

### Option B: Compile Locally on Alpine Linux

```sh
apk add --no-cache rust cargo build-base
cd probe
RUSTFLAGS="-C target-feature=+crt-static" cargo build --release
install -m 755 target/release/pulse-probe /usr/local/bin/pulse-probe
```

### Cgroup v2 Support Inside Podman / Container Environments

When running directly inside an Alpine Podman container with `--memory` or `--cpus` limits, `pulse-probe` automatically detects `/sys/fs/cgroup/memory.max` and `/sys/fs/cgroup/cpu.max` so reported CPU/memory capacity and usage reflect the container's assigned quota (while still reading host metrics seamlessly if unbounded or when pointed at mounted `/proc` via `HOST_PROC`).

---

## Probe CLI Options & Environment Variables

CLI flags take precedence over environment variables:

| CLI Flag | Env Variable | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `-u, --url` | `PANEL_URL` | Yes | — | Base URL of the Cloudflare Workers panel (`https://` or `http://`) |
| `-t, --token` | `INGEST_TOKEN` | Yes* | — | Bearer token matching the Worker secret `INGEST_TOKEN` (*or `--token-file`) |
| `--token-file` | `INGEST_TOKEN_FILE` | No | — | File path containing the ingest token |
| `--id` | `NODE_ID` | No | Sanitized hostname | Unique stable node ID (`[A-Za-z0-9][A-Za-z0-9._-]{0,63}`) |
| `-n, --name` | `NODE_NAME` | No | `NODE_ID` | Display name in dashboard |
| `-g, --group` | `NODE_GROUP` | No | `"default"` | Group filter tag |
| `-i, --interval` | `REPORT_INTERVAL_SECS` | No | `5` | Reporting interval in seconds (`1`–`60`; `5s` uses ~69,120 req/day for 4 servers on the 100k/day Cloudflare Free Plan) |
| `-p, --ping` | `PING_TARGETS` | No | `CF=1.1.1.1,AliDNS=223.5.5.5,Google=8.8.8.8` | Comma-separated ICMP `ping` targets (`LABEL=HOST` or `HOST`, max 6; set `none` to disable) |
| `--ping-timeout` | `PING_TIMEOUT_MS` | No | `2000` | Per-check `ping` timeout in ms (`200`–`5000`, rounded up to seconds for `-W`) |
| — | `HOST_PROC` | No | `"/proc"` | `/proc` mount path |
| — | `HOST_ROOTFS` | No | `"/"` | Root filesystem path (used for `statvfs` & `os-release`) |
| — | `HOST_OS_RELEASE` | No | Auto-detected | Explicit path to `os-release` |
| — | `NET_IGNORE` | No | `lo,docker,veth,br-,cni,podman,flannel,cali,tunl` | Comma-separated interface prefixes excluded from network totals |
