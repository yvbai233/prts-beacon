#!/bin/sh
set -eu

CLI_URL=""
CLI_TOKEN=""
CLI_ID=""
CLI_NAME=""
CLI_GROUP=""
CLI_INTERVAL=""
CLI_PING=""
CLI_PING_TIMEOUT=""
CLI_REPO=""
CLI_BIN=""
CLI_LOCAL=""
CLI_AUTO_UPDATE=""
CLI_UPDATE_INTERVAL=""
CLI_UPDATE_REPO=""
UNINSTALL=0

print_usage() {
  cat <<'EOF'
PRTS Beacon / pulse-probe one-click installer

USAGE:
  install.sh [OPTIONS]

OPTIONS:
  -u, --url <URL>          Panel base URL (env: PANEL_URL)
  -t, --token <TOKEN>      Ingest bearer token (env: INGEST_TOKEN)
      --id <ID>            Unique node ID (env: NODE_ID, default: hostname)
  -n, --name <NAME>        Display name (env: NODE_NAME, default: node ID)
  -g, --group <GROUP>      Group tag (env: NODE_GROUP, default: default)
  -i, --interval <SECS>    Report interval 1..=60s (env: REPORT_INTERVAL_SECS, default: 5)
  -p, --ping <TARGETS>     ICMP ping targets LABEL=HOST,... or 'none' (env: PING_TARGETS)
      --ping-timeout <MS>  Ping timeout 200..=5000ms (env: PING_TIMEOUT_MS, default: 2000)
      --repo <OWNER/REPO>        GitHub release repo (default: yvbai233/prts-beacon)
      --bin <PATH>               Install binary path (default: /usr/local/bin/pulse-probe)
      --local <PATH>             Use an existing local binary instead of downloading
      --no-auto-update           Disable background probe auto-update (env: AUTO_UPDATE=false)
      --update-interval <SECS>   Auto-update check interval in seconds (env: AUTO_UPDATE_INTERVAL_SECS)
      --update-repo <OWNER/REPO> Override GitHub repo for self-update checks (env: UPDATE_REPO)
      --uninstall                Stop service and remove pulse-probe
  -h, --help                     Show this help
EOF
}

sh_quote() {
  printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"
}

while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help)
      print_usage
      exit 0
      ;;
    --uninstall)
      UNINSTALL=1
      shift
      ;;
    -u|--url)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_URL="$2"
      shift 2
      ;;
    --url=*)
      CLI_URL="${1#*=}"
      shift
      ;;
    -t|--token)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_TOKEN="$2"
      shift 2
      ;;
    --token=*)
      CLI_TOKEN="${1#*=}"
      shift
      ;;
    --id)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_ID="$2"
      shift 2
      ;;
    --id=*)
      CLI_ID="${1#*=}"
      shift
      ;;
    -n|--name)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_NAME="$2"
      shift 2
      ;;
    --name=*)
      CLI_NAME="${1#*=}"
      shift
      ;;
    -g|--group)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_GROUP="$2"
      shift 2
      ;;
    --group=*)
      CLI_GROUP="${1#*=}"
      shift
      ;;
    -i|--interval)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_INTERVAL="$2"
      shift 2
      ;;
    --interval=*)
      CLI_INTERVAL="${1#*=}"
      shift
      ;;
    -p|--ping)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_PING="$2"
      shift 2
      ;;
    --ping=*)
      CLI_PING="${1#*=}"
      shift
      ;;
    --ping-timeout)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_PING_TIMEOUT="$2"
      shift 2
      ;;
    --ping-timeout=*)
      CLI_PING_TIMEOUT="${1#*=}"
      shift
      ;;
    --repo)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_REPO="$2"
      shift 2
      ;;
    --repo=*)
      CLI_REPO="${1#*=}"
      shift
      ;;
    --bin)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_BIN="$2"
      shift 2
      ;;
    --bin=*)
      CLI_BIN="${1#*=}"
      shift
      ;;
    --local)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_LOCAL="$2"
      shift 2
      ;;
    --local=*)
      CLI_LOCAL="${1#*=}"
      shift
      ;;
    --auto-update)
      CLI_AUTO_UPDATE="true"
      shift
      ;;
    --no-auto-update)
      CLI_AUTO_UPDATE="false"
      shift
      ;;
    --update-interval)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_UPDATE_INTERVAL="$2"
      shift 2
      ;;
    --update-interval=*)
      CLI_UPDATE_INTERVAL="${1#*=}"
      shift
      ;;
    --update-repo)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_UPDATE_REPO="$2"
      shift 2
      ;;
    --update-repo=*)
      CLI_UPDATE_REPO="${1#*=}"
      shift
      ;;
    *)
      echo "Unknown option: $1 (try --help)" >&2
      exit 2
      ;;
  esac
