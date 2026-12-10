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
CLI_GH_PROXY=""
CLI_CN=""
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
      --gh-proxy <URL|auto|none> GitHub download proxy prefix (env: GH_PROXY, default: auto)
      --cn                       Force China mainland GitHub mirror acceleration (env: CN=true)
      --no-cn                    Disable China mainland GitHub mirror acceleration (env: CN=false)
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
    --gh-proxy)
      [ $# -ge 2 ] || { echo "Missing value for $1" >&2; exit 2; }
      CLI_GH_PROXY="$2"
      shift 2
      ;;
    --gh-proxy=*)
      CLI_GH_PROXY="${1#*=}"
      shift
      ;;
    --cn)
      CLI_CN="true"
      shift
      ;;
    --no-cn)
      CLI_CN="false"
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
GH_PROXY_RAW="${CLI_GH_PROXY:-${GH_PROXY:-}}"
CN_MODE_RAW="${CLI_CN:-${CN:-}}"
PERSIST_GH_PROXY=""
PERSIST_CN=""
BIN_DEST="${CLI_BIN:-${BIN_DEST:-/usr/local/bin/pulse-probe}}"
LOCAL_BIN="${CLI_LOCAL:-${LOCAL_BIN:-}}"
DEFAULT_CN_PROXIES="https://gh-proxy.com https://edgeone.gh-proxy.org https://gh-proxy.org https://wget.la"
HTTP_CLIENT=""
TMP_BIN=""

cleanup_tmp() {
  if [ -n "${TMP_BIN:-}" ] && [ -f "${TMP_BIN}" ]; then
    rm -f "${TMP_BIN}"
  fi
}

on_signal() {
  cleanup_tmp
  exit 130
}

trap cleanup_tmp EXIT
trap on_signal INT TERM HUP

init_http_client() {
  if command -v curl >/dev/null 2>&1; then
    HTTP_CLIENT="curl"
  elif command -v wget >/dev/null 2>&1; then
    if wget --version 2>/dev/null | grep -qi 'GNU Wget'; then
      HTTP_CLIENT="wget-gnu"
    else
      HTTP_CLIENT="wget-busybox"
    fi
  else
    echo "Neither curl nor wget found." >&2
    exit 1
  fi
}

http_get_text() {
  _req_url="$1"
  _req_timeout="${2:-5}"
  case "${HTTP_CLIENT}" in
    curl)
      curl -fsSL --connect-timeout "${_req_timeout}" --max-time "$((_req_timeout * 2))" "${_req_url}" 2>/dev/null
      ;;
    wget-gnu)
      wget -q -T "${_req_timeout}" -t 1 -O - "${_req_url}" 2>/dev/null
      ;;
    wget-busybox)
      wget -q -T "${_req_timeout}" -O - "${_req_url}" 2>/dev/null
      ;;
    *)
      return 1
      ;;
  esac
}

http_download_file() {
  _dl_url="$1"
  _dl_dest="$2"
  _dl_connect="${3:-10}"
  _dl_max="${4:-120}"
  rm -f "${_dl_dest}"
  case "${HTTP_CLIENT}" in
    curl)
      curl -fsSL --connect-timeout "${_dl_connect}" --max-time "${_dl_max}" -o "${_dl_dest}" "${_dl_url}"
      ;;
    wget-gnu)
      wget -q -T "${_dl_connect}" -t 1 -O "${_dl_dest}" "${_dl_url}"
      ;;
    wget-busybox)
      wget -q -T "${_dl_connect}" -O "${_dl_dest}" "${_dl_url}"
      ;;
    *)
      return 1
      ;;
  esac
}

normalize_proxy_prefix() {
  _p="$1"
  while :; do
    case "${_p}" in
      */) _p="${_p%/}" ;;
      *) break ;;
    esac
  done
  printf '%s' "${_p}"
}

