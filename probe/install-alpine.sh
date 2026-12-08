#!/bin/sh
set -eu

: "${PANEL_URL:?PANEL_URL is required (e.g. https://status.example.com)}"
: "${INGEST_TOKEN:?INGEST_TOKEN is required}"

NODE_ID="${NODE_ID:-$(hostname)}"
NODE_NAME="${NODE_NAME:-$NODE_ID}"
NODE_GROUP="${NODE_GROUP:-default}"
REPORT_INTERVAL_SECS="${REPORT_INTERVAL_SECS:-5}"
PING_TARGETS="${PING_TARGETS:-}"
PING_TIMEOUT_MS="${PING_TIMEOUT_MS:-}"
BIN_DEST="${BIN_DEST:-/usr/local/bin/pulse-probe}"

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

if [ -x "./pulse-probe" ]; then
  SRC_BIN="./pulse-probe"
elif [ -x "./${ASSET}" ]; then
  SRC_BIN="./${ASSET}"
else
  : "${REPO:?Set REPO=owner/repo to download ${ASSET} from GitHub Releases (or place ./pulse-probe in current dir)}"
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

mkdir -p "$(dirname -- "${BIN_DEST}")"
cp "${SRC_BIN}" "${BIN_DEST}"
chmod 755 "${BIN_DEST}"
if [ -n "${TMP_BIN:-}" ]; then
  rm -f "${TMP_BIN}"
fi

# If running on an OpenRC-managed Alpine system, install and start as a service.
if command -v openrc-run >/dev/null 2>&1 && [ -d /run/openrc ]; then
  mkdir -p /etc/conf.d /etc/init.d
  cat > /etc/conf.d/pulse-probe <<EOF
PANEL_URL="${PANEL_URL}"
INGEST_TOKEN="${INGEST_TOKEN}"
NODE_ID="${NODE_ID}"
NODE_NAME="${NODE_NAME}"
NODE_GROUP="${NODE_GROUP}"
REPORT_INTERVAL_SECS="${REPORT_INTERVAL_SECS}"
EOF
  [ -n "${PING_TARGETS}" ] && printf 'PING_TARGETS="%s"\n' "${PING_TARGETS}" >> /etc/conf.d/pulse-probe
  [ -n "${PING_TIMEOUT_MS}" ] && printf 'PING_TIMEOUT_MS="%s"\n' "${PING_TIMEOUT_MS}" >> /etc/conf.d/pulse-probe
  chmod 600 /etc/conf.d/pulse-probe

  cat > /etc/init.d/pulse-probe <<'EOF'
#!/sbin/openrc-run
name="pulse-probe"
description="Pulse Server Status Probe"
command="/usr/local/bin/pulse-probe"
command_background=true
pidfile="/run/${RC_SVCNAME}.pid"
output_log="/var/log/pulse-probe.log"
error_log="/var/log/pulse-probe.log"

depend() {
  need net
  after firewall
}

start_pre() {
  set -a
  [ -f /etc/conf.d/pulse-probe ] && . /etc/conf.d/pulse-probe
  set +a
}
EOF
  chmod 755 /etc/init.d/pulse-probe

  rc-update add pulse-probe default >/dev/null 2>&1 || true
  rc-service pulse-probe restart
  echo "OpenRC service pulse-probe started. Logs: /var/log/pulse-probe.log"
  exit 0
fi

# Minimal Alpine / Podman container without OpenRC init: start in background or foreground.
export PANEL_URL INGEST_TOKEN NODE_ID NODE_NAME NODE_GROUP REPORT_INTERVAL_SECS PING_TARGETS PING_TIMEOUT_MS
if [ "${FOREGROUND:-0}" = "1" ]; then
  exec "${BIN_DEST}"
fi

if [ -f /run/pulse-probe.pid ]; then
  OLD_PID=$(cat /run/pulse-probe.pid 2>/dev/null || true)
  [ -n "${OLD_PID}" ] && kill "${OLD_PID}" 2>/dev/null || true
fi

mkdir -p /var/log /run
nohup "${BIN_DEST}" >/var/log/pulse-probe.log 2>&1 &
echo $! > /run/pulse-probe.pid
echo "pulse-probe started (PID $(cat /run/pulse-probe.pid)). Logs: /var/log/pulse-probe.log"