done

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run this installer as root (e.g. curl ... | sudo sh -s -- ...)." >&2
  exit 1
fi

REPO="${CLI_REPO:-${REPO:-yvbai233/prts-beacon}}"
BIN_DEST="${CLI_BIN:-${BIN_DEST:-/usr/local/bin/pulse-probe}}"
LOCAL_BIN="${CLI_LOCAL:-${LOCAL_BIN:-}}"

stop_existing_probes() {
  if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
    systemctl stop pulse-probe >/dev/null 2>&1 || true
  fi
  if command -v openrc-run >/dev/null 2>&1 && [ -d /run/openrc ]; then
    rc-service pulse-probe stop >/dev/null 2>&1 || true
  fi

  killed=0
  if [ -f /run/pulse-probe.pid ]; then
    OLD_PID=$(cat /run/pulse-probe.pid 2>/dev/null || true)
    if [ -n "${OLD_PID}" ] && kill "${OLD_PID}" 2>/dev/null; then
      killed=1
    fi
    rm -f /run/pulse-probe.pid
  fi

  for comm_file in /proc/[0-9]*/comm; do
    [ -r "${comm_file}" ] || continue
    proc_dir=${comm_file%/comm}
    pid=${proc_dir#/proc/}
    [ "${pid}" = "$$" ] && continue
    comm=$(cat "${comm_file}" 2>/dev/null || true)
    case "${comm}" in
      pulse-probe*)
        if kill "${pid}" 2>/dev/null; then
          killed=1
        fi
        ;;
    esac
  done

  if [ "${killed}" = "1" ]; then
    sleep 1
  fi
}

if [ "${UNINSTALL}" = "1" ]; then
  stop_existing_probes
  if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
    systemctl disable --now pulse-probe >/dev/null 2>&1 || true
    rm -f /etc/systemd/system/pulse-probe.service /etc/pulse-probe.env
    systemctl daemon-reload >/dev/null 2>&1 || true
  fi
  if command -v openrc-run >/dev/null 2>&1 && [ -d /run/openrc ]; then
    rc-update del pulse-probe default >/dev/null 2>&1 || true
    rm -f /etc/init.d/pulse-probe /etc/conf.d/pulse-probe
  fi
  rm -f "${BIN_DEST}"
  echo "pulse-probe uninstalled cleanly."
  exit 0
fi

PANEL_URL="${CLI_URL:-${PANEL_URL:-}}"
INGEST_TOKEN="${CLI_TOKEN:-${INGEST_TOKEN:-}}"

if [ -z "${PANEL_URL}" ]; then
  echo "Missing panel URL: pass --url <URL> or set PANEL_URL." >&2
  exit 2
fi
if [ -z "${INGEST_TOKEN}" ]; then
  echo "Missing ingest token: pass --token <TOKEN> or set INGEST_TOKEN." >&2
  exit 2
fi