validate_proxy_prefix() {
  _vp="$1"
  _vtab=$(printf '\t')
  _vcr=$(printf '\r')
  _vnl='
'
  case "${_vp}" in
    http://*|https://*) ;;
    *) return 1 ;;
  esac
  case "${_vp}" in
    *" "*|*"${_vtab}"*|*"${_vnl}"*|*"${_vcr}"*|*"'"*|*'"'*) return 1 ;;
  esac
  _vrest="${_vp#*://}"
  [ -n "${_vrest}" ]
}

extract_trace_loc() {
  _loc=$(printf '%s\n' "$1" | tr -d '\r' | sed -n 's/^loc=\([A-Za-z][A-Za-z]\)$/\1/p' | head -n 1 | tr 'a-z' 'A-Z')
  case "${_loc}" in
    ""|XX) return 1 ;;
    [A-Z][A-Z])
      printf '%s' "${_loc}"
      return 0
      ;;
    *) return 1 ;;
  esac
}

detect_country_code() {
  for _trace_url in \
    "https://www.cloudflare-cn.com/cdn-cgi/trace" \
    "https://cloudflare.com/cdn-cgi/trace"
  do
    _trace_body=$(http_get_text "${_trace_url}" 3 || true)
    if [ -n "${_trace_body}" ]; then
      _code=$(extract_trace_loc "${_trace_body}" || true)
      if [ -n "${_code}" ]; then
        printf '%s' "${_code}"
        return 0
      fi
    fi
  done

  _ipinfo_body=$(http_get_text "https://ipinfo.io/country" 3 || true)
  if [ -n "${_ipinfo_body}" ]; then
    _code=$(printf '%s' "${_ipinfo_body}" | tr -d ' \t\r\n' | tr 'a-z' 'A-Z')
    case "${_code}" in
      XX) ;;
      [A-Z][A-Z])
        printf '%s' "${_code}"
        return 0
        ;;
    esac
  fi

  _qc_body=$(http_get_text "https://www.qualcomm.cn/cdn-cgi/trace" 3 || true)
  if [ -n "${_qc_body}" ]; then
    _code=$(extract_trace_loc "${_qc_body}" || true)
    if [ -n "${_code}" ]; then
      printf '%s' "${_code}"
      return 0
    fi
  fi

  _ipip_body=$(http_get_text "https://myip.ipip.net" 3 || true)
  if [ -n "${_ipip_body}" ]; then
    case "${_ipip_body}" in
      *来自于*)
        case "${_ipip_body}" in
          *中国*)
            case "${_ipip_body}" in
              *香港*|*澳门*|*澳門*|*台湾*|*台灣*)
                printf '%s' "NON_CN"
                return 0
                ;;
              *)
                printf '%s' "CN"
                return 0
                ;;
            esac
            ;;
          *)
            printf '%s' "NON_CN"
            return 0
            ;;
        esac
        ;;
    esac
  fi

  return 1
}

is_elf_binary() {
  [ -f "$1" ] && [ -s "$1" ] || return 1
  _elf_hdr=$(dd if="$1" bs=4 count=1 2>/dev/null | od -An -tx1 2>/dev/null | tr -d ' \n\r\t' || true)
  if [ -n "${_elf_hdr}" ]; then
    [ "${_elf_hdr}" = "7f454c46" ]
    return $?
  fi
  _elf_magic=$(printf '\177ELF')
  _elf_raw=$(dd if="$1" bs=4 count=1 2>/dev/null || true)
  [ "${_elf_raw}" = "${_elf_magic}" ]
}

parse_sha256_for_asset() {
  (
    set -f
    _sums_text="$1"
    _target_asset="$2"
    printf '%s\n' "${_sums_text}" | tr -d '\r' | while IFS= read -r _line; do
      set -- ${_line}
      [ $# -ge 2 ] || continue
      _h=$(printf '%s' "$1" | tr 'A-Z' 'a-z')
      _f="$2"
      _f="${_f#\*}"
      _f="${_f#./}"
      if [ "${_f}" = "${_target_asset}" ] && [ "${#_h}" -eq 64 ]; then
        case "${_h}" in
          *[!0-9a-f]*) ;;
          *)
            printf '%s' "${_h}"
            exit 0
            ;;
        esac
      fi
    done
  )
}

