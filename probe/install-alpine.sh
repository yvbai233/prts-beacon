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
AUTO_UPDATE="${AUTO_UPDATE:-}"
AUTO_UPDATE_INTERVAL_SECS="${AUTO_UPDATE_INTERVAL_SECS:-}"
UPDATE_REPO="${UPDATE_REPO:-}"
BIN_DEST="${BIN_DEST:-/usr/local/bin/pulse-probe}"
LOCAL_BIN="${LOCAL_BIN:-}"

stop_existing_probes() {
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
  REPO="${REPO:-yvbai233/prts-beacon}"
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
  if [ -n "${PING_TARGETS}" ]; then
    printf 'PING_TARGETS="%s"\n' "${PING_TARGETS}" >> /etc/conf.d/pulse-probe
  fi
  if [ -n "${PING_TIMEOUT_MS}" ]; then
    printf 'PING_TIMEOUT_MS="%s"\n' "${PING_TIMEOUT_MS}" >> /etc/conf.d/pulse-probe
  fi
  if [ -n "${AUTO_UPDATE}" ]; then
    printf 'AUTO_UPDATE="%s"\n' "${AUTO_UPDATE}" >> /etc/conf.d/pulse-probe
  fi
  if [ -n "${AUTO_UPDATE_INTERVAL_SECS}" ]; then
    printf 'AUTO_UPDATE_INTERVAL_SECS="%s"\n' "${AUTO_UPDATE_INTERVAL_SECS}" >> /etc/conf.d/pulse-probe
  fi
  if [ -n "${UPDATE_REPO}" ]; then
    printf 'UPDATE_REPO="%s"\n' "${UPDATE_REPO}" >> /etc/conf.d/pulse-probe
  fi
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

# Minimal Alpine / Podman container without OpenRC init: start in background or foreground.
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