NODE_ID="${CLI_ID:-${NODE_ID:-$(hostname)}}"
NODE_NAME="${CLI_NAME:-${NODE_NAME:-$NODE_ID}}"
NODE_GROUP="${CLI_GROUP:-${NODE_GROUP:-default}}"
REPORT_INTERVAL_SECS="${CLI_INTERVAL:-${REPORT_INTERVAL_SECS:-5}}"
PING_TARGETS="${CLI_PING:-${PING_TARGETS:-}}"
PING_TIMEOUT_MS="${CLI_PING_TIMEOUT:-${PING_TIMEOUT_MS:-}}"
AUTO_UPDATE="${CLI_AUTO_UPDATE:-${AUTO_UPDATE:-}}"
AUTO_UPDATE_INTERVAL_SECS="${CLI_UPDATE_INTERVAL:-${AUTO_UPDATE_INTERVAL_SECS:-}}"
UPDATE_REPO="${CLI_UPDATE_REPO:-${UPDATE_REPO:-}}"

ARCH=$(uname -m)
case "${ARCH}" in
  x86_64|amd64)
    ASSET="pulse-probe-linux-amd64"
    ;;
  aarch64|arm64)
    ASSET="pulse-probe-linux-arm64"
    ;;
  *)
    echo "Unsupported architecture: ${ARCH}" >&2
    exit 1
    ;;
esac

TMP_BIN=""
if [ -n "${LOCAL_BIN}" ]; then
  if [ ! -f "${LOCAL_BIN}" ]; then
    echo "Local binary not found: ${LOCAL_BIN}" >&2
    exit 1
  fi
  echo "Using local binary: ${LOCAL_BIN}"
  SRC_BIN="${LOCAL_BIN}"
else
  DOWNLOAD_URL="https://github.com/${REPO}/releases/latest/download/${ASSET}"
  TMP_BIN="/tmp/${ASSET}.$$"
  echo "Downloading ${DOWNLOAD_URL} ..."
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL -o "${TMP_BIN}" "${DOWNLOAD_URL}"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "${TMP_BIN}" "${DOWNLOAD_URL}"
  else
    echo "Neither curl nor wget found." >&2
    exit 1
  fi
  SRC_BIN="${TMP_BIN}"
fi

stop_existing_probes

mkdir -p "$(dirname -- "${BIN_DEST}")"
rm -f "${BIN_DEST}"
cp "${SRC_BIN}" "${BIN_DEST}"
chmod 755 "${BIN_DEST}"
if [ -n "${TMP_BIN}" ]; then
  rm -f "${TMP_BIN}"
fi
echo "Installed ${BIN_DEST} ($("${BIN_DEST}" --version 2>/dev/null || echo unknown))"

# 1) systemd (Debian, Ubuntu, CentOS, Rocky, Alma, etc.)
if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  umask 077
  {
    printf 'PANEL_URL=%s\n' "${PANEL_URL}"
    printf 'INGEST_TOKEN=%s\n' "${INGEST_TOKEN}"
    printf 'NODE_ID=%s\n' "${NODE_ID}"
    printf 'NODE_NAME=%s\n' "${NODE_NAME}"
    printf 'NODE_GROUP=%s\n' "${NODE_GROUP}"
    printf 'REPORT_INTERVAL_SECS=%s\n' "${REPORT_INTERVAL_SECS}"
    if [ -n "${PING_TARGETS}" ]; then
      printf 'PING_TARGETS=%s\n' "${PING_TARGETS}"
    fi
    if [ -n "${PING_TIMEOUT_MS}" ]; then
      printf 'PING_TIMEOUT_MS=%s\n' "${PING_TIMEOUT_MS}"
    fi
    if [ -n "${AUTO_UPDATE}" ]; then
      printf 'AUTO_UPDATE=%s\n' "${AUTO_UPDATE}"
    fi
    if [ -n "${AUTO_UPDATE_INTERVAL_SECS}" ]; then
      printf 'AUTO_UPDATE_INTERVAL_SECS=%s\n' "${AUTO_UPDATE_INTERVAL_SECS}"
    fi
    if [ -n "${UPDATE_REPO}" ]; then
      printf 'UPDATE_REPO=%s\n' "${UPDATE_REPO}"
    fi
  } > /etc/pulse-probe.env
  umask 022
  chmod 600 /etc/pulse-probe.env

  cat > /etc/systemd/system/pulse-probe.service <<EOF
[Unit]
Description=PRTS Beacon Status Probe
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
EnvironmentFile=/etc/pulse-probe.env
ExecStart=${BIN_DEST}
Restart=always
RestartSec=3
MemoryMax=32M