compute_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    _sum=$(sha256sum "$1" 2>/dev/null | tr '\t' ' ' | cut -d ' ' -f 1 | tr 'A-Z' 'a-z')
  elif command -v shasum >/dev/null 2>&1; then
    _sum=$(shasum -a 256 "$1" 2>/dev/null | tr '\t' ' ' | cut -d ' ' -f 1 | tr 'A-Z' 'a-z')
  else
    return 1
  fi
  if [ "${#_sum}" -eq 64 ]; then
    case "${_sum}" in
      *[!0-9a-f]*) return 1 ;;
      *)
        printf '%s' "${_sum}"
        return 0
        ;;
    esac
  fi
  return 1
}

download_and_verify_from_source() {
  _src_proxy="$1"
  _dest_file="$2"
  _base_asset_url="https://github.com/${REPO}/releases/latest/download/${ASSET}"
  _base_sums_url="https://github.com/${REPO}/releases/latest/download/SHA256SUMS.txt"

  if [ "${_src_proxy}" = "DIRECT" ]; then
    _asset_url="${_base_asset_url}"
    _sums_url="${_base_sums_url}"
    _connect_to=15
    _max_to=120
    _src_label="GitHub direct"
  else
    _asset_url="${_src_proxy}/${_base_asset_url}"
    _sums_url="${_src_proxy}/${_base_sums_url}"
    _connect_to=10
    _max_to=60
    _src_label="${_src_proxy}"
  fi

  echo "Downloading ${_asset_url} ..."
  if ! http_download_file "${_asset_url}" "${_dest_file}" "${_connect_to}" "${_max_to}"; then
    echo "Warning: download from ${_src_label} failed." >&2
    rm -f "${_dest_file}"
    return 1
  fi

  if ! is_elf_binary "${_dest_file}"; then
    echo "Warning: file from ${_src_label} is not a valid Linux ELF binary, skipping." >&2
    rm -f "${_dest_file}"
    return 1
  fi

  _actual_sha=$(compute_sha256 "${_dest_file}" || true)
  if [ -n "${_actual_sha}" ]; then
    _sums_body=$(http_get_text "${_sums_url}" 8 || true)
    _expected_sha=""
    if [ -n "${_sums_body}" ]; then
      _expected_sha=$(parse_sha256_for_asset "${_sums_body}" "${ASSET}" || true)
    fi
    if [ -n "${_expected_sha}" ]; then
      if [ "${_actual_sha}" != "${_expected_sha}" ]; then
        echo "Warning: SHA-256 mismatch from ${_src_label} (expected ${_expected_sha}, got ${_actual_sha}), skipping." >&2
        rm -f "${_dest_file}"
        return 1
      fi
      echo "SHA-256 verified (${_actual_sha})."
    fi
  fi

  chmod 755 "${_dest_file}"
  _ver_out=$("${_dest_file}" --version 2>/dev/null || true)
  case "${_ver_out}" in
    "pulse-probe "*)
      return 0
      ;;
    *)
      echo "Warning: binary from ${_src_label} failed --version smoke test, skipping." >&2
      rm -f "${_dest_file}"
      return 1
      ;;
  esac
}

append_cn_fallbacks() {
  _pref="$1"
  _out="${_pref}"
  for _m in ${DEFAULT_CN_PROXIES}; do
    if [ "${_m}" != "${_pref}" ]; then
      _out="${_out} ${_m}"
    fi
  done
  printf '%s' "${_out} DIRECT"
}

