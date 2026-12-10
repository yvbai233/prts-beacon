(() => {
  "use strict";

  const APP_VERSION = "2.0.0";
  const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
  const OFFLINE_THRESHOLD_MS = 20000;
  const MAX_HISTORY = 60;
  const HEARTBEAT_MS = 25000;
  const WS_CONNECT_TIMEOUT_MS = 8000;
  const HTTP_POLL_INTERVAL_MS = 5000;
  const WS_BG_RETRY_MS = 60000;
  const PING_COLORS = [
    "var(--ping-0)",
    "var(--ping-1)",
    "var(--ping-2)",
    "var(--ping-3)",
    "var(--ping-4)",
    "var(--ping-5)",
  ];

  const i18n = globalThis.PRTS_I18N;
  function t(key, vars) {
    if (i18n && typeof i18n.t === "function") {
      return i18n.t(key, vars);
    }
    return key;
  }

  function localizePingName(name) {
    if (i18n && typeof i18n.localizePingName === "function") {
      return i18n.localizePingName(name);
    }
    return name;
  }

  const state = {
    nodes: new Map(),
    history: new Map(),
    rowMap: new Map(),
    renderedGroupKeys: "",
    selectedId: null,
    inspectorHistoryPushed: false,
    pendingHistoryBack: 0,
    activeGroup: "all",
    search: "",
    viewToken: localStorage.getItem("pulse_view_token") || "",
    ws: null,
    bgWs: null,
    wsState: "connecting",
    wsLabelKey: "wsConnecting",
    wsFailCount: 0,
    httpPollMode: false,
    pollInFlight: false,
    hasHydrated: false,
    reconnectDelay: 1000,
    reconnectTimer: null,
    wsConnectTimer: null,
    pollTimer: null,
    bgWsTimer: null,
    heartbeatTimer: null,
    needsAuth: false,
    updateStatus: null,
    updateChecking: false,
    updateCheckTimer: null,
    updateFeedbackState: null,
    removeErrorState: { key: "removePrompt", vars: null },
    hotReloadScheduled: false,
    hotReloadVersion: "",
  };

  const els = {
    wsStatus: document.getElementById("ws-status"),
    wsStatusText: document.getElementById("ws-status-text"),
    sysClock: document.getElementById("sys-clock"),
    langSelect: document.getElementById("lang-select"),
    themeSwitch: document.getElementById("theme-switch"),
    deployBtn: document.getElementById("deploy-btn"),
    updateBtn: document.getElementById("update-btn"),
    tokenBtn: document.getElementById("token-btn"),
    reloadBanner: document.getElementById("reload-banner"),
    reloadMsg: document.getElementById("reload-msg"),
    setupBanner: document.getElementById("setup-banner"),
    updatePanel: document.getElementById("update-panel"),
    updateRefreshBtn: document.getElementById("update-refresh-btn"),
    updateCloseBtn: document.getElementById("update-close-btn"),
    updatePanelStatus: document.getElementById("update-panel-status"),
    updatePanelMode: document.getElementById("update-panel-mode"),
    updatePanelLast: document.getElementById("update-panel-last"),
    updateReleaseLink: document.getElementById("update-release-link"),
    updateProbeStatus: document.getElementById("update-probe-status"),
    updateActionForm: document.getElementById("update-action-form"),
    updateTokenInput: document.getElementById("update-token-input"),
    triggerProbesBtn: document.getElementById("trigger-probes-btn"),
    triggerPanelBtn: document.getElementById("trigger-panel-btn"),
    updateFeedback: document.getElementById("update-feedback"),
    deployPanel: document.getElementById("deploy-panel"),
    deployCloseBtn: document.getElementById("deploy-close-btn"),
    deployNameInput: document.getElementById("deploy-name"),
    deployGroupInput: document.getElementById("deploy-group"),
    deployIntervalSelect: document.getElementById("deploy-interval"),
    deployPingModeSelect: document.getElementById("deploy-ping-mode"),
    deployPingCustomWrap: document.getElementById("deploy-ping-custom-wrap"),
    deployPingCustomInput: document.getElementById("deploy-ping-custom"),
    deployTokenInput: document.getElementById("deploy-token"),
    deployTokenToggleBtn: document.getElementById("deploy-token-toggle"),
    deployAutoUpdateCheck: document.getElementById("deploy-auto-update"),
    deployCnMirrorCheck: document.getElementById("deploy-cn-mirror"),
    deployMirrorWrap: document.getElementById("deploy-mirror-wrap"),
    deployMirrorSelect: document.getElementById("deploy-mirror-select"),
    deployMirrorCustomWrap: document.getElementById("deploy-mirror-custom-wrap"),
    deployMirrorCustomInput: document.getElementById("deploy-mirror-custom"),
    deploySnippet: document.getElementById("deploy-snippet"),
    copyDeployBtn: document.getElementById("copy-deploy-btn"),
    emptyCustomizeBtn: document.getElementById("empty-customize-btn"),
    aggNodes: document.getElementById("agg-nodes"),
    aggCpu: document.getElementById("agg-cpu"),
    aggMem: document.getElementById("agg-mem"),
    aggNet: document.getElementById("agg-net"),
    aggTraffic: document.getElementById("agg-traffic"),
    aggTrafficSum: document.getElementById("agg-traffic-sum"),
    groupTabs: document.getElementById("group-tabs"),
    searchInput: document.getElementById("search-input"),
    authBanner: document.getElementById("auth-banner"),
    authForm: document.getElementById("auth-form"),
    viewTokenInput: document.getElementById("view-token-input"),
    workspace: document.getElementById("workspace"),
    emptyState: document.getElementById("empty-state"),
    tableWrap: document.getElementById("table-wrap"),
    fleetTbody: document.getElementById("fleet-tbody"),
    podmanSnippet: document.getElementById("podman-snippet"),
    copySnippetBtn: document.getElementById("copy-snippet-btn"),
    mobileBackdrop: document.getElementById("mobile-backdrop"),
    inspector: document.getElementById("inspector"),
    inspHandle: document.getElementById("insp-handle"),
    inspScan: document.getElementById("insp-scan"),
    inspDot: document.getElementById("insp-dot"),
    inspName: document.getElementById("insp-name"),
    inspGroup: document.getElementById("insp-group"),
    inspSub: document.getElementById("insp-sub"),
    inspClose: document.getElementById("insp-close"),
    inspRemoveToggle: document.getElementById("insp-remove-toggle"),
    removeForm: document.getElementById("remove-form"),
    removeError: document.getElementById("remove-error"),
    ingestTokenInput: document.getElementById("ingest-token-input"),
    removeCancel: document.getElementById("remove-cancel"),
    chartCompute: document.getElementById("chart-compute"),
    chartNetwork: document.getElementById("chart-network"),
    chartPing: document.getElementById("chart-ping"),
    chartPingLegend: document.getElementById("chart-ping-legend"),
    inspSpecs: document.getElementById("insp-specs"),
  };

  if (i18n && typeof i18n.refreshLocale === "function") {
    i18n.refreshLocale();
    i18n.applyDocumentI18n(document);
    if (typeof i18n.applyTheme === "function") {
      i18n.applyTheme(undefined, document);
    }
    if (els.langSelect && typeof i18n.getLocalePreference === "function") {
      els.langSelect.value = i18n.getLocalePreference();
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function encodeBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
    const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const val = bytes / Math.pow(1024, exp);
    return `${val >= 100 || exp === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
  }

  function formatRate(bytesPerSec) {
    return `${formatBytes(bytesPerSec)}/s`;
  }

  function formatDuration(totalSecs) {
    const secs = Math.max(0, Math.floor(totalSecs || 0));
    const days = Math.floor(secs / 86400);
    const hours = Math.floor((secs % 86400) / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    if (days > 0) return t("durDaysHours", { d: days, h: hours });
    if (hours > 0) return t("durHoursMins", { h: hours, m: mins });
    if (mins > 0) return t("durMinsSecs", { m: mins, s: secs % 60 });
    return t("durSecs", { s: secs });
  }

  function formatAgo(tsMs) {
    const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
    if (diffSec < 60) return t("agoSecs", { n: diffSec });
    if (diffSec < 3600) return t("agoMins", { n: Math.floor(diffSec / 60) });
    if (diffSec < 86400) return t("agoHours", { n: Math.floor(diffSec / 3600) });
    return t("agoDays", { n: Math.floor(diffSec / 86400) });
  }

  function isOnline(node) {
    return Date.now() - node.last_seen <= OFFLINE_THRESHOLD_MS;
  }

  function barLevelClass(pct, defaultClass = "") {
    if (pct >= 90) return "crit";
    if (pct >= 75) return "warn";
    return defaultClass;
  }

  function pingLevelClass(rttMs, loss) {
    if (rttMs === null || rttMs === undefined || !Number.isFinite(rttMs) || rttMs >= 200 || (loss || 0) >= 20) {
      return "is-crit";
    }
    if (rttMs >= 80 || (loss || 0) > 0) {
      return "is-warn";
    }
    return "is-good";
  }

  function formatPingMs(rttMs) {
    if (rttMs === null || rttMs === undefined || !Number.isFinite(rttMs)) {
      return t("pingTimeout");
    }
    return rttMs >= 100 ? `${Math.round(rttMs)}ms` : `${rttMs.toFixed(1)}ms`;
  }

  function buildPingCellHtml(pings) {
    if (!Array.isArray(pings) || pings.length === 0) {
      return '<div class="metric-stack"><span class="metric-sub mono">--</span></div>';
    }
    const visible = pings.slice(0, 6);
    const chips = visible
      .map((p) => {
        const cls = pingLevelClass(p.rtt_ms, p.loss);
        const valText = formatPingMs(p.rtt_ms);
        const displayName = localizePingName(p.name);
        const lossHtml =
          p.loss > 0 ? `<span class="ping-loss mono">${p.loss.toFixed(0)}%</span>` : "";
        const title = t("pingChipTitle", {
          name: displayName,
          target: p.target,
          val: valText,
          loss: p.loss.toFixed(1),
        });
        return `<span class="ping-chip" title="${escapeHtml(title)}"><span class="ping-name">${escapeHtml(
          displayName
        )}</span><span class="ping-val mono ${cls}">${escapeHtml(valText)}${lossHtml}</span></span>`;
      })
      .join("");
    const extra = pings.length > 6 ? `<span class="ping-more mono">+${pings.length - 6}</span>` : "";
    return `<div class="ping-list">${chips}${extra}</div>`;
  }

  function parseSemver(raw) {
    if (typeof raw !== "string") return null;
    const cleaned = raw.trim().replace(/^[vV]/, "");
    const parts = cleaned.split(".");
    if (parts.length !== 3) return null;
    const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
    return nums.every((n) => Number.isSafeInteger(n)) ? nums : null;
  }

  function isNewerSemver(current, candidate) {
    const a = parseSemver(current);
    const b = parseSemver(candidate);
    if (!a || !b) return false;
    for (let i = 0; i < 3; i++) {
      if (b[i] > a[i]) return true;
      if (b[i] < a[i]) return false;
    }
    return false;
  }

  function isNodeOutdated(node, latestVer) {
    if (!latestVer) return false;
    if (!node.version) return true;
    return isNewerSemver(node.version, latestVer);
  }

  function checkPanelHotReload(serverVersion) {
    if (
      state.hotReloadScheduled ||
      !serverVersion ||
      !isNewerSemver(APP_VERSION, serverVersion)
    ) {
      return;
    }
    try {
      if (sessionStorage.getItem("prts_reloaded_ver") === serverVersion) return;
      sessionStorage.setItem("prts_reloaded_ver", serverVersion);
    } catch {
      // Ignore storage access errors
    }
    state.hotReloadScheduled = true;
    state.hotReloadVersion = serverVersion;
    if (els.reloadBanner && els.reloadMsg) {
      els.reloadMsg.textContent = t("reloadBannerVersion", { version: serverVersion });
      els.reloadBanner.hidden = false;
    }
    setTimeout(() => {
      window.location.reload();
    }, 1500);
  }

  function setUpdateFeedback(keyOrText, kind = "", vars = null, isRaw = false) {
    state.updateFeedbackState = keyOrText ? { keyOrText, kind, vars, isRaw } : null;
    if (!els.updateFeedback) return;
    els.updateFeedback.textContent = isRaw
      ? keyOrText
      : keyOrText
      ? t(keyOrText, vars)
      : "";
    els.updateFeedback.className = kind
      ? `update-feedback mono ${kind}`
      : "update-feedback mono";
  }

  function renderUpdateCenter() {
    if (!els.updateBtn) return;

    const status = state.updateStatus;
    const latestVer = status && status.latest_version ? status.latest_version : null;
    const allNodes = Array.from(state.nodes.values());
    const onlineNodes = allNodes.filter(isOnline);

    let outdatedCount = 0;
    const versionCounts = new Map();
    for (const n of onlineNodes) {
      const label = n.version ? `v${n.version}` : t("probeVersionUnreportedShort");
      versionCounts.set(label, (versionCounts.get(label) || 0) + 1);
      if (isNodeOutdated(n, latestVer)) {
        outdatedCount++;
      }
    }

    const panelHasUpdate = Boolean(latestVer && isNewerSemver(APP_VERSION, latestVer));
    const hasAnyUpdate = panelHasUpdate || outdatedCount > 0;

    els.updateBtn.classList.toggle("has-update", hasAnyUpdate);
    if (panelHasUpdate && latestVer) {
      els.updateBtn.textContent = `v${APP_VERSION} -> v${latestVer}`;
    } else if (outdatedCount > 0 && latestVer) {
      els.updateBtn.textContent = t("updateBtnProbesReady", { version: APP_VERSION });
    } else {
      els.updateBtn.textContent = `v${APP_VERSION}`;
    }

    if (els.updatePanelStatus) {
      if (state.updateChecking && !status) {
        els.updatePanelStatus.textContent = t("updateStatusChecking", { version: APP_VERSION });
      } else if (status && status.latest_version) {
        els.updatePanelStatus.textContent = panelHasUpdate
          ? t("updateStatusAvailable", { version: APP_VERSION, latest: status.latest_version })
          : t("updateStatusLatest", { version: APP_VERSION, latest: status.latest_version });
      } else if (status && status.error) {
        els.updatePanelStatus.textContent = t("updateStatusError", {
          version: APP_VERSION,
          error: status.error,
        });
      } else {
        els.updatePanelStatus.textContent = t("updateStatusWaiting", { version: APP_VERSION });
      }
    }

    if (els.updateReleaseLink && status && status.release_url) {
      els.updateReleaseLink.href = status.release_url;
    }

    if (els.updatePanelMode) {
      if (!status) {
        els.updatePanelMode.textContent = t("updateModeDetecting");
      } else if (status.panel_update_mode === "self-update") {
        els.updatePanelMode.textContent = status.panel_auto_update_cron
          ? t("updateModeSelfCronOn")
          : t("updateModeSelfCronOff");
      } else if (status.panel_update_mode === "github-actions") {
        els.updatePanelMode.textContent = t("updateModeActions");
      } else {
        els.updatePanelMode.textContent = t("updateModeNone");
      }
    }

    if (els.updatePanelLast) {
      const last = status && status.last_panel_update;
      if (last && typeof last.ts === "number") {
        const verb =
          last.status === "updated"
            ? t("updateLastUpdated", {
                from: last.from_version,
                to: last.to_version || "latest",
              })
            : last.status === "failed"
            ? t("updateLastFailed", { error: last.error || t("unknownError") })
            : t("updateLastLatest");
        const triggerLabel =
          last.trigger === "cron" ? t("updateTriggerCron") : t("updateTriggerManual");
        els.updatePanelLast.textContent = t("updateLastRecord", {
          trigger: triggerLabel,
          ago: formatAgo(last.ts),
          verb,
        });
        els.updatePanelLast.hidden = false;
      } else {
        els.updatePanelLast.hidden = true;
      }
    }

    if (els.updateProbeStatus) {
      if (onlineNodes.length === 0) {
        els.updateProbeStatus.textContent = t("updateProbeEmpty");
      } else {
        const dist = Array.from(versionCounts.entries())
          .map(([ver, cnt]) => `${ver} ×${cnt}`)
          .join(" / ");
        const tail =
          outdatedCount > 0
            ? t("updateProbeOutdated", { count: outdatedCount, latest: latestVer })
            : latestVer
            ? t("updateProbeSynced")
            : "";
        els.updateProbeStatus.textContent = t("updateProbeSummary", {
          count: onlineNodes.length,
          dist,
          tail,
        });
      }
    }

    if (els.triggerPanelBtn && status) {
      if (status.panel_update_mode === "self-update") {
        els.triggerPanelBtn.textContent = t("triggerPanelBtnSelf");
        els.triggerPanelBtn.title = t("triggerPanelTitleSelf");
      } else if (status.panel_update_mode === "github-actions") {
        els.triggerPanelBtn.textContent = t("triggerPanelBtnActions");
        els.triggerPanelBtn.title = t("triggerPanelTitleActions");
      } else {
        els.triggerPanelBtn.textContent = t("triggerPanelBtnNone");
        els.triggerPanelBtn.title = t("triggerPanelTitleNone");
      }
    }
  }

  async function fetchUpdateStatus(forceRefresh = false) {
    if (state.updateChecking) return;
    state.updateChecking = true;
    renderUpdateCenter();
    try {
      const headers = {};
      if (state.viewToken) {
        headers.Authorization = `Bearer ${state.viewToken}`;
      }
      const query = forceRefresh ? "?refresh=1" : "";
      const res = await fetch(`/api/update/status${query}`, { headers });
      if (res.ok) {
        state.updateStatus = await res.json();
        if (state.updateStatus?.panel_version) {
          checkPanelHotReload(state.updateStatus.panel_version);
        }
      }
    } catch {
      // Non-fatal background update check
    } finally {
      state.updateChecking = false;
      renderUpdateCenter();
    }
  }

  function ensureUpdatePollStarted() {
    if (!state.updateStatus && !state.updateChecking) {
      fetchUpdateStatus(false);
    }
    if (!state.updateCheckTimer) {
      state.updateCheckTimer = setInterval(() => {
        if (!state.needsAuth) {
          fetchUpdateStatus(false);
        }
      }, UPDATE_CHECK_INTERVAL_MS);
    }
  }

  function isMobileViewport() {
    return (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(max-width: 720px)").matches
    );
  }

  function isTabletStackedViewport() {
    return (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(max-width: 1160px)").matches
    );
  }

  function resetInspectorDragStyle() {
    if (els.inspector) {
      if (els.inspector.style) {
        els.inspector.style.transform = "";
        els.inspector.style.transition = "";
      }
      els.inspector.classList.remove("is-dragging");
    }
    if (els.mobileBackdrop && els.mobileBackdrop.style) {
      els.mobileBackdrop.style.opacity = "";
    }
  }

  function syncMobileSheetState() {
    const sheetOpen = Boolean(
      state.selectedId && state.nodes.has(state.selectedId) && isMobileViewport()
    );
    if (els.mobileBackdrop) {
      els.mobileBackdrop.hidden = !sheetOpen;
    }
    if (typeof document !== "undefined" && document.body && document.body.classList) {
      document.body.classList.toggle("has-mobile-sheet", sheetOpen);
    }
    if (!sheetOpen) {
      resetInspectorDragStyle();
    }
  }

  function scrollPanelIntoViewOnCompact(panelEl) {
    if (
      panelEl &&
      isTabletStackedViewport() &&
      typeof panelEl.scrollIntoView === "function"
    ) {
      try {
        panelEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      } catch {
        panelEl.scrollIntoView();
      }
    }
  }

  if (els.updateBtn && els.updatePanel) {
    els.updateBtn.addEventListener("click", () => {
      const nextHidden = !els.updatePanel.hidden;
      els.updatePanel.hidden = nextHidden;
      if (!nextHidden) {
        if (els.deployPanel) els.deployPanel.hidden = true;
        ensureUpdatePollStarted();
        renderUpdateCenter();
        scrollPanelIntoViewOnCompact(els.updatePanel);
      }
    });
  }

  if (els.updateCloseBtn && els.updatePanel) {
    els.updateCloseBtn.addEventListener("click", () => {
      els.updatePanel.hidden = true;
    });
  }

  if (els.updateRefreshBtn) {
    els.updateRefreshBtn.addEventListener("click", () => {
      setUpdateFeedback("updateFeedbackChecking", "");
      fetchUpdateStatus(true).then(() => {
        if (state.updateStatus?.latest_version) {
          setUpdateFeedback("updateFeedbackRefreshed", "is-ok", {
            latest: state.updateStatus.latest_version,
          });
        } else if (state.updateStatus?.error) {
          setUpdateFeedback("updateFeedbackCheckFailed", "is-error", {
            error: state.updateStatus.error,
          });
        }
      });
    });
  }

  async function runUpdateTrigger(endpoint, token) {
    setUpdateFeedback("updateFeedbackProcessing", "");
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.error) {
          setUpdateFeedback(data.error, "is-error", null, true);
        } else {
          setUpdateFeedback("updateFeedbackHttpFail", "is-error", { status: res.status });
        }
        return;
      }
      if (endpoint === "/api/update/probes") {
        setUpdateFeedback("updateFeedbackProbesSent", "is-ok", {
          epoch: data.update_epoch,
        });
      } else if (data.mode === "self-update") {
        if (data.already_latest) {
          setUpdateFeedback("updateFeedbackPanelAlreadyLatest", "is-ok", {
            version: data.panel_version,
            latest: data.latest_version,
          });
        } else {
          setUpdateFeedback("updateFeedbackPanelUpdated", "is-ok", {
            from: data.from_version,
            to: data.to_version,
          });
          fetchUpdateStatus(true);
          setTimeout(() => {
            window.location.reload();
          }, 2500);
        }
      } else {
        setUpdateFeedback("updateFeedbackActionsDispatched", "is-ok", {
          workflow: data.workflow,
          ref: data.ref,
        });
      }
    } catch {
      setUpdateFeedback("updateFeedbackNetworkError", "is-error");
    }
  }

  if (els.updateActionForm && els.updateTokenInput) {
    els.updateActionForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const token = els.updateTokenInput.value.trim();
      if (!token) return;
      await runUpdateTrigger("/api/update/probes", token);
    });
  }

  if (els.triggerPanelBtn && els.updateTokenInput) {
    els.triggerPanelBtn.addEventListener("click", async () => {
      const token = els.updateTokenInput.value.trim();
      if (!token) {
        els.updateTokenInput.focus();
        setUpdateFeedback("updateFeedbackNeedToken", "is-error");
        return;
      }
      await runUpdateTrigger("/api/update/panel", token);
    });
  }

  function updateClock() {
    if (!els.sysClock) return;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const ss = String(now.getSeconds()).padStart(2, "0");
    els.sysClock.textContent = `SYS // ${hh}:${mm}:${ss}`;
  }
  updateClock();
  setInterval(updateClock, 1000);

  // One-click deployment interactive command generator
  function shellArg(raw) {
    const clean = String(raw ?? "").replace(/[\r\n\0]/g, "");
    if (/^[A-Za-z0-9_./:@=,-]+$/.test(clean)) {
      return `"${clean}"`;
    }
    return `'${clean.replace(/'/g, "'\\''")}'`;
  }

  const RAW_INSTALL_SCRIPT_URL =
    "https://raw.githubusercontent.com/yvbai233/prts-beacon/main/probe/install.sh";
  const DEFAULT_CN_MIRROR = "https://gh-proxy.com";

  function normalizeProxyOrigin(raw) {
    const cleaned = String(raw ?? "")
      .trim()
      .replace(/[\r\n\0]/g, "")
      .replace(/\/+$/, "");
    if (!/^https?:\/\/[A-Za-z0-9._~:/@+-]+$/i.test(cleaned)) {
      return "";
    }
    const rest = cleaned.slice(cleaned.indexOf("://") + 3);
    return rest ? cleaned : "";
  }

  function buildProbeInstallCommand() {
    const origin = window.location.origin;
    const useCnMirror = Boolean(els.deployCnMirrorCheck?.checked);
    const mirrorSelection = els.deployMirrorSelect?.value || DEFAULT_CN_MIRROR;
    const customMirror = normalizeProxyOrigin(els.deployMirrorCustomInput?.value || "");

    let scriptUrl = RAW_INSTALL_SCRIPT_URL;
    let selectedProxy = "";
    let useMirrorFallback = false;
    if (useCnMirror) {
      if (mirrorSelection === "custom") {
        if (customMirror) {
          selectedProxy = customMirror;
          scriptUrl = `${customMirror}/${RAW_INSTALL_SCRIPT_URL}`;
        } else {
          selectedProxy = DEFAULT_CN_MIRROR;
          useMirrorFallback = true;
          scriptUrl = `${DEFAULT_CN_MIRROR}/${RAW_INSTALL_SCRIPT_URL}`;
        }
      } else {
        selectedProxy = normalizeProxyOrigin(mirrorSelection) || DEFAULT_CN_MIRROR;
        useMirrorFallback = true;
        scriptUrl = `${selectedProxy}/${RAW_INSTALL_SCRIPT_URL}`;
      }
    }

    const name = (els.deployNameInput?.value || "").trim() || "node-01";
    const group = (els.deployGroupInput?.value || "").trim() || "default";
    const interval = (els.deployIntervalSelect?.value || "5").trim();
    const token = (els.deployTokenInput?.value || "").trim() || "<your-ingest-token>";
    const pingMode = els.deployPingModeSelect?.value || "default";
    const pingCustom = (els.deployPingCustomInput?.value || "").trim();
    const autoUpdate = els.deployAutoUpdateCheck ? els.deployAutoUpdateCheck.checked : true;

    const flags = [
      `  --url ${shellArg(origin)}`,
      `  --token ${shellArg(token)}`,
      `  --name ${shellArg(name)}`,
      `  --group ${shellArg(group)}`,
    ];
    if (interval !== "5") {
      flags.push(`  --interval ${shellArg(interval)}`);
    }
    if (pingMode === "none") {
      flags.push(`  --ping "none"`);
    } else if (pingMode === "custom" && pingCustom) {
      flags.push(`  --ping ${shellArg(pingCustom)}`);
    }
    if (useCnMirror) {
      if (useMirrorFallback) {
        flags.push("  --cn");
      }
      if (selectedProxy) {
        flags.push(`  --gh-proxy ${shellArg(selectedProxy)}`);
      }
    }
    if (!autoUpdate) {
      flags.push("  --no-auto-update");
    }

    const quotedScriptUrl = shellArg(scriptUrl);
    const lines = [
      `(command -v curl >/dev/null 2>&1 && curl -fsSL ${quotedScriptUrl} || wget -qO- ${quotedScriptUrl}) | sh -s -- \\`,
      ...flags.map((line, idx) => (idx < flags.length - 1 ? `${line} \\` : line)),
    ];
    return lines.join("\n");
  }

  function renderDeploySnippets() {
    const cmd = buildProbeInstallCommand();
    if (els.podmanSnippet) els.podmanSnippet.textContent = cmd;
    if (els.deploySnippet) els.deploySnippet.textContent = cmd;
  }

  async function copyWithFeedback(text, btn, idleLabelKey) {
    if (!btn) return;
    try {
      await navigator.clipboard.writeText(text || "");
      btn.textContent = t("copied");
    } catch {
      btn.textContent = t("copyFailed");
    }
    setTimeout(() => {
      btn.textContent = t(idleLabelKey);
    }, 1500);
  }

  function toggleDeployPanel(forceOpen) {
    if (!els.deployPanel) return;
    const nextHidden =
      typeof forceOpen === "boolean" ? !forceOpen : !els.deployPanel.hidden;
    els.deployPanel.hidden = nextHidden;
    if (!nextHidden) {
      if (els.updatePanel) els.updatePanel.hidden = true;
      renderDeploySnippets();
      scrollPanelIntoViewOnCompact(els.deployPanel);
    }
  }

  if (els.deployBtn) {
    els.deployBtn.addEventListener("click", () => toggleDeployPanel());
  }
  if (els.deployCloseBtn) {
    els.deployCloseBtn.addEventListener("click", () => toggleDeployPanel(false));
  }
  if (els.emptyCustomizeBtn) {
    els.emptyCustomizeBtn.addEventListener("click", () => {
      toggleDeployPanel(true);
      els.deployNameInput?.focus();
    });
  }
  if (els.deployPingModeSelect && els.deployPingCustomWrap) {
    els.deployPingModeSelect.addEventListener("change", () => {
      els.deployPingCustomWrap.hidden = els.deployPingModeSelect.value !== "custom";
      renderDeploySnippets();
    });
  }
  if (els.deployTokenToggleBtn && els.deployTokenInput) {
    els.deployTokenToggleBtn.addEventListener("click", () => {
      const show = els.deployTokenInput.type === "password";
      els.deployTokenInput.type = show ? "text" : "password";
      els.deployTokenToggleBtn.textContent = show ? t("tokenHide") : t("tokenShow");
    });
  }
  function syncDeployMirrorControls() {
    const useCn = Boolean(els.deployCnMirrorCheck?.checked);
    if (els.deployMirrorWrap) {
      els.deployMirrorWrap.hidden = !useCn;
    }
    if (els.deployMirrorCustomWrap) {
      const isCustom = useCn && els.deployMirrorSelect?.value === "custom";
      els.deployMirrorCustomWrap.hidden = !isCustom;
    }
  }
  if (els.deployCnMirrorCheck) {
    els.deployCnMirrorCheck.addEventListener("change", () => {
      syncDeployMirrorControls();
      renderDeploySnippets();
    });
  }
  if (els.deployMirrorSelect) {
    els.deployMirrorSelect.addEventListener("change", () => {
      syncDeployMirrorControls();
      renderDeploySnippets();
    });
  }
  syncDeployMirrorControls();
  for (const inputEl of [
    els.deployNameInput,
    els.deployGroupInput,
    els.deployIntervalSelect,
    els.deployPingCustomInput,
    els.deployTokenInput,
    els.deployAutoUpdateCheck,
    els.deployMirrorCustomInput,
  ]) {
    if (inputEl) {
      inputEl.addEventListener("input", renderDeploySnippets);
      inputEl.addEventListener("change", renderDeploySnippets);
    }
  }

  renderDeploySnippets();

  if (els.copySnippetBtn) {
    els.copySnippetBtn.addEventListener("click", () => {
      copyWithFeedback(els.podmanSnippet?.textContent || "", els.copySnippetBtn, "copyCmd");
    });
  }
  if (els.copyDeployBtn) {
    els.copyDeployBtn.addEventListener("click", () => {
      copyWithFeedback(els.deploySnippet?.textContent || "", els.copyDeployBtn, "copyCmd");
    });
  }

  async function checkPanelSetupHealth() {
    try {
      const res = await fetch("/api/health");
      if (!res.ok) return;
      const health = await res.json();
      if (els.setupBanner) {
        els.setupBanner.hidden = health.configured !== false;
      }
      if (health.version) {
        checkPanelHotReload(health.version);
      }
    } catch {
      // Ignore transient network errors on initial health probe
    }
  }

  // WS status display
  function setWsStatus(stateName, labelKey) {
    state.wsState = stateName;
    state.wsLabelKey = labelKey;
    els.wsStatus.setAttribute("data-state", stateName);
    els.wsStatusText.textContent = t(labelKey);
  }

  // Auth banner
  function showAuthPrompt(show) {
    state.needsAuth = show;
    els.authBanner.hidden = !show;
    els.tokenBtn.hidden = !show && !state.viewToken;
  }

  els.tokenBtn.addEventListener("click", () => {
    els.authBanner.hidden = !els.authBanner.hidden;
  });

  els.authForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const token = els.viewTokenInput.value.trim();
    if (!token) return;
    state.viewToken = token;
    localStorage.setItem("pulse_view_token", token);
    els.viewTokenInput.value = "";
    showAuthPrompt(false);
    state.wsFailCount = 0;
    state.reconnectDelay = 1000;
    exitHttpPollingMode();
    connectWebSocket();
  });

  // Filtering & Sorting
  function getSortedFilteredNodes() {
    const query = state.search.trim().toLowerCase();
    const list = Array.from(state.nodes.values());
    list.sort((a, b) => {
      const g = a.group.localeCompare(b.group);
      if (g !== 0) return g;
      return a.name.localeCompare(b.name);
    });

    return list.filter((node) => {
      if (state.activeGroup !== "all" && node.group !== state.activeGroup) {
        return false;
      }
      if (!query) return true;
      return (
        node.name.toLowerCase().includes(query) ||
        node.id.toLowerCase().includes(query) ||
        node.group.toLowerCase().includes(query) ||
        node.os.toLowerCase().includes(query)
      );
    });
  }

  function renderGroupTabs() {
    const counts = new Map();
    for (const node of state.nodes.values()) {
      counts.set(node.group, (counts.get(node.group) || 0) + 1);
    }
    const groups = Array.from(counts.keys()).sort();
    if (state.activeGroup !== "all" && !counts.has(state.activeGroup)) {
      state.activeGroup = "all";
    }

    const labels = [
      t("groupAll", { count: state.nodes.size }),
      ...groups.map((g) => `${g} (${counts.get(g)})`),
    ];
    const keys = ["all", ...groups];
    const keysSignature = keys.join("\0");

    if (state.renderedGroupKeys !== keysSignature) {
      els.groupTabs.innerHTML = keys
        .map((key, idx) => {
          const selected = state.activeGroup === key ? "true" : "false";
          return `<button class="group-tab" role="tab" type="button" data-group="${escapeHtml(
            key
          )}" aria-selected="${selected}">${escapeHtml(labels[idx])}</button>`;
        })
        .join("");
      state.renderedGroupKeys = keysSignature;
      return;
    }

    const buttons = els.groupTabs.children;
    for (let i = 0; i < keys.length && i < buttons.length; i++) {
      const btn = buttons[i];
      const selected = state.activeGroup === keys[i] ? "true" : "false";
      if (btn.textContent !== labels[i]) {
        btn.textContent = labels[i];
      }
      if (btn.getAttribute("aria-selected") !== selected) {
        btn.setAttribute("aria-selected", selected);
      }
    }
  }

  els.groupTabs.addEventListener("click", (e) => {
    const btn = e.target.closest(".group-tab");
    if (!btn) return;
    state.activeGroup = btn.getAttribute("data-group") || "all";
    render();
  });

  els.searchInput.addEventListener("input", () => {
    state.search = els.searchInput.value;
    renderTable();
  });

  // Inline Sparkline SVG (hard angular polyline + deep navy fill + terminal square point)
  function buildSparklineSvg(points) {
    const w = 72;
    const h = 22;
    if (!points || points.length < 2) {
      return `<svg class="sparkline" viewBox="0 0 ${w} ${h}" aria-hidden="true"></svg>`;
    }

    const coords = points.map((pt, i) => {
      const x = (i / Math.max(1, points.length - 1)) * (w - 4) + 2;
      const clamped = Math.min(100, Math.max(0, pt.cpu));
      const y = h - 3 - (clamped / 100) * (h - 6);
      return [x, y];
    });

    const linePts = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    const firstX = coords[0][0].toFixed(1);
    const last = coords[coords.length - 1];
    const areaPts = `${firstX},${h - 1} ${linePts} ${last[0].toFixed(1)},${h - 1}`;

    return `<svg class="sparkline" viewBox="0 0 ${w} ${h}" aria-hidden="true">
      <polygon fill="var(--chart-area-fill)" fill-opacity="var(--spark-area-opacity)" points="${areaPts}" />
      <polyline fill="none" stroke="var(--cyan)" stroke-width="1.5" points="${linePts}" />
      <rect class="chart-marker" style="color:var(--cyan)" x="${(last[0] - 1.5).toFixed(1)}" y="${(last[1] - 1.5).toFixed(1)}" width="3" height="3" />
    </svg>`;
  }

  function renderAggregate() {
    const all = Array.from(state.nodes.values());
    const online = all.filter(isOnline);

    const avgCpu =
      online.length > 0
        ? online.reduce((sum, n) => sum + n.cpu.usage, 0) / online.length
        : 0;
    const memUsed = online.reduce((sum, n) => sum + n.mem.used, 0);
    const memTotal = online.reduce((sum, n) => sum + n.mem.total, 0);
    const rxRate = online.reduce((sum, n) => sum + n.net.rx_rate, 0);
    const txRate = online.reduce((sum, n) => sum + n.net.tx_rate, 0);

    // Total inbound/outbound traffic across all tracked nodes
    const totalRx = all.reduce((sum, n) => sum + (n.net?.rx_total || 0), 0);
    const totalTx = all.reduce((sum, n) => sum + (n.net?.tx_total || 0), 0);

    const nb = (s) => String(s).replace(/ /g, "\u00A0");
    els.aggNodes.textContent = `${online.length} / ${all.length}`;
    els.aggCpu.textContent = `${avgCpu.toFixed(1)}%`;
    els.aggMem.textContent = `${nb(formatBytes(memUsed))} / ${nb(formatBytes(memTotal))}`;
    els.aggNet.textContent = `↓\u00A0${nb(formatRate(rxRate))} · ↑\u00A0${nb(formatRate(txRate))}`;
    els.aggTraffic.textContent = `↓\u00A0${nb(formatBytes(totalRx))} / ↑\u00A0${nb(formatBytes(totalTx))}`;
    els.aggTrafficSum.textContent = t("aggTrafficCombined", {
      total: formatBytes(totalRx + totalTx),
    });
  }

  function buildNodeCellHtmls(node) {
    const online = isOnline(node);
    const memPct = node.mem.total > 0 ? (node.mem.used / node.mem.total) * 100 : 0;
    const diskPct = node.disk.total > 0 ? (node.disk.used / node.disk.total) * 100 : 0;
    const series = state.history.get(node.id) || [];
    const statusText = online
      ? `${escapeHtml(node.os)} · ${escapeHtml(node.arch)}${
          node.version ? ` · v${escapeHtml(node.version)}` : ""
        }`
      : escapeHtml(t("nodeOfflineMeta", { ago: formatAgo(node.last_seen) }));

    return [
      `<div class="node-cell">
        <span class="status-diamond ${online ? "" : "offline"}"></span>
        <div>
          <div class="node-name-row">
            <span class="node-name">${escapeHtml(node.name)}</span>
            <span class="group-tag mono">${escapeHtml(node.group)}</span>
          </div>
          <div class="node-meta mono">${statusText}</div>
        </div>
        <span class="mobile-chevron" aria-hidden="true">›</span>
      </div>`,
      `<div class="metric-stack">
        <div class="cpu-row">
          <span class="metric-main mono">${node.cpu.usage.toFixed(1)}%</span>
          ${buildSparklineSvg(series)}
        </div>
        <div class="bar-track"><div class="bar-fill ${barLevelClass(node.cpu.usage, "is-cpu")}" style="width:${Math.min(100, node.cpu.usage).toFixed(1)}%"></div></div>
      </div>`,
      `<div class="metric-stack">
        <span class="metric-main mono">${memPct.toFixed(1)}%</span>
        <div class="bar-track"><div class="bar-fill ${barLevelClass(memPct)}" style="width:${Math.min(100, memPct).toFixed(1)}%"></div></div>
        <span class="metric-sub mono">${formatBytes(node.mem.used)} / ${formatBytes(node.mem.total)}</span>
      </div>`,
      `<div class="metric-stack">
        <span class="metric-main mono">${diskPct.toFixed(1)}%</span>
        <div class="bar-track"><div class="bar-fill ${barLevelClass(diskPct)}" style="width:${Math.min(100, diskPct).toFixed(1)}%"></div></div>
        <span class="metric-sub mono">${formatBytes(node.disk.used)} / ${formatBytes(node.disk.total)}</span>
      </div>`,
      `<div class="metric-stack">
        <span class="metric-main mono">↓ ${formatRate(node.net.rx_rate)} · ↑ ${formatRate(node.net.tx_rate)}</span>
        <span class="metric-sub mono">${escapeHtml(
          t("nodeTrafficTotal", {
            rx: formatBytes(node.net.rx_total),
            tx: formatBytes(node.net.tx_total),
          })
        )}</span>
      </div>`,
      buildPingCellHtml(node.pings),
      `<div class="metric-stack">
        <span class="metric-main mono">${node.cpu.load.map((v) => v.toFixed(2)).join(" ")}</span>
        <span class="metric-sub mono">${escapeHtml(
          t("nodeUptimeShort", { duration: formatDuration(node.uptime) })
        )}</span>
      </div>`,
    ];
  }

  function createNodeRow(id) {
    const tr = document.createElement("tr");
    tr.setAttribute("data-id", id);
    tr._cellCache = ["", "", "", "", "", "", ""];
    for (let i = 0; i < 7; i++) {
      tr.appendChild(document.createElement("td"));
    }
    return tr;
  }

  function renderTable() {
    const totalCount = state.nodes.size;
    els.emptyState.hidden = totalCount > 0;
    els.tableWrap.hidden = totalCount === 0;

    if (totalCount === 0) {
      els.fleetTbody.innerHTML = "";
      state.rowMap.clear();
      return;
    }

    const visible = getSortedFilteredNodes();
    if (visible.length === 0) {
      state.rowMap.clear();
      els.fleetTbody.innerHTML = `<tr><td colspan="7" class="metric-sub">${escapeHtml(
        t("tableNoMatch")
      )}</td></tr>`;
      return;
    }

    // Clear empty-filter placeholder row if present
    for (const child of Array.from(els.fleetTbody.children)) {
      if (!child.hasAttribute("data-id")) {
        child.remove();
      }
    }

    const visibleIds = new Set(visible.map((n) => n.id));
    for (const [id, tr] of state.rowMap.entries()) {
      if (!visibleIds.has(id)) {
        tr.remove();
        state.rowMap.delete(id);
      }
    }

    const cardLabels = [
      null,
      t("cardCpu"),
      t("cardMem"),
      t("cardDisk"),
      t("cardTraffic"),
      t("cardPing"),
      t("cardLoad"),
    ];

    visible.forEach((node, idx) => {
      let tr = state.rowMap.get(node.id);
      if (!tr) {
        tr = createNodeRow(node.id);
        state.rowMap.set(node.id, tr);
      }

      const online = isOnline(node);
      const nextClass = online ? "" : "is-offline";
      if (tr.className !== nextClass) {
        tr.className = nextClass;
      }

      const selected = state.selectedId === node.id ? "true" : "false";
      if (tr.getAttribute("aria-selected") !== selected) {
        tr.setAttribute("aria-selected", selected);
      }

      const cellHtmls = buildNodeCellHtmls(node);
      const cells = tr.children;
      for (let i = 0; i < 7; i++) {
        if (cardLabels[i] && cells[i].getAttribute("data-label") !== cardLabels[i]) {
          cells[i].setAttribute("data-label", cardLabels[i]);
        }
        if (tr._cellCache[i] !== cellHtmls[i]) {
          cells[i].innerHTML = cellHtmls[i];
          tr._cellCache[i] = cellHtmls[i];
        }
      }

      const currentAtIdx = els.fleetTbody.children[idx];
      if (currentAtIdx !== tr) {
        els.fleetTbody.insertBefore(tr, currentAtIdx || null);
      }
    });
  }

  function triggerSweepScan() {
    if (!els.inspScan) return;
    els.inspScan.classList.remove("is-scanning");
    void els.inspScan.offsetWidth;
    els.inspScan.classList.add("is-scanning");
  }

  function openInspector(id) {
    if (!id || !state.nodes.has(id)) return;
    const wasOpen = Boolean(state.selectedId);
    const changed = state.selectedId !== id;
    state.selectedId = id;
    els.removeForm.hidden = true;
    resetInspectorDragStyle();

    if (
      !wasOpen &&
      isMobileViewport() &&
      !state.inspectorHistoryPushed &&
      typeof history !== "undefined" &&
      typeof history.pushState === "function"
    ) {
      try {
        history.pushState({ prtsSheet: "inspector" }, "");
        state.inspectorHistoryPushed = true;
      } catch {
        // Ignore restricted history state
      }
    }

    render();

    if (isMobileViewport()) {
      if (els.inspector && (changed || !wasOpen)) {
        els.inspector.scrollTop = 0;
      }
    } else if (isTabletStackedViewport()) {
      scrollPanelIntoViewOnCompact(els.inspector);
    }

    if (changed) {
      triggerSweepScan();
    }
  }

  function closeInspector(opts = {}) {
    if (!state.selectedId && !opts.force) return;
    state.selectedId = null;
    els.removeForm.hidden = true;
    if (els.ingestTokenInput) {
      els.ingestTokenInput.value = "";
    }
    resetInspectorDragStyle();

    const shouldPopHistory = !opts.fromPopstate && state.inspectorHistoryPushed;
    state.inspectorHistoryPushed = false;
    render();

    if (
      shouldPopHistory &&
      typeof history !== "undefined" &&
      typeof history.back === "function"
    ) {
      state.pendingHistoryBack++;
      try {
        history.back();
      } catch {
        state.pendingHistoryBack = Math.max(0, state.pendingHistoryBack - 1);
      }
    }
  }

  els.fleetTbody.addEventListener("click", (e) => {
    const row = e.target.closest("tr[data-id]");
    if (!row) return;
    const id = row.getAttribute("data-id");
    if (!id) return;
    openInspector(id);
  });

  // Tactical hard-angled SVG trend chart (Section 11.2)
  function renderMultiLineChart(svgEl, series, lines, maxVal, formatLabel, options = {}) {
    const w = 420;
    const h = 140;
    const padL = 8;
    const padR = 8;
    const padT = 16;
    const padB = 12;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;
    const baseY = padT + innerH;
    const drawArea = options.area !== false;

    let svg = [0.25, 0.5, 0.75]
      .map((r) => {
        const y = (padT + innerH * r).toFixed(1);
        return `<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="var(--chart-grid)" stroke-width="0.75" stroke-dasharray="2,2" />`;
      })
      .join("");

    let hasAnyValid = false;
    const lineSegments = lines.map((line) => {
      const segments = [];
      const nullXs = [];
      let currentSeg = [];

      series.forEach((pt, idx) => {
        const x =
          series.length <= 1
            ? padL + innerW * 0.5
            : padL + (idx / (series.length - 1)) * innerW;
        const raw = line.get(pt);
        if (raw === null || raw === undefined || !Number.isFinite(raw)) {
          if (raw === null) {
            nullXs.push(x);
          }
          if (currentSeg.length > 0) {
            segments.push(currentSeg);
            currentSeg = [];
          }
          return;
        }
        hasAnyValid = true;
        const ratio = maxVal > 0 ? Math.min(1, Math.max(0, raw / maxVal)) : 0;
        const y = padT + innerH * (1 - ratio);
        currentSeg.push([x, y, idx]);
      });

      if (currentSeg.length > 0) {
        segments.push(currentSeg);
      }
      return { line, segments, nullXs };
    });

    const hasAnyTimeout = lineSegments.some((item) => item.nullXs.length > 0);
    if (!hasAnyValid && !hasAnyTimeout) {
      if (options.emptyText) {
        svg += `<text x="${w / 2}" y="${h / 2 + 4}" text-anchor="middle" fill="var(--ink-35)" font-size="11" font-family="var(--font-mono)">${escapeHtml(
          options.emptyText
        )}</text>`;
      }
      svgEl.innerHTML = svg;
      return;
    }

    svg += `<text x="8" y="12" fill="var(--ink-60)" font-size="10" font-family="var(--font-mono)">MAX // ${escapeHtml(
      formatLabel(maxVal)
    )}</text>`;

    const markerStep = Math.max(1, Math.floor(series.length / 10));

    lineSegments.forEach(({ line, segments, nullXs }, lineIdx) => {
      nullXs.forEach((x) => {
        svg += `<rect x="${(x - 1).toFixed(1)}" y="${(baseY - 3).toFixed(
          1
        )}" width="2" height="3" fill="var(--crimson)" />`;
      });

      let lastCoord = null;
      segments.forEach((seg) => {
        if (seg.length >= 2) {
          const ptsStr = seg.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
          if (lineIdx === 0 && drawArea) {
            const firstX = seg[0][0].toFixed(1);
            const lastX = seg[seg.length - 1][0].toFixed(1);
            svg += `<polygon fill="var(--chart-area-fill)" fill-opacity="var(--chart-area-opacity)" points="${firstX},${baseY.toFixed(
              1
            )} ${ptsStr} ${lastX},${baseY.toFixed(1)}" />`;
          }
          svg += `<polyline fill="none" stroke="${line.color}" stroke-width="1.5" stroke-linejoin="miter" points="${ptsStr}" />`;
        }

        seg.forEach(([x, y, idx], pos) => {
          const isEndpoint = pos === 0 || pos === seg.length - 1;
          if (isEndpoint || idx % markerStep === 0) {
            svg += `<rect class="chart-marker" style="color:${line.color}" x="${(x - 1.5).toFixed(1)}" y="${(y - 1.5).toFixed(
              1
            )}" width="3" height="3" />`;
          }
          lastCoord = [x, y];
        });
      });

      if (lineIdx === 0 && lastCoord) {
        svg += `<line x1="${lastCoord[0].toFixed(1)}" y1="${lastCoord[1].toFixed(
          1
        )}" x2="${lastCoord[0].toFixed(1)}" y2="${baseY.toFixed(
          1
        )}" stroke="var(--chart-crosshair)" stroke-width="1" stroke-dasharray="2,2" />`;
      }
    });

    svgEl.innerHTML = svg;
  }

  function renderInspector() {
    const node = state.selectedId ? state.nodes.get(state.selectedId) : null;
    if (!node) {
      els.inspector.hidden = true;
      els.workspace.classList.remove("has-inspector");
      syncMobileSheetState();
      return;
    }

    els.inspector.hidden = false;
    els.workspace.classList.add("has-inspector");
    syncMobileSheetState();

    const online = isOnline(node);
    els.inspDot.className = `status-diamond ${online ? "" : "offline"}`;
    els.inspName.textContent = node.name;
    els.inspGroup.textContent = node.group;
    els.inspSub.textContent = `${node.id} · ${node.os} (${node.arch}) · ${
      online
        ? t("inspectorOnline")
        : t("nodeOfflineMeta", { ago: formatAgo(node.last_seen) })
    }`;

    const series = state.history.get(node.id) || [];
    renderMultiLineChart(
      els.chartCompute,
      series,
      [
        { color: "var(--cyan)", get: (p) => p.cpu },
        { color: "var(--orange)", get: (p) => p.mem_pct },
      ],
      100,
      (v) => `${v}%`
    );

    const maxRate = Math.max(
      1024,
      ...series.map((p) => Math.max(p.rx_rate, p.tx_rate))
    );
    renderMultiLineChart(
      els.chartNetwork,
      series,
      [
        { color: "var(--cyan)", get: (p) => p.rx_rate },
        { color: "var(--rhodes-blue)", get: (p) => p.tx_rate },
      ],
      maxRate,
      (v) => formatRate(v)
    );

    const pingTargets = [];
    const pingTargetSet = new Set();
    const latestPingByName = new Map();
    if (Array.isArray(node.pings)) {
      for (const p of node.pings) {
        latestPingByName.set(p.name, p);
        if (!pingTargetSet.has(p.name) && pingTargets.length < 6) {
          pingTargetSet.add(p.name);
          pingTargets.push(p.name);
        }
      }
    }
    for (let i = series.length - 1; i >= 0 && pingTargets.length < 6; i--) {
      const ptPings = series[i].pings;
      if (!ptPings) continue;
      for (const name of Object.keys(ptPings)) {
        if (!pingTargetSet.has(name) && pingTargets.length < 6) {
          pingTargetSet.add(name);
          pingTargets.push(name);
        }
      }
    }

    if (pingTargets.length === 0) {
      els.chartPingLegend.innerHTML = `<span class="legend-item">${escapeHtml(
        t("pingNotConfigured")
      )}</span>`;
    } else {
      els.chartPingLegend.innerHTML = pingTargets
        .map((name, idx) => {
          const latest = latestPingByName.get(name);
          const suffix = latest ? ` ${formatPingMs(latest.rtt_ms)}` : "";
          const displayName = localizePingName(name);
          return `<span class="legend-item"><i class="swatch swatch-ping-${idx % PING_COLORS.length}"></i>${escapeHtml(
            displayName
          )}${escapeHtml(suffix)}</span>`;
        })
        .join("");
    }

    let maxObservedRtt = 0;
    for (const pt of series) {
      if (!pt.pings) continue;
      for (const name of pingTargets) {
        const val = pt.pings[name];
        if (typeof val === "number" && Number.isFinite(val) && val > maxObservedRtt) {
          maxObservedRtt = val;
        }
      }
    }
    const maxRtt = Math.max(50, Math.ceil((maxObservedRtt * 1.15) / 10) * 10);
    const pingLines = pingTargets.map((name, idx) => ({
      color: PING_COLORS[idx % PING_COLORS.length],
      get: (pt) => {
        if (!pt.pings || !Object.prototype.hasOwnProperty.call(pt.pings, name)) {
          return undefined;
        }
        return pt.pings[name];
      },
    }));

    renderMultiLineChart(
      els.chartPing,
      series,
      pingLines,
      maxRtt,
      (v) => `${Math.round(v)} ms`,
      { area: false, emptyText: t("pingEmptyChart") }
    );

    const memPct = node.mem.total > 0 ? ((node.mem.used / node.mem.total) * 100).toFixed(1) : "0.0";
    const diskPct = node.disk.total > 0 ? ((node.disk.used / node.disk.total) * 100).toFixed(1) : "0.0";
    const swapText =
      node.mem.swap_total > 0
        ? `${formatBytes(node.mem.swap_used)} / ${formatBytes(node.mem.swap_total)}`
        : t("swapDisabled");

    const rxTotal = node.net?.rx_total || 0;
    const txTotal = node.net?.tx_total || 0;

    const specs = [
      [t("specRxTotal"), formatBytes(rxTotal)],
      [t("specTxTotal"), formatBytes(txTotal)],
      [t("specTotalTraffic"), formatBytes(rxTotal + txTotal)],
      [t("specNetRate"), `↓ ${formatRate(node.net.rx_rate)} · ↑ ${formatRate(node.net.tx_rate)}`],
      [
        t("specCpu"),
        t("specCpuVal", {
          cores: node.cpu.cores,
          usage: node.cpu.usage.toFixed(1),
        }),
      ],
      [t("specLoad"), node.cpu.load.map((v) => v.toFixed(2)).join(" / ")],
      [t("specMem"), `${formatBytes(node.mem.used)} / ${formatBytes(node.mem.total)} (${memPct}%)`],
      [t("specSwap"), swapText],
      [
        t("specDisk"),
        `${formatBytes(node.disk.used)} / ${formatBytes(node.disk.total)} (${diskPct}%)`,
      ],
      [t("specTcp"), String(node.tcp ? node.tcp.inuse : 0)],
      [
        t("specUptime"),
        t("specUptimeVal", {
          duration: formatDuration(node.uptime),
          ago: formatAgo(node.last_seen),
        }),
      ],
      [
        t("specProbeVersion"),
        node.version ? `v${node.version}` : t("probeVersionUnreported"),
      ],
      [t("specNodeId"), node.id],
    ];

    if (Array.isArray(node.pings) && node.pings.length > 0) {
      for (const p of node.pings) {
        specs.push([
          t("specPingPrefix", { name: localizePingName(p.name) }),
          t("specPingVal", {
            rtt: formatPingMs(p.rtt_ms),
            loss: p.loss.toFixed(1),
            target: p.target,
          }),
        ]);
      }
    }

    els.inspSpecs.innerHTML = specs
      .map(
        ([k, v]) =>
          `<div class="spec-item"><dt>${escapeHtml(k)}</dt><dd class="mono">${escapeHtml(
            v
          )}</dd></div>`
      )
      .join("");
  }

  els.inspClose.addEventListener("click", () => {
    closeInspector();
  });

  if (els.mobileBackdrop) {
    els.mobileBackdrop.addEventListener("click", () => {
      closeInspector();
    });
  }

  // Mobile bottom-sheet swipe-down to dismiss
  if (els.inspector) {
    let dragActive = false;
    let dragLocked = false;
    let startX = 0;
    let startY = 0;
    let lastDy = 0;
    let startTime = 0;

    els.inspector.addEventListener(
      "touchstart",
      (e) => {
        if (!isMobileViewport() || !state.selectedId || !e.touches || e.touches.length !== 1) {
          dragActive = false;
          return;
        }
        if (
          e.target &&
          typeof e.target.closest === "function" &&
          e.target.closest("button, input, select, textarea, a")
        ) {
          dragActive = false;
          return;
        }
        const onHeader = Boolean(
          e.target &&
            typeof e.target.closest === "function" &&
            e.target.closest("#insp-handle, .section-bar, .inspector-head")
        );
        if (!onHeader && (els.inspector.scrollTop || 0) > 2) {
          dragActive = false;
          return;
        }
        dragActive = true;
        dragLocked = false;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        lastDy = 0;
        startTime = Date.now();
      },
      { passive: true }
    );

    els.inspector.addEventListener(
      "touchmove",
      (e) => {
        if (!dragActive || !e.touches || e.touches.length !== 1) return;
        const dy = e.touches[0].clientY - startY;
        const dx = e.touches[0].clientX - startX;
        if (!dragLocked) {
          if (dy <= 8) return;
          if (Math.abs(dx) > dy || (els.inspector.scrollTop || 0) > 2) {
            dragActive = false;
            return;
          }
          dragLocked = true;
          els.inspector.classList.add("is-dragging");
        }
        if (e.cancelable) {
          e.preventDefault();
        }
        lastDy = Math.max(0, Math.min(dy, 420));
        if (els.inspector.style) {
          els.inspector.style.transform = `translateY(${lastDy}px)`;
        }
        if (els.mobileBackdrop && els.mobileBackdrop.style) {
          const fade = Math.max(0.25, 1 - lastDy / 320);
          els.mobileBackdrop.style.opacity = fade.toFixed(2);
        }
      },
      { passive: false }
    );

    const finishDrag = () => {
      if (!dragActive) return;
      const wasLocked = dragLocked;
      const dy = lastDy;
      const elapsed = Math.max(1, Date.now() - startTime);
      dragActive = false;
      dragLocked = false;
      lastDy = 0;
      if (!wasLocked) return;

      els.inspector.classList.remove("is-dragging");
      const velocity = dy / elapsed;
      if (dy >= 72 || (dy >= 28 && velocity >= 0.45)) {
        closeInspector();
      } else {
        if (els.inspector.style) {
          els.inspector.style.transition = "transform 180ms var(--ease-tactical)";
          els.inspector.style.transform = "translateY(0)";
        }
        if (els.mobileBackdrop && els.mobileBackdrop.style) {
          els.mobileBackdrop.style.opacity = "";
        }
        setTimeout(() => {
          if (!dragLocked) {
            resetInspectorDragStyle();
          }
        }, 200);
      }
    };

    els.inspector.addEventListener("touchend", finishDrag, { passive: true });
    els.inspector.addEventListener("touchcancel", finishDrag, { passive: true });
  }

  window.addEventListener("popstate", () => {
    if (state.pendingHistoryBack > 0) {
      state.pendingHistoryBack--;
      return;
    }
    if (state.inspectorHistoryPushed || (state.selectedId && isMobileViewport())) {
      state.inspectorHistoryPushed = false;
      closeInspector({ fromPopstate: true });
    }
  });

  if (typeof document.addEventListener === "function") {
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (els.removeForm && !els.removeForm.hidden) {
        els.removeForm.hidden = true;
        if (els.ingestTokenInput) els.ingestTokenInput.value = "";
      } else if (state.selectedId) {
        closeInspector();
      } else if (els.deployPanel && !els.deployPanel.hidden) {
        toggleDeployPanel(false);
      } else if (els.updatePanel && !els.updatePanel.hidden) {
        els.updatePanel.hidden = true;
      }
    });
  }

  if (typeof window.matchMedia === "function") {
    const mobileMq = window.matchMedia("(max-width: 720px)");
    const onViewportChange = () => syncMobileSheetState();
    if (typeof mobileMq.addEventListener === "function") {
      mobileMq.addEventListener("change", onViewportChange);
    } else if (typeof mobileMq.addListener === "function") {
      mobileMq.addListener(onViewportChange);
    }
  }

  function setRemoveError(key, vars = null) {
    state.removeErrorState = { key, vars };
    if (els.removeError) {
      els.removeError.textContent = t(key, vars);
    }
  }

  els.inspRemoveToggle.addEventListener("click", () => {
    setRemoveError("removePrompt");
    els.removeForm.hidden = !els.removeForm.hidden;
  });

  els.removeCancel.addEventListener("click", () => {
    els.removeForm.hidden = true;
    els.ingestTokenInput.value = "";
  });

  els.removeForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.selectedId) return;
    const token = els.ingestTokenInput.value.trim();
    if (!token) return;

    try {
      const res = await fetch(`/api/nodes/${encodeURIComponent(state.selectedId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        if (res.status === 401) {
          setRemoveError("removeInvalidToken");
        } else {
          setRemoveError("removeHttpFail", { status: res.status });
        }
        return;
      }
      state.nodes.delete(state.selectedId);
      state.history.delete(state.selectedId);
      closeInspector();
    } catch {
      setRemoveError("removeNetworkError");
    }
  });

  function render() {
    renderAggregate();
    renderGroupTabs();
    renderTable();
    renderInspector();
    renderUpdateCenter();
  }

  // Data hydration & WebSocket lifecycle
  function applySnapshot(nodes, historyObj, panelVersion) {
    checkPanelHotReload(panelVersion);
    state.hasHydrated = true;
    state.nodes.clear();
    state.history.clear();
    for (const node of nodes || []) {
      state.nodes.set(node.id, node);
    }
    for (const [id, points] of Object.entries(historyObj || {})) {
      state.history.set(id, points.slice(-MAX_HISTORY));
    }
    if (state.selectedId && !state.nodes.has(state.selectedId)) {
      closeInspector();
      ensureUpdatePollStarted();
      return;
    }
    render();
    ensureUpdatePollStarted();
  }

  function applyUpdate(node, point) {
    state.hasHydrated = true;
    state.nodes.set(node.id, node);
    let series = state.history.get(node.id);
    if (!series) {
      series = [];
      state.history.set(node.id, series);
    }
    if (point) {
      series.push(point);
      if (series.length > MAX_HISTORY) {
        series.splice(0, series.length - MAX_HISTORY);
      }
    }
    render();
  }

  async function fetchSnapshotFallback() {
    try {
      const headers = {};
      if (state.viewToken) {
        headers.Authorization = `Bearer ${state.viewToken}`;
      }
      const res = await fetch("/api/nodes", { headers });
      if (res.status === 401) {
        setWsStatus("closed", "wsLocked");
        showAuthPrompt(true);
        return false;
      }
      if (!res.ok) return false;
      const data = await res.json();
      showAuthPrompt(false);
      applySnapshot(data.nodes, data.history, data.panel_version);
      return true;
    } catch {
      return false;
    }
  }

  function scheduleReconnect() {
    if (state.reconnectTimer) return;
    const delay = state.reconnectDelay;
    state.reconnectDelay = Math.min(20000, state.reconnectDelay * 2);
    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null;
      connectWebSocket();
    }, delay);
  }

  function stopHeartbeat() {
    if (state.heartbeatTimer) {
      clearInterval(state.heartbeatTimer);
      state.heartbeatTimer = null;
    }
  }

  function clearWsConnectTimer() {
    if (state.wsConnectTimer) {
      clearTimeout(state.wsConnectTimer);
      state.wsConnectTimer = null;
    }
  }

  function closeBgWs() {
    const bg = state.bgWs;
    state.bgWs = null;
    if (bg) {
      try {
        bg.close();
      } catch {
        // Ignore
      }
    }
  }

  function exitHttpPollingMode() {
    state.httpPollMode = false;
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
    if (state.bgWsTimer) {
      clearInterval(state.bgWsTimer);
      state.bgWsTimer = null;
    }
    closeBgWs();
  }

  function openRawWebSocket() {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${window.location.host}/api/ws`;
    if (state.viewToken) {
      return new WebSocket(wsUrl, [
        "pulse-v1",
        `bearer.${encodeBase64Url(state.viewToken)}`,
      ]);
    }
    return new WebSocket(wsUrl);
  }

  function attachActiveWsLifecycle(ws, alreadyOpen = false) {
    state.ws = ws;
    exitHttpPollingMode();
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }

    const onOpen = () => {
      if (state.ws !== ws) return;
      clearWsConnectTimer();
      state.wsFailCount = 0;
      state.reconnectDelay = 1000;
      setWsStatus("open", "wsOpen");
      showAuthPrompt(false);
      stopHeartbeat();
      state.heartbeatTimer = setInterval(() => {
        if (state.ws === ws && ws.readyState === WebSocket.OPEN) {
          ws.send("ping");
        }
      }, HEARTBEAT_MS);
    };

    ws.addEventListener("open", onOpen);

    ws.addEventListener("message", (event) => {
      if (state.ws !== ws) return;
      if (state.wsState !== "open" || state.wsLabelKey !== "wsOpen") {
        onOpen();
      }
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "snapshot") {
          applySnapshot(msg.nodes, msg.history, msg.panel_version);
        } else if (msg.type === "update") {
          applyUpdate(msg.node, msg.point);
        } else if (msg.type === "remove") {
          state.nodes.delete(msg.id);
          state.history.delete(msg.id);
          if (state.selectedId === msg.id) {
            closeInspector();
          } else {
            render();
          }
        }
      } catch {
        // Ignore malformed frame
      }
    });

    ws.addEventListener("close", async () => {
      if (state.ws !== ws) return;
      state.ws = null;
      clearWsConnectTimer();
      stopHeartbeat();
      state.wsFailCount++;

      const ok = await fetchSnapshotFallback();
      if (state.ws || state.needsAuth) {
        return;
      }
      if (ok && state.wsFailCount >= 2) {
        enterHttpPollingMode();
        return;
      }
      setWsStatus("closed", "wsRetry");
      scheduleReconnect();
    });

    ws.addEventListener("error", () => {
      // Handled by close listener
    });

    if (alreadyOpen) {
      onOpen();
    }
  }

  function probeBackgroundWebSocket() {
    if (!state.httpPollMode || state.ws || state.bgWs || state.needsAuth) return;
    let probe;
    try {
      probe = openRawWebSocket();
    } catch {
      return;
    }
    state.bgWs = probe;
    const probeTimer = setTimeout(() => {
      if (state.bgWs === probe && probe.readyState === WebSocket.CONNECTING) {
        state.bgWs = null;
        try {
          probe.close();
        } catch {
          // Ignore
        }
      }
    }, WS_CONNECT_TIMEOUT_MS);

    probe.addEventListener("open", () => {
      clearTimeout(probeTimer);
      if (state.bgWs !== probe) {
        try {
          probe.close();
        } catch {
          // Ignore
        }
        return;
      }
      state.bgWs = null;
      attachActiveWsLifecycle(probe, true);
    });

    probe.addEventListener("close", () => {
      clearTimeout(probeTimer);
      if (state.bgWs === probe) {
        state.bgWs = null;
      }
    });

    probe.addEventListener("error", () => {
      clearTimeout(probeTimer);
      if (state.bgWs === probe) {
        state.bgWs = null;
      }
    });
  }

  function enterHttpPollingMode() {
    if (state.httpPollMode) {
      setWsStatus("open", "wsPolling");
      return;
    }
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }
    state.httpPollMode = true;
    setWsStatus("open", "wsPolling");

    state.pollTimer = setInterval(async () => {
      if (!state.httpPollMode || state.ws || state.pollInFlight) return;
      state.pollInFlight = true;
      try {
        const ok = await fetchSnapshotFallback();
        if (state.needsAuth) {
          exitHttpPollingMode();
          return;
        }
        if (ok) {
          if (state.httpPollMode && !state.ws) {
            setWsStatus("open", "wsPolling");
          }
        } else if (state.httpPollMode && !state.ws) {
          setWsStatus("closed", "wsRetry");
        }
      } finally {
        state.pollInFlight = false;
      }
    }, HTTP_POLL_INTERVAL_MS);

    state.bgWsTimer = setInterval(() => {
      probeBackgroundWebSocket();
    }, WS_BG_RETRY_MS);
  }

  async function connectWebSocket() {
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }

    const prevWs = state.ws;
    state.ws = null;
    if (prevWs) {
      try {
        prevWs.close();
      } catch {
        // Ignore
      }
    }
    clearWsConnectTimer();
    stopHeartbeat();
    setWsStatus("connecting", "wsConnecting");

    let ws;
    try {
      ws = openRawWebSocket();
    } catch {
      state.wsFailCount++;
      const ok = await fetchSnapshotFallback();
      if (state.ws || state.needsAuth) return;
      if (ok && state.wsFailCount >= 2) {
        enterHttpPollingMode();
        return;
      }
      setWsStatus("closed", "wsOffline");
      scheduleReconnect();
      return;
    }

    attachActiveWsLifecycle(ws, false);

    state.wsConnectTimer = setTimeout(() => {
      if (state.ws === ws && ws.readyState === WebSocket.CONNECTING) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
      }
    }, WS_CONNECT_TIMEOUT_MS);
  }

  function refreshLocalizedUi() {
    if (i18n && typeof i18n.refreshLocale === "function") {
      i18n.refreshLocale();
      i18n.applyDocumentI18n(document);
      if (els.langSelect && typeof i18n.getLocalePreference === "function") {
        els.langSelect.value = i18n.getLocalePreference();
      }
    }
    setWsStatus(state.wsState, state.wsLabelKey);
    if (els.deployTokenToggleBtn && els.deployTokenInput) {
      els.deployTokenToggleBtn.textContent =
        els.deployTokenInput.type === "text" ? t("tokenHide") : t("tokenShow");
    }
    if (state.hotReloadScheduled && state.hotReloadVersion && els.reloadMsg) {
      els.reloadMsg.textContent = t("reloadBannerVersion", {
        version: state.hotReloadVersion,
      });
    }
    if (state.updateFeedbackState && els.updateFeedback) {
      const fb = state.updateFeedbackState;
      els.updateFeedback.textContent = fb.isRaw
        ? fb.keyOrText
        : t(fb.keyOrText, fb.vars);
    }
    if (state.removeErrorState && els.removeError) {
      els.removeError.textContent = t(
        state.removeErrorState.key,
        state.removeErrorState.vars
      );
    }
    if (state.hasHydrated) {
      render();
    } else {
      renderAggregate();
      renderGroupTabs();
      renderUpdateCenter();
    }
  }

  if (els.themeSwitch && i18n && typeof i18n.setThemePreference === "function") {
    els.themeSwitch.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-theme-pref]");
      if (!btn) return;
      const nextPref = btn.getAttribute("data-theme-pref");
      if (nextPref) {
        i18n.setThemePreference(nextPref, document);
      }
    });
  }

  if (els.langSelect && i18n && typeof i18n.setLocalePreference === "function") {
    els.langSelect.addEventListener("change", () => {
      i18n.setLocalePreference(els.langSelect.value);
      refreshLocalizedUi();
    });
  }

  if (
    typeof window.matchMedia === "function" &&
    i18n &&
    typeof i18n.applyTheme === "function"
  ) {
    const colorSchemeMq = window.matchMedia("(prefers-color-scheme: light)");
    const onSystemThemeChange = () => {
      if (i18n.getThemePreference() === "system") {
        i18n.applyTheme("system", document);
      }
    };
    if (typeof colorSchemeMq.addEventListener === "function") {
      colorSchemeMq.addEventListener("change", onSystemThemeChange);
    } else if (typeof colorSchemeMq.addListener === "function") {
      colorSchemeMq.addListener(onSystemThemeChange);
    }
  }

  window.addEventListener("languagechange", () => {
    refreshLocalizedUi();
  });

  window.addEventListener("storage", (e) => {
    if (!i18n) return;
    if (!e || e.key === null || e.key === i18n.THEME_STORAGE_KEY) {
      if (typeof i18n.syncThemeFromStorage === "function") {
        i18n.syncThemeFromStorage(document);
      } else {
        i18n.applyTheme(undefined, document);
      }
    }
    if (!e || e.key === null || e.key === i18n.LANG_STORAGE_KEY) {
      if (typeof i18n.syncLocaleFromStorage === "function") {
        i18n.syncLocaleFromStorage();
      }
      refreshLocalizedUi();
    }
  });

  window.addEventListener("online", () => {
    if (!state.ws && !state.needsAuth) {
      state.reconnectDelay = 1000;
      if (state.httpPollMode) {
        probeBackgroundWebSocket();
      } else {
        connectWebSocket();
      }
    }
  });

  // Keep relative offline timestamps & durations fresh every 2s
  setInterval(() => {
    if (state.nodes.size > 0) {
      render();
    }
  }, 2000);

  renderAggregate();
  renderGroupTabs();
  renderUpdateCenter();
  checkPanelSetupHealth();
  connectWebSocket();
})();