[Install]
WantedBy=multi-user.target
EOF
  chmod 644 /etc/systemd/system/pulse-probe.service

  systemctl daemon-reload
  systemctl enable --now pulse-probe
  systemctl restart pulse-probe
  echo "systemd service pulse-probe started. Logs: journalctl -u pulse-probe -f"
  exit 0
fi

# 2) OpenRC (Alpine Linux)
if command -v openrc-run >/dev/null 2>&1 && [ -d /run/openrc ]; then
  mkdir -p /etc/conf.d /etc/init.d
  {
    printf 'PANEL_URL=%s\n' "$(sh_quote "${PANEL_URL}")"
    printf 'INGEST_TOKEN=%s\n' "$(sh_quote "${INGEST_TOKEN}")"
    printf 'NODE_ID=%s\n' "$(sh_quote "${NODE_ID}")"
    printf 'NODE_NAME=%s\n' "$(sh_quote "${NODE_NAME}")"
    printf 'NODE_GROUP=%s\n' "$(sh_quote "${NODE_GROUP}")"
    printf 'REPORT_INTERVAL_SECS=%s\n' "$(sh_quote "${REPORT_INTERVAL_SECS}")"
    if [ -n "${PING_TARGETS}" ]; then
      printf 'PING_TARGETS=%s\n' "$(sh_quote "${PING_TARGETS}")"
    fi
    if [ -n "${PING_TIMEOUT_MS}" ]; then
      printf 'PING_TIMEOUT_MS=%s\n' "$(sh_quote "${PING_TIMEOUT_MS}")"
    fi
    if [ -n "${AUTO_UPDATE}" ]; then
      printf 'AUTO_UPDATE=%s\n' "$(sh_quote "${AUTO_UPDATE}")"
    fi
    if [ -n "${AUTO_UPDATE_INTERVAL_SECS}" ]; then
      printf 'AUTO_UPDATE_INTERVAL_SECS=%s\n' "$(sh_quote "${AUTO_UPDATE_INTERVAL_SECS}")"
    fi
    if [ -n "${UPDATE_REPO}" ]; then
      printf 'UPDATE_REPO=%s\n' "$(sh_quote "${UPDATE_REPO}")"
    fi
  } > /etc/conf.d/pulse-probe
  chmod 600 /etc/conf.d/pulse-probe

  cat > /etc/init.d/pulse-probe <<EOF
#!/sbin/openrc-run
name="pulse-probe"
description="PRTS Beacon Status Probe"
command="${BIN_DEST}"
command_background=true
pidfile="/run/\${RC_SVCNAME}.pid"
output_log="/var/log/pulse-probe.log"
error_log="/var/log/pulse-probe.log"

depend() {
  need net
  after firewall
}

start_pre() {
  set -a
  if [ -f /etc/conf.d/pulse-probe ]; then
    . /etc/conf.d/pulse-probe
  fi
  set +a
}
EOF
  chmod 755 /etc/init.d/pulse-probe

  rc-update add pulse-probe default >/dev/null 2>&1 || true
  rc-service pulse-probe restart
  echo "OpenRC service pulse-probe started. Logs: /var/log/pulse-probe.log"
  exit 0
fi

# 3) Minimal Alpine / container without init
export PANEL_URL INGEST_TOKEN NODE_ID NODE_NAME NODE_GROUP REPORT_INTERVAL_SECS PING_TARGETS PING_TIMEOUT_MS AUTO_UPDATE AUTO_UPDATE_INTERVAL_SECS UPDATE_REPO
if [ "${FOREGROUND:-0}" = "1" ]; then
  exec "${BIN_DEST}"
fi

mkdir -p /var/log /run
nohup "${BIN_DEST}" >/var/log/pulse-probe.log 2>&1 &
echo $! > /run/pulse-probe.pid
echo "pulse-probe started (PID $(cat /run/pulse-probe.pid)). Logs: /var/log/pulse-probe.log"
sleep 1
head -n 5 /var/log/pulse-probe.log 2>/dev/null || true