resolve_download_sources() {
  _proxy_lower=$(printf '%s' "${GH_PROXY_RAW}" | tr 'A-Z' 'a-z')
  _cn_lower=$(printf '%s' "${CN_MODE_RAW}" | tr 'A-Z' 'a-z')
  DOWNLOAD_SOURCES=""
  PERSIST_GH_PROXY=""
  PERSIST_CN=""

  case "${_proxy_lower}" in
    none|direct|off)
      echo "GitHub acceleration disabled; downloading directly from GitHub."
      PERSIST_GH_PROXY="none"
      DOWNLOAD_SOURCES="DIRECT"
      return 0
      ;;
    ""|auto)
      ;;
    *)
      _custom_proxy=$(normalize_proxy_prefix "${GH_PROXY_RAW}")
      if ! validate_proxy_prefix "${_custom_proxy}"; then
        echo "Invalid --gh-proxy / GH_PROXY URL: ${GH_PROXY_RAW} (expected http(s)://..., 'auto', or 'none')" >&2
        exit 2
      fi
      case "${_cn_lower}" in
        1|true|yes|on)
          echo "Using preferred GitHub proxy: ${_custom_proxy} (with China Mainland mirror fallback)."
          PERSIST_GH_PROXY="${_custom_proxy}"
          PERSIST_CN="true"
          DOWNLOAD_SOURCES=$(append_cn_fallbacks "${_custom_proxy}")
          return 0
          ;;
        ""|auto|0|false|no|off)
          echo "Using custom GitHub proxy: ${_custom_proxy}"
          PERSIST_GH_PROXY="${_custom_proxy}"
          DOWNLOAD_SOURCES="${_custom_proxy}"
          return 0
          ;;
        *)
          echo "Invalid --cn / CN value: ${CN_MODE_RAW} (expected true, false, or auto)" >&2
          exit 2
          ;;
      esac
      ;;
  esac

  case "${_cn_lower}" in
    1|true|yes|on)
      echo "China Mainland mirror acceleration forced; using GitHub acceleration mirrors."
      PERSIST_CN="true"
      DOWNLOAD_SOURCES="${DEFAULT_CN_PROXIES} DIRECT"
      return 0
      ;;
    0|false|no|off)
      echo "China Mainland mirror acceleration disabled; downloading directly from GitHub."
      PERSIST_CN="false"
      DOWNLOAD_SOURCES="DIRECT"
      return 0
      ;;
    ""|auto)
      ;;
    *)
      echo "Invalid --cn / CN value: ${CN_MODE_RAW} (expected true, false, or auto)" >&2
      exit 2
      ;;
  esac

  _country=$(detect_country_code || true)
  if [ "${_country}" = "CN" ]; then
    echo "Detected server region: CN (China Mainland); using GitHub acceleration mirrors."
    DOWNLOAD_SOURCES="${DEFAULT_CN_PROXIES} DIRECT"
  elif [ -n "${_country}" ]; then
    echo "Detected server region: ${_country}; downloading directly from GitHub."
    DOWNLOAD_SOURCES="DIRECT"
  else
    echo "Region detection unavailable; trying direct GitHub first with mirror fallback."
    DOWNLOAD_SOURCES="DIRECT ${DEFAULT_CN_PROXIES}"
  fi
}

prepare_persist_proxy_env() {
  if [ -z "${PERSIST_GH_PROXY}" ] && [ -n "${GH_PROXY_RAW}" ]; then
    _p_lower=$(printf '%s' "${GH_PROXY_RAW}" | tr 'A-Z' 'a-z')
    case "${_p_lower}" in
      auto) ;;
      none|direct|off) PERSIST_GH_PROXY="none" ;;
      *)
        _cp=$(normalize_proxy_prefix "${GH_PROXY_RAW}")
        if validate_proxy_prefix "${_cp}"; then
          PERSIST_GH_PROXY="${_cp}"
        else
          echo "Invalid --gh-proxy / GH_PROXY URL: ${GH_PROXY_RAW} (expected http(s)://..., 'auto', or 'none')" >&2
          exit 2
        fi
        ;;
    esac
  fi
  if [ "${PERSIST_GH_PROXY}" != "none" ] && [ -z "${PERSIST_CN}" ] && [ -n "${CN_MODE_RAW}" ]; then
    _c_lower=$(printf '%s' "${CN_MODE_RAW}" | tr 'A-Z' 'a-z')
    case "${_c_lower}" in
      auto) ;;
      1|true|yes|on) PERSIST_CN="true" ;;
      0|false|no|off)
        if [ -z "${PERSIST_GH_PROXY}" ]; then
          PERSIST_CN="false"
        fi
        ;;
      *)
        echo "Invalid --cn / CN value: ${CN_MODE_RAW} (expected true, false, or auto)" >&2
        exit 2
        ;;
    esac
  fi
}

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

BIN_DIR=$(dirname -- "${BIN_DEST}")
mkdir -p "${BIN_DIR}"

if [ -n "${LOCAL_BIN}" ]; then
  if [ ! -f "${LOCAL_BIN}" ]; then
    echo "Local binary not found: ${LOCAL_BIN}" >&2
    exit 1
  fi
  prepare_persist_proxy_env
  echo "Using local binary: ${LOCAL_BIN}"
  stop_existing_probes
  if [ "${LOCAL_BIN}" != "${BIN_DEST}" ]; then
    rm -f "${BIN_DEST}"
    cp "${LOCAL_BIN}" "${BIN_DEST}"
  fi
  chmod 755 "${BIN_DEST}"
else
  init_http_client
  resolve_download_sources
  TMP_BIN="${BIN_DIR}/.pulse-probe.install.$$.tmp"
  DOWNLOAD_OK=0
  for _src in ${DOWNLOAD_SOURCES}; do
    if download_and_verify_from_source "${_src}" "${TMP_BIN}"; then
      DOWNLOAD_OK=1
      break
    fi
  done
  if [ "${DOWNLOAD_OK}" != "1" ]; then
    echo "Failed to download ${ASSET} from all sources. Use --gh-proxy <URL> for a custom mirror or --local <PATH> for offline install." >&2
    exit 1
  fi
  stop_existing_probes
  mv -f "${TMP_BIN}" "${BIN_DEST}"
  TMP_BIN=""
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
    if [ -n "${PERSIST_GH_PROXY}" ]; then
      printf 'GH_PROXY=%s\n' "${PERSIST_GH_PROXY}"
    fi
    if [ -n "${PERSIST_CN}" ]; then
      printf 'CN=%s\n' "${PERSIST_CN}"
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
MemoryHigh=48M
MemoryMax=64M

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
    if [ -n "${PERSIST_GH_PROXY}" ]; then
      printf 'GH_PROXY=%s\n' "$(sh_quote "${PERSIST_GH_PROXY}")"
    fi
    if [ -n "${PERSIST_CN}" ]; then
      printf 'CN=%s\n' "$(sh_quote "${PERSIST_CN}")"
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
if [ -n "${PERSIST_GH_PROXY}" ]; then
  GH_PROXY="${PERSIST_GH_PROXY}"
  export GH_PROXY
fi
if [ -n "${PERSIST_CN}" ]; then
  CN="${PERSIST_CN}"
  export CN
fi
if [ "${FOREGROUND:-0}" = "1" ]; then
  exec "${BIN_DEST}"
fi

mkdir -p /var/log /run
nohup "${BIN_DEST}" >/var/log/pulse-probe.log 2>&1 &
echo $! > /run/pulse-probe.pid
echo "pulse-probe started (PID $(cat /run/pulse-probe.pid)). Logs: /var/log/pulse-probe.log"
sleep 1
head -n 5 /var/log/pulse-probe.log 2>/dev/null || true
