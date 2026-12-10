(() => {
  "use strict";

  const APP_VERSION = "2.2.0";
  const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
  const RANGE_CACHE_TTL_MS = 30 * 1000;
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
    chartRange: "5m",
    rangeHistoryCache: new Map(),
    rangeInFlightKeys: new Set(),
    rangeSwapTimer: null,
    inspectorHistoryPushed: false,
    pendingHistoryBack: 0,
    inspectorAnimToken: 0,
    inspectorClosing: false,
    inspectorCleanup: null,
    inspectorSwapTimer: null,
    dragSnapTimer: null,
    pendingListCascade: false,
    localeFadeTimer: null,
    themeTransitionToken: 0,
    themeFallbackTimer: null,
    themeVtSafetyTimer: null,
    activeViewTransition: null,
    pendingThemeTarget: null,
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
    shell: document.querySelector(".shell"),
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
    chartRangeTabs: document.getElementById("chart-range-tabs"),
    chartsGrid: typeof document.querySelector === "function" ? document.querySelector(".charts-grid") : null,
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
      setCollapsibleOpen(els.reloadBanner, true);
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
    if (keyOrText && !prefersReducedMotion()) {
      void els.updateFeedback.offsetWidth;
      els.updateFeedback.classList.add("is-entering");
    }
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

  function prefersReducedMotion() {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function canAnimateLayout(el) {
    return (
      !prefersReducedMotion() &&
      Boolean(
        el &&
          el.style &&
          typeof window !== "undefined" &&
          typeof window.getComputedStyle === "function" &&
          typeof el.getBoundingClientRect === "function"
      )
    );
  }

  function isCollapsibleOpen(el) {
    return Boolean(el && !el.hidden && !el.classList.contains("is-closing"));
  }

  function clearCollapsibleInlineStyles(el) {
    if (!el || !el.style) return;
    el.style.height = "";
    el.style.marginTop = "";
    el.style.paddingTop = "";
    el.style.paddingBottom = "";
    el.style.borderTopWidth = "";
    el.style.borderBottomWidth = "";
    el.style.opacity = "";
    el.style.transform = "";
    el.style.transformOrigin = "";
    el.style.overflow = "";
    el.style.transition = "";
    el.style.pointerEvents = "";
  }

  function setCollapsibleOpen(el, show, opts = {}) {
    if (!el) return;
    const isClosing = el.classList.contains("is-closing");
    const isOpening = el.classList.contains("is-opening");
    if (show && !el.hidden && !isClosing && !isOpening) return;
    if (!show && el.hidden && !isClosing) return;

    if (typeof el._animCleanup === "function") {
      el._animCleanup();
      el._animCleanup = null;
    }
    const token = (el._animToken || 0) + 1;
    el._animToken = token;

    if (opts.immediate || !canAnimateLayout(el)) {
      clearCollapsibleInlineStyles(el);
      el.classList.remove("is-opening", "is-closing");
      el.hidden = !show;
      return;
    }

    if (show) {
      const wasVisible = !el.hidden;
      let startHeight = 0;
      let startMarginTop = "0px";
      let startPadTop = "0px";
      let startPadBottom = "0px";
      let startBorderTop = "0px";
      let startBorderBottom = "0px";
      let startOpacity = "0";
      let startTransform = "translateY(-8px) scale(0.992)";

      if (wasVisible) {
        const curCs = window.getComputedStyle(el);
        startHeight = el.getBoundingClientRect().height;
        startMarginTop = curCs.marginTop;
        startPadTop = curCs.paddingTop;
        startPadBottom = curCs.paddingBottom;
        startBorderTop = curCs.borderTopWidth;
        startBorderBottom = curCs.borderBottomWidth;
        startOpacity = curCs.opacity;
        startTransform =
          curCs.transform && curCs.transform !== "none"
            ? curCs.transform
            : "translateY(0) scale(1)";
      }

      el.classList.remove("is-closing");
      el.hidden = false;
      clearCollapsibleInlineStyles(el);
      el.style.transition = "none";

      const endCs = window.getComputedStyle(el);
      const endHeight = el.getBoundingClientRect().height;
      const endMarginTop = endCs.marginTop;
      const endPadTop = endCs.paddingTop;
      const endPadBottom = endCs.paddingBottom;
      const endBorderTop = endCs.borderTopWidth;
      const endBorderBottom = endCs.borderBottomWidth;

      if (endHeight <= 0) {
        clearCollapsibleInlineStyles(el);
        el.classList.remove("is-opening", "is-closing");
        return;
      }

      el.style.overflow = "hidden";
      el.style.transformOrigin = "top center";
      el.style.height = `${startHeight}px`;
      el.style.marginTop = startMarginTop;
      el.style.paddingTop = startPadTop;
      el.style.paddingBottom = startPadBottom;
      el.style.borderTopWidth = startBorderTop;
      el.style.borderBottomWidth = startBorderBottom;
      el.style.opacity = startOpacity;
      el.style.transform = startTransform;
      el.classList.add("is-opening");

      void el.offsetHeight;

      el.style.transition =
        "height 320ms var(--ease-spring), margin-top 320ms var(--ease-spring), padding-top 320ms var(--ease-spring), padding-bottom 320ms var(--ease-spring), border-top-width 320ms var(--ease-spring), border-bottom-width 320ms var(--ease-spring), opacity 240ms var(--ease-out), transform 320ms var(--ease-spring)";
      el.style.height = `${endHeight}px`;
      el.style.marginTop = endMarginTop;
      el.style.paddingTop = endPadTop;
      el.style.paddingBottom = endPadBottom;
      el.style.borderTopWidth = endBorderTop;
      el.style.borderBottomWidth = endBorderBottom;
      el.style.opacity = "1";
      el.style.transform = "translateY(0) scale(1)";

      let timer = null;
      const onEnd = (e) => {
        if (e.target !== el || e.propertyName !== "height") return;
        finish();
      };
      const cleanup = () => {
        el.removeEventListener("transitionend", onEnd);
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
      };
      const finish = () => {
        if (el._animToken !== token) return;
        cleanup();
        el._animCleanup = null;
        el.classList.remove("is-opening");
        clearCollapsibleInlineStyles(el);
      };
      el._animCleanup = cleanup;
      el.addEventListener("transitionend", onEnd);
      timer = setTimeout(finish, 380);
      return;
    }

    // Closing transition
    const cs = window.getComputedStyle(el);
    const startHeight = el.getBoundingClientRect().height;
    if (startHeight <= 0) {
      clearCollapsibleInlineStyles(el);
      el.classList.remove("is-opening", "is-closing");
      el.hidden = true;
      return;
    }

    el.style.transition = "none";
    el.style.overflow = "hidden";
    el.style.pointerEvents = "none";
    el.style.transformOrigin = "top center";
    el.style.height = `${startHeight}px`;
    el.style.marginTop = cs.marginTop;
    el.style.paddingTop = cs.paddingTop;
    el.style.paddingBottom = cs.paddingBottom;
    el.style.borderTopWidth = cs.borderTopWidth;
    el.style.borderBottomWidth = cs.borderBottomWidth;
    el.style.opacity = cs.opacity;
    el.style.transform =
      cs.transform && cs.transform !== "none" ? cs.transform : "translateY(0) scale(1)";
    el.classList.remove("is-opening");
    el.classList.add("is-closing");

    void el.offsetHeight;

    el.style.transition =
      "height 240ms var(--ease-spring), margin-top 240ms var(--ease-spring), padding-top 240ms var(--ease-spring), padding-bottom 240ms var(--ease-spring), border-top-width 240ms var(--ease-spring), border-bottom-width 240ms var(--ease-spring), opacity 180ms ease, transform 240ms var(--ease-spring)";
    el.style.height = "0px";
    el.style.marginTop = "0px";
    el.style.paddingTop = "0px";
    el.style.paddingBottom = "0px";
    el.style.borderTopWidth = "0px";
    el.style.borderBottomWidth = "0px";
    el.style.opacity = "0";
    el.style.transform = "translateY(-6px) scale(0.992)";

    let timer = null;
    const onEnd = (e) => {
      if (e.target !== el || e.propertyName !== "height") return;
      finish();
    };
    const cleanup = () => {
      el.removeEventListener("transitionend", onEnd);
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };
    const finish = () => {
      if (el._animToken !== token) return;
      cleanup();
      el._animCleanup = null;
      el.hidden = true;
      el.classList.remove("is-closing");
      clearCollapsibleInlineStyles(el);
    };
    el._animCleanup = cleanup;
    el.addEventListener("transitionend", onEnd);
    timer = setTimeout(finish, 300);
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
      els.mobileBackdrop.style.transition = "";
    }
  }

  function clearInspectorTransitionListeners() {
    if (typeof state.inspectorCleanup === "function") {
      state.inspectorCleanup();
      state.inspectorCleanup = null;
    }
  }

  function finishCloseInspectorNow() {
    clearInspectorTransitionListeners();
    state.inspectorClosing = false;
    resetInspectorDragStyle();
    if (els.inspector) {
      els.inspector.classList.remove("is-entering", "is-closing", "is-open", "is-swapping");
      els.inspector.hidden = true;
    }
    if (els.workspace) {
      els.workspace.classList.remove("has-inspector");
    }
    if (els.mobileBackdrop) {
      els.mobileBackdrop.classList.remove("is-open", "is-closing");
      els.mobileBackdrop.hidden = true;
    }
    if (els.chartsGrid && els.chartsGrid.classList) {
      els.chartsGrid.classList.remove("is-range-loading", "is-range-swapping");
    }
    if (typeof document !== "undefined" && document.body && document.body.classList) {
      document.body.classList.remove("has-mobile-sheet");
    }
  }

  function syncMobileSheetState() {
    if (state.inspectorClosing) {
      if (!isMobileViewport() && els.mobileBackdrop && !els.mobileBackdrop.hidden) {
        finishCloseInspectorNow();
      }
      return;
    }
    const sheetOpen = Boolean(
      state.selectedId && state.nodes.has(state.selectedId) && isMobileViewport()
    );
    if (els.mobileBackdrop) {
      if (sheetOpen) {
        const wasHidden = els.mobileBackdrop.hidden;
        els.mobileBackdrop.hidden = false;
        if (wasHidden && els.inspector && els.inspector.classList.contains("is-open")) {
          els.mobileBackdrop.classList.remove("is-closing");
          els.mobileBackdrop.classList.add("is-open");
        }
      } else {
        els.mobileBackdrop.hidden = true;
        els.mobileBackdrop.classList.remove("is-open", "is-closing");
      }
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
        panelEl.scrollIntoView({
          behavior: prefersReducedMotion() ? "auto" : "smooth",
          block: "nearest",
        });
      } catch {
        panelEl.scrollIntoView();
      }
    }
  }

  function toggleUpdatePanel(forceOpen) {
    if (!els.updatePanel) return;
    const nextOpen =
      typeof forceOpen === "boolean" ? forceOpen : !isCollapsibleOpen(els.updatePanel);
    if (nextOpen) {
      if (els.deployPanel && isCollapsibleOpen(els.deployPanel)) {
        setCollapsibleOpen(els.deployPanel, false);
      }
      ensureUpdatePollStarted();
      renderUpdateCenter();
      setCollapsibleOpen(els.updatePanel, true);
      scrollPanelIntoViewOnCompact(els.updatePanel);
    } else {
      setCollapsibleOpen(els.updatePanel, false);
    }
  }

  if (els.updateBtn && els.updatePanel) {
    els.updateBtn.addEventListener("click", () => toggleUpdatePanel());
  }

  if (els.updateCloseBtn && els.updatePanel) {
    els.updateCloseBtn.addEventListener("click", () => toggleUpdatePanel(false));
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
    if (btn._copyResetTimer) {
      clearTimeout(btn._copyResetTimer);
      btn._copyResetTimer = null;
    }
    btn.classList.remove("is-copy-ok", "is-copy-fail");
    let ok = false;
    try {
      await navigator.clipboard.writeText(text || "");
      ok = true;
    } catch {
      ok = false;
    }
    if (!prefersReducedMotion()) {
      void btn.offsetWidth;
    }
    btn.textContent = ok ? t("copied") : t("copyFailed");
    btn.classList.add(ok ? "is-copy-ok" : "is-copy-fail");
    btn._copyResetTimer = setTimeout(() => {
      btn._copyResetTimer = null;
      btn.classList.remove("is-copy-ok", "is-copy-fail");
      btn.textContent = t(idleLabelKey);
    }, 1500);
  }

  function toggleDeployPanel(forceOpen) {
    if (!els.deployPanel) return;
    const nextOpen =
      typeof forceOpen === "boolean" ? forceOpen : !isCollapsibleOpen(els.deployPanel);
    if (nextOpen) {
      if (els.updatePanel && isCollapsibleOpen(els.updatePanel)) {
        setCollapsibleOpen(els.updatePanel, false);
      }
      renderDeploySnippets();
      setCollapsibleOpen(els.deployPanel, true);
      scrollPanelIntoViewOnCompact(els.deployPanel);
    } else {
      setCollapsibleOpen(els.deployPanel, false);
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
      setCollapsibleOpen(els.deployPingCustomWrap, els.deployPingModeSelect.value === "custom");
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
  function syncDeployMirrorControls(immediate = false) {
    const useCn = Boolean(els.deployCnMirrorCheck?.checked);
    const opts = { immediate: immediate || !isCollapsibleOpen(els.deployPanel) };
    const isCustom = useCn && els.deployMirrorSelect?.value === "custom";
    const mirrorWasOpen = isCollapsibleOpen(els.deployMirrorWrap);
    if (useCn && !mirrorWasOpen) {
      if (els.deployMirrorCustomWrap) {
        setCollapsibleOpen(els.deployMirrorCustomWrap, isCustom, { immediate: true });
      }
      if (els.deployMirrorWrap) {
        setCollapsibleOpen(els.deployMirrorWrap, true, opts);
      }
      return;
    }
    if (els.deployMirrorWrap) {
      setCollapsibleOpen(els.deployMirrorWrap, useCn, opts);
    }
    if (els.deployMirrorCustomWrap) {
      setCollapsibleOpen(els.deployMirrorCustomWrap, isCustom, opts);
    }
  }
  if (els.deployCnMirrorCheck) {
    els.deployCnMirrorCheck.addEventListener("change", () => {
      syncDeployMirrorControls(false);
      renderDeploySnippets();
    });
  }
  if (els.deployMirrorSelect) {
    els.deployMirrorSelect.addEventListener("change", () => {
      syncDeployMirrorControls(false);
      renderDeploySnippets();
    });
  }
  syncDeployMirrorControls(true);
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
        setCollapsibleOpen(els.setupBanner, health.configured === false);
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
    setCollapsibleOpen(els.authBanner, show);
    els.tokenBtn.hidden = !show && !state.viewToken;
  }

  els.tokenBtn.addEventListener("click", () => {
    setCollapsibleOpen(els.authBanner, !isCollapsibleOpen(els.authBanner));
  });

  els.authForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const token = els.viewTokenInput.value.trim();
    if (!token) return;
    state.viewToken = token;
    localStorage.setItem("pulse_view_token", token);
    state.rangeHistoryCache.clear();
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
    const nextGroup = btn.getAttribute("data-group") || "all";
    if (nextGroup !== state.activeGroup) {
      state.activeGroup = nextGroup;
      state.pendingListCascade = true;
      render();
    }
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

  function setTextIfChanged(el, text) {
    if (el && el.textContent !== text) {
      el.textContent = text;
    }
  }

  function setBarFill(barEl, pct, defaultClass = "") {
    if (!barEl) return;
    const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
    const level = barLevelClass(clamped, defaultClass);
    const nextClass = level ? `bar-fill ${level}` : "bar-fill";
    if (barEl.className !== nextClass) {
      barEl.className = nextClass;
    }
    const ratio = Number((clamped / 100).toFixed(4));
    const nextTransform = `scaleX(${ratio})`;
    if (barEl.style.transform !== nextTransform) {
      barEl.style.transform = nextTransform;
    }
    const pctStr = clamped.toFixed(1);
    if (barEl.getAttribute("data-pct") !== pctStr) {
      barEl.setAttribute("data-pct", pctStr);
    }
  }

  function createNodeRow(id) {
    const tr = document.createElement("tr");
    tr.setAttribute("data-id", id);
    const tds = [];
    for (let i = 0; i < 7; i++) {
      const td = document.createElement("td");
      tr.appendChild(td);
      tds.push(td);
    }

    tds[0].innerHTML =
      '<div class="node-cell">' +
      '<span class="status-diamond"></span>' +
      '<div><div class="node-name-row"><span class="node-name"></span><span class="group-tag mono"></span></div>' +
      '<div class="node-meta mono"></div></div>' +
      '<span class="mobile-chevron" aria-hidden="true">›</span></div>';

    tds[1].innerHTML =
      '<div class="metric-stack">' +
      '<div class="cpu-row"><span class="metric-main mono"></span><span class="spark-host"></span></div>' +
      '<div class="bar-track"><div class="bar-fill is-cpu"></div></div></div>';

    tds[2].innerHTML =
      '<div class="metric-stack">' +
      '<span class="metric-main mono"></span>' +
      '<div class="bar-track"><div class="bar-fill"></div></div>' +
      '<span class="metric-sub mono"></span></div>';

    tds[3].innerHTML =
      '<div class="metric-stack">' +
      '<span class="metric-main mono"></span>' +
      '<div class="bar-track"><div class="bar-fill"></div></div>' +
      '<span class="metric-sub mono"></span></div>';

    tds[4].innerHTML =
      '<div class="metric-stack">' +
      '<span class="metric-main mono"></span>' +
      '<span class="metric-sub mono"></span></div>';

    tds[6].innerHTML =
      '<div class="metric-stack">' +
      '<span class="metric-main mono"></span>' +
      '<span class="metric-sub mono"></span></div>';

    tr._refs = {
      dot: tds[0].querySelector(".status-diamond"),
      name: tds[0].querySelector(".node-name"),
      group: tds[0].querySelector(".group-tag"),
      meta: tds[0].querySelector(".node-meta"),
      cpuPct: tds[1].querySelector(".metric-main"),
      sparkHost: tds[1].querySelector(".spark-host"),
      cpuBar: tds[1].querySelector(".bar-fill"),
      memPct: tds[2].querySelector(".metric-main"),
      memBar: tds[2].querySelector(".bar-fill"),
      memSub: tds[2].querySelector(".metric-sub"),
      diskPct: tds[3].querySelector(".metric-main"),
      diskBar: tds[3].querySelector(".bar-fill"),
      diskSub: tds[3].querySelector(".metric-sub"),
      netRate: tds[4].querySelector(".metric-main"),
      netTotal: tds[4].querySelector(".metric-sub"),
      pingCell: tds[5],
      loadMain: tds[6].querySelector(".metric-main"),
      uptimeSub: tds[6].querySelector(".metric-sub"),
    };
    tr._cache = {
      sparkHtml: "",
      pingHtml: "",
    };
    return tr;
  }

  function updateNodeRow(tr, node) {
    const refs = tr._refs;
    const online = isOnline(node);
    const memPct = node.mem.total > 0 ? (node.mem.used / node.mem.total) * 100 : 0;
    const diskPct = node.disk.total > 0 ? (node.disk.used / node.disk.total) * 100 : 0;
    const series = state.history.get(node.id) || [];
    const statusText = online
      ? `${node.os} · ${node.arch}${node.version ? ` · v${node.version}` : ""}`
      : t("nodeOfflineMeta", { ago: formatAgo(node.last_seen) });

    if (refs.dot) {
      refs.dot.classList.toggle("offline", !online);
    }
    setTextIfChanged(refs.name, node.name);
    setTextIfChanged(refs.group, node.group);
    setTextIfChanged(refs.meta, statusText);

    setTextIfChanged(refs.cpuPct, `${node.cpu.usage.toFixed(1)}%`);
    const sparkHtml = buildSparklineSvg(series);
    if (refs.sparkHost && tr._cache.sparkHtml !== sparkHtml) {
      refs.sparkHost.innerHTML = sparkHtml;
      tr._cache.sparkHtml = sparkHtml;
    }
    setBarFill(refs.cpuBar, node.cpu.usage, "is-cpu");

    setTextIfChanged(refs.memPct, `${memPct.toFixed(1)}%`);
    setBarFill(refs.memBar, memPct);
    setTextIfChanged(
      refs.memSub,
      `${formatBytes(node.mem.used)} / ${formatBytes(node.mem.total)}`
    );

    setTextIfChanged(refs.diskPct, `${diskPct.toFixed(1)}%`);
    setBarFill(refs.diskBar, diskPct);
    setTextIfChanged(
      refs.diskSub,
      `${formatBytes(node.disk.used)} / ${formatBytes(node.disk.total)}`
    );

    setTextIfChanged(
      refs.netRate,
      `↓ ${formatRate(node.net.rx_rate)} · ↑ ${formatRate(node.net.tx_rate)}`
    );
    setTextIfChanged(
      refs.netTotal,
      t("nodeTrafficTotal", {
        rx: formatBytes(node.net.rx_total),
        tx: formatBytes(node.net.tx_total),
      })
    );

    const pingHtml = buildPingCellHtml(node.pings);
    if (refs.pingCell && tr._cache.pingHtml !== pingHtml) {
      refs.pingCell.innerHTML = pingHtml;
      tr._cache.pingHtml = pingHtml;
    }

    setTextIfChanged(
      refs.loadMain,
      node.cpu.load.map((v) => v.toFixed(2)).join(" ")
    );
    setTextIfChanged(
      refs.uptimeSub,
      t("nodeUptimeShort", { duration: formatDuration(node.uptime) })
    );
  }

  function triggerRowEnter(tr, idx, restart) {
    if (!tr || prefersReducedMotion()) return;
    if (typeof tr._enterCleanup === "function") {
      tr._enterCleanup();
      tr._enterCleanup = null;
    }
    const token = (tr._enterToken || 0) + 1;
    tr._enterToken = token;
    const delayMs = Math.min(idx, 8) * 32;
    if (tr.style && typeof tr.style.setProperty === "function") {
      tr.style.setProperty("--row-enter-delay", `${delayMs}ms`);
    }
    if (restart) {
      tr.classList.remove("is-row-entering");
      void tr.offsetWidth;
    }
    tr.classList.add("is-row-entering");

    let timer = null;
    const onEnd = (e) => {
      if (e.target !== tr) return;
      finish();
    };
    const cleanup = () => {
      if (typeof tr.removeEventListener === "function") {
        tr.removeEventListener("animationend", onEnd);
      }
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };
    const finish = () => {
      if (tr._enterToken !== token) return;
      cleanup();
      tr._enterCleanup = null;
      tr.classList.remove("is-row-entering");
      if (tr.style && typeof tr.style.removeProperty === "function") {
        tr.style.removeProperty("--row-enter-delay");
      }
    };
    tr._enterCleanup = cleanup;
    if (typeof tr.addEventListener === "function") {
      tr.addEventListener("animationend", onEnd);
    }
    timer = setTimeout(finish, delayMs + 360);
  }

  function renderTable() {
    const shouldCascadeAll = state.pendingListCascade;
    state.pendingListCascade = false;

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
      for (const tr of state.rowMap.values()) {
        if (typeof tr._enterCleanup === "function") {
          tr._enterCleanup();
          tr._enterCleanup = null;
        }
      }
      state.rowMap.clear();
      const noMatchText = t("tableNoMatch");
      const existingPlaceholder =
        els.fleetTbody.children.length === 1 &&
        !els.fleetTbody.children[0].hasAttribute("data-id")
          ? els.fleetTbody.children[0]
          : null;
      if (existingPlaceholder) {
        const cell = existingPlaceholder.firstElementChild;
        if (cell && cell.textContent !== noMatchText) {
          cell.textContent = noMatchText;
        }
      } else {
        els.fleetTbody.innerHTML = `<tr class="is-row-entering"><td colspan="7" class="metric-sub">${escapeHtml(
          noMatchText
        )}</td></tr>`;
      }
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
        if (typeof tr._enterCleanup === "function") {
          tr._enterCleanup();
          tr._enterCleanup = null;
        }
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
      const isNewRow = !tr;
      if (isNewRow) {
        tr = createNodeRow(node.id);
        state.rowMap.set(node.id, tr);
      }

      const online = isOnline(node);
      tr.classList.toggle("is-offline", !online);

      const selected = state.selectedId === node.id ? "true" : "false";
      if (tr.getAttribute("aria-selected") !== selected) {
        tr.setAttribute("aria-selected", selected);
      }

      const cells = tr.children;
      for (let i = 1; i < 7; i++) {
        if (cardLabels[i] && cells[i].getAttribute("data-label") !== cardLabels[i]) {
          cells[i].setAttribute("data-label", cardLabels[i]);
        }
      }

      updateNodeRow(tr, node);

      const currentAtIdx = els.fleetTbody.children[idx];
      if (currentAtIdx !== tr) {
        els.fleetTbody.insertBefore(tr, currentAtIdx || null);
      }

      if (shouldCascadeAll || isNewRow) {
        triggerRowEnter(tr, idx, shouldCascadeAll && !isNewRow);
      }
    });
  }

  function triggerSweepScan() {
    if (!els.inspScan || prefersReducedMotion()) return;
    els.inspScan.classList.remove("is-scanning");
    void els.inspScan.offsetWidth;
    els.inspScan.classList.add("is-scanning");
  }

  function triggerInspectorContentSwap() {
    if (!els.inspector || prefersReducedMotion()) return;
    if (state.inspectorSwapTimer) {
      clearTimeout(state.inspectorSwapTimer);
      state.inspectorSwapTimer = null;
    }
    els.inspector.classList.remove("is-swapping");
    void els.inspector.offsetWidth;
    els.inspector.classList.add("is-swapping");
    state.inspectorSwapTimer = setTimeout(() => {
      state.inspectorSwapTimer = null;
      els.inspector.classList.remove("is-swapping");
    }, 260);
  }

  function openInspector(id) {
    if (!id || !state.nodes.has(id)) return;
    const wasLogicallyOpen = Boolean(state.selectedId);
    const wasClosing = state.inspectorClosing;
    const changed = state.selectedId !== id;

    clearInspectorTransitionListeners();
    state.inspectorAnimToken++;
    state.inspectorClosing = false;
    state.selectedId = id;
    setCollapsibleOpen(els.removeForm, false, { immediate: true });
    if (state.dragSnapTimer) {
      clearTimeout(state.dragSnapTimer);
      state.dragSnapTimer = null;
    }
    resetInspectorDragStyle();

    if (
      !wasLogicallyOpen &&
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

    const shouldAnimateEnter = !wasLogicallyOpen;
    if (shouldAnimateEnter && els.inspector && !prefersReducedMotion()) {
      if (!wasClosing) {
        els.inspector.classList.remove("is-open", "is-closing");
        els.inspector.classList.add("is-entering");
        if (els.mobileBackdrop) {
          els.mobileBackdrop.classList.remove("is-open", "is-closing");
        }
      } else {
        els.inspector.classList.remove("is-closing");
        if (els.mobileBackdrop) {
          els.mobileBackdrop.classList.remove("is-closing");
        }
      }
    }

    render();

    if (shouldAnimateEnter && els.inspector) {
      if (prefersReducedMotion()) {
        els.inspector.classList.remove("is-entering", "is-closing");
        els.inspector.classList.add("is-open");
        if (els.mobileBackdrop && !els.mobileBackdrop.hidden) {
          els.mobileBackdrop.classList.remove("is-closing");
          els.mobileBackdrop.classList.add("is-open");
        }
      } else {
        void els.inspector.offsetHeight;
        els.inspector.classList.remove("is-entering", "is-closing");
        els.inspector.classList.add("is-open");
        if (els.mobileBackdrop && !els.mobileBackdrop.hidden) {
          els.mobileBackdrop.classList.remove("is-closing");
          els.mobileBackdrop.classList.add("is-open");
        }
      }
    }

    if (isMobileViewport()) {
      if (els.inspector && (changed || !wasLogicallyOpen)) {
        els.inspector.scrollTop = 0;
      }
    } else if (isTabletStackedViewport()) {
      scrollPanelIntoViewOnCompact(els.inspector);
    }

    if (changed) {
      triggerSweepScan();
      if (wasLogicallyOpen && !wasClosing) {
        triggerInspectorContentSwap();
      }
    }
    if (state.chartRange !== "5m") {
      fetchNodeRangeHistory(id, state.chartRange);
    }
  }

  function closeInspector(opts = {}) {
    if (!state.selectedId && !opts.force) return;
    state.selectedId = null;
    setCollapsibleOpen(els.removeForm, false, { immediate: true });
    if (els.ingestTokenInput) {
      els.ingestTokenInput.value = "";
    }
    if (state.dragSnapTimer) {
      clearTimeout(state.dragSnapTimer);
      state.dragSnapTimer = null;
    }

    const shouldPopHistory = !opts.fromPopstate && state.inspectorHistoryPushed;
    state.inspectorHistoryPushed = false;

    const canAnimateExit =
      !opts.immediate &&
      !prefersReducedMotion() &&
      Boolean(
        els.inspector &&
          !els.inspector.hidden &&
          typeof els.inspector.addEventListener === "function"
      );

    if (!canAnimateExit) {
      finishCloseInspectorNow();
      render();
    } else {
      clearInspectorTransitionListeners();
      const token = ++state.inspectorAnimToken;
      state.inspectorClosing = true;

      renderAggregate();
      renderGroupTabs();
      renderTable();
      renderUpdateCenter();

      els.inspector.classList.remove("is-dragging", "is-entering", "is-swapping");
      if (opts.fromDrag) {
        if (els.inspector.style) {
          els.inspector.style.transition = "none";
        }
        if (els.mobileBackdrop && els.mobileBackdrop.style) {
          els.mobileBackdrop.style.transition = "none";
        }
        void els.inspector.offsetHeight;
        if (els.inspector.style) {
          els.inspector.style.transition = "";
          els.inspector.style.transform = "";
        }
        if (els.mobileBackdrop && els.mobileBackdrop.style) {
          els.mobileBackdrop.style.transition = "";
          els.mobileBackdrop.style.opacity = "";
        }
      } else {
        resetInspectorDragStyle();
      }

      els.inspector.classList.remove("is-open");
      els.inspector.classList.add("is-closing");
      if (els.mobileBackdrop && !els.mobileBackdrop.hidden) {
        els.mobileBackdrop.classList.remove("is-open");
        els.mobileBackdrop.classList.add("is-closing");
      }

      let timer = null;
      const onEnd = (e) => {
        if (
          e.target !== els.inspector ||
          (e.propertyName !== "transform" && e.propertyName !== "opacity")
        ) {
          return;
        }
        finish();
      };
      const cleanup = () => {
        els.inspector.removeEventListener("transitionend", onEnd);
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
      };
      const finish = () => {
        if (state.inspectorAnimToken !== token) return;
        finishCloseInspectorNow();
      };
      state.inspectorCleanup = cleanup;
      els.inspector.addEventListener("transitionend", onEnd);
      timer = setTimeout(finish, isMobileViewport() ? 310 : 280);
    }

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

    svg += `<text x="8" y="12" fill="var(--ink-35)" font-size="9.5" font-family="var(--font-mono)">${escapeHtml(
      formatLabel(maxVal)
    )}</text>`;

    if (Array.isArray(options.peakSpans) && options.peakSpans.length > 0) {
      const spansHtml = options.peakSpans
        .map(
          (sp) =>
            `<tspan fill="${escapeHtml(sp.color || "var(--ink-60)")}">${escapeHtml(
              sp.text
            )}</tspan>`
        )
        .join("");
      svg += `<text x="${w - 8}" y="12" text-anchor="end" font-size="9.5" font-family="var(--font-mono)">${spansHtml}</text>`;
    }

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

  function computeLocalPeaks(series) {
    let cpu = 0;
    let memPct = 0;
    let rxRate = 0;
    let txRate = 0;
    let bestPing = null;

    for (const pt of series || []) {
      if (!pt || typeof pt !== "object") continue;
      const c = Number(pt.cpu_max ?? pt.cpu);
      const m = Number(pt.mem_max ?? pt.mem_pct);
      const r = Number(pt.rx_max ?? pt.rx_rate);
      const tx = Number(pt.tx_max ?? pt.tx_rate);
      if (Number.isFinite(c) && c > cpu) cpu = c;
      if (Number.isFinite(m) && m > memPct) memPct = m;
      if (Number.isFinite(r) && r > rxRate) rxRate = r;
      if (Number.isFinite(tx) && tx > txRate) txRate = tx;

      const pMap = pt.pings_max || pt.pings;
      if (pMap && typeof pMap === "object") {
        for (const [name, raw] of Object.entries(pMap)) {
          if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw <= 30000) {
            if (!bestPing || raw > bestPing.rtt_ms) {
              bestPing = { name, rtt_ms: raw };
            }
          }
        }
      }
    }

    return { cpu, mem_pct: memPct, rx_rate: rxRate, tx_rate: txRate, ping: bestPing };
  }

  function clearNodeRangeCache(nodeId) {
    if (!nodeId) return;
    const prefix = `${nodeId}:`;
    for (const key of Array.from(state.rangeHistoryCache.keys())) {
      if (key.startsWith(prefix)) {
        state.rangeHistoryCache.delete(key);
      }
    }
  }

  function syncChartRangeButtons() {
    if (!els.chartRangeTabs) return;
    const btns =
      typeof els.chartRangeTabs.querySelectorAll === "function"
        ? els.chartRangeTabs.querySelectorAll("[data-range]")
        : els.chartRangeTabs.children || [];
    for (const btn of btns) {
      const val = btn.getAttribute("data-range");
      btn.setAttribute("aria-pressed", val === state.chartRange ? "true" : "false");
    }
  }

  function triggerChartsRangeSwap() {
    if (!els.chartsGrid || !els.chartsGrid.classList || prefersReducedMotion()) return;
    if (state.rangeSwapTimer) {
      clearTimeout(state.rangeSwapTimer);
      state.rangeSwapTimer = null;
    }
    els.chartsGrid.classList.remove("is-range-swapping");
    void els.chartsGrid.offsetWidth;
    els.chartsGrid.classList.add("is-range-swapping");
    state.rangeSwapTimer = setTimeout(() => {
      state.rangeSwapTimer = null;
      if (els.chartsGrid && els.chartsGrid.classList) {
        els.chartsGrid.classList.remove("is-range-swapping");
      }
    }, 220);
  }

  async function fetchNodeRangeHistory(nodeId, range, opts = {}) {
    if (!nodeId || !range || range === "5m" || typeof fetch !== "function") return;
    const cacheKey = `${nodeId}:${range}`;
    const existing = state.rangeHistoryCache.get(cacheKey);
    const now = Date.now();
    if (
      !opts.force &&
      existing &&
      !existing.error &&
      now - existing.fetchedAt < RANGE_CACHE_TTL_MS
    ) {
      return;
    }
    if (state.rangeInFlightKeys.has(cacheKey)) return;

    state.rangeInFlightKeys.add(cacheKey);
    if ((!existing || existing.error) && els.chartsGrid && els.chartsGrid.classList) {
      els.chartsGrid.classList.add("is-range-loading");
    }

    let skipRerender = false;
    try {
      const headers = {};
      if (state.viewToken) {
        headers.Authorization = `Bearer ${state.viewToken}`;
      }
      const res = await fetch(
        `/api/nodes/${encodeURIComponent(nodeId)}/history?range=${encodeURIComponent(range)}`,
        { headers }
      );
      if (res.status === 401) {
        state.rangeHistoryCache.set(cacheKey, {
          points: null,
          peaks: null,
          fetchedAt: Date.now(),
          error: true,
          authError: true,
        });
        skipRerender = true;
        showAuthPrompt(true);
        return;
      }
      if (!res.ok) {
        const retryWait = Date.now() - RANGE_CACHE_TTL_MS + 10000;
        if (existing && !existing.error) {
          existing.fetchedAt = retryWait;
        } else {
          state.rangeHistoryCache.set(cacheKey, {
            points: null,
            peaks: null,
            fetchedAt: retryWait,
            error: true,
          });
        }
        return;
      }
      const data = await res.json();
      const points = Array.isArray(data.points) ? data.points : [];
      const peaks = data.peaks || computeLocalPeaks(points);
      state.rangeHistoryCache.set(cacheKey, {
        points,
        peaks,
        fetchedAt: Date.now(),
        error: false,
      });
    } catch {
      const retryWait = Date.now() - RANGE_CACHE_TTL_MS + 10000;
      if (existing && !existing.error) {
        existing.fetchedAt = retryWait;
      } else {
        state.rangeHistoryCache.set(cacheKey, {
          points: null,
          peaks: null,
          fetchedAt: retryWait,
          error: true,
        });
      }
    } finally {
      state.rangeInFlightKeys.delete(cacheKey);
      if (els.chartsGrid && els.chartsGrid.classList) {
        const stillLoadingSelected =
          state.chartRange !== "5m" &&
          state.selectedId &&
          state.rangeInFlightKeys.has(`${state.selectedId}:${state.chartRange}`);
        if (!stillLoadingSelected) {
          els.chartsGrid.classList.remove("is-range-loading");
        }
      }
      if (!skipRerender && state.selectedId === nodeId && state.chartRange === range) {
        renderInspector();
      }
    }
  }

  function renderInspector() {
    const node = state.selectedId ? state.nodes.get(state.selectedId) : null;
    if (!node) {
      if (state.inspectorClosing) return;
      finishCloseInspectorNow();
      return;
    }

    els.inspector.hidden = false;
    els.workspace.classList.add("has-inspector");
    syncMobileSheetState();
    syncChartRangeButtons();

    const online = isOnline(node);
    els.inspDot.className = `status-diamond ${online ? "" : "offline"}`;
    els.inspName.textContent = node.name;
    els.inspGroup.textContent = node.group;
    els.inspSub.textContent = `${node.id} · ${node.os} (${node.arch}) · ${
      online
        ? t("inspectorOnline")
        : t("nodeOfflineMeta", { ago: formatAgo(node.last_seen) })
    }`;

    const liveSeries = state.history.get(node.id) || [];
    let series = liveSeries;
    let peaks = null;
    let rangeEmptyText = "";

    if (state.chartRange !== "5m") {
      const cacheKey = `${node.id}:${state.chartRange}`;
      const cached = state.rangeHistoryCache.get(cacheKey);
      if (cached && !cached.error && Array.isArray(cached.points)) {
        series = cached.points;
        peaks = cached.peaks || computeLocalPeaks(series);
        if (series.length === 0) {
          rangeEmptyText = t("chartRangeEmpty");
        }
        if (Date.now() - cached.fetchedAt >= RANGE_CACHE_TTL_MS) {
          fetchNodeRangeHistory(node.id, state.chartRange);
        }
      } else if (cached && cached.error) {
        series = liveSeries;
        peaks = computeLocalPeaks(liveSeries);
        if (!cached.authError && Date.now() - cached.fetchedAt >= RANGE_CACHE_TTL_MS) {
          fetchNodeRangeHistory(node.id, state.chartRange);
        }
      } else {
        series = [];
        peaks = { cpu: 0, mem_pct: 0, rx_rate: 0, tx_rate: 0, ping: null };
        rangeEmptyText = t("chartLoading");
        fetchNodeRangeHistory(node.id, state.chartRange);
      }
    } else {
      peaks = computeLocalPeaks(liveSeries);
    }

    const peakLabel = t("chartPeakLabel");
    renderMultiLineChart(
      els.chartCompute,
      series,
      [
        { color: "var(--cyan)", get: (p) => p.cpu },
        { color: "var(--orange)", get: (p) => p.mem_pct },
      ],
      100,
      (v) => `${v}%`,
      {
        ...(rangeEmptyText ? { emptyText: rangeEmptyText } : {}),
        peakSpans: [
          { text: `${peakLabel} `, color: "var(--ink-60)" },
          { text: `CPU ${peaks.cpu.toFixed(1)}%`, color: "var(--cyan)" },
          { text: " · ", color: "var(--ink-35)" },
          { text: `MEM ${peaks.mem_pct.toFixed(1)}%`, color: "var(--orange)" },
        ],
      }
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
      (v) => formatRate(v),
      {
        ...(rangeEmptyText ? { emptyText: rangeEmptyText } : {}),
        peakSpans: [
          { text: `${peakLabel} `, color: "var(--ink-60)" },
          { text: `↓ ${formatRate(peaks.rx_rate)}`, color: "var(--cyan)" },
          { text: " · ", color: "var(--ink-35)" },
          { text: `↑ ${formatRate(peaks.tx_rate)}`, color: "var(--rhodes-blue)" },
        ],
      }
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

    const pingPeakIdx = peaks.ping ? pingTargets.indexOf(peaks.ping.name) : -1;
    const pingPeakColor =
      pingPeakIdx >= 0 ? PING_COLORS[pingPeakIdx % PING_COLORS.length] : "var(--ink-100)";
    const pingPeakSpans = [
      { text: `${peakLabel} `, color: "var(--ink-60)" },
      peaks.ping
        ? {
            text: `${localizePingName(peaks.ping.name)} ${formatPingMs(peaks.ping.rtt_ms)}`,
            color: pingPeakColor,
          }
        : { text: "--", color: "var(--ink-35)" },
    ];

    renderMultiLineChart(
      els.chartPing,
      series,
      pingLines,
      maxRtt,
      (v) => `${Math.round(v)} ms`,
      {
        area: false,
        emptyText: rangeEmptyText || t("pingEmptyChart"),
        peakSpans: pingPeakSpans,
      }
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

  if (els.chartRangeTabs) {
    els.chartRangeTabs.addEventListener("click", (e) => {
      const btn =
        e.target && typeof e.target.closest === "function"
          ? e.target.closest("[data-range]")
          : null;
      if (!btn) return;
      const nextRange = btn.getAttribute("data-range");
      if (!nextRange || nextRange === state.chartRange) return;
      state.chartRange = nextRange;
      syncChartRangeButtons();
      if (nextRange === "5m" && els.chartsGrid && els.chartsGrid.classList) {
        els.chartsGrid.classList.remove("is-range-loading");
      }
      triggerChartsRangeSwap();
      if (state.selectedId) {
        renderInspector();
      }
    });
  }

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
          els.mobileBackdrop.style.transition = "none";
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
        closeInspector({ fromDrag: true });
      } else {
        if (state.dragSnapTimer) {
          clearTimeout(state.dragSnapTimer);
          state.dragSnapTimer = null;
        }
        if (els.inspector.style) {
          els.inspector.style.transition = "transform 320ms var(--ease-spring-overshoot)";
          els.inspector.style.transform = "translateY(0)";
        }
        if (els.mobileBackdrop && els.mobileBackdrop.style) {
          els.mobileBackdrop.style.transition = "opacity 280ms var(--ease-out)";
          els.mobileBackdrop.style.opacity = "1";
        }
        state.dragSnapTimer = setTimeout(() => {
          state.dragSnapTimer = null;
          if (!dragLocked && !state.inspectorClosing) {
            resetInspectorDragStyle();
          }
        }, 340);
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
      if (isCollapsibleOpen(els.removeForm)) {
        setCollapsibleOpen(els.removeForm, false);
        if (els.ingestTokenInput) els.ingestTokenInput.value = "";
      } else if (state.selectedId) {
        closeInspector();
      } else if (isCollapsibleOpen(els.deployPanel)) {
        toggleDeployPanel(false);
      } else if (isCollapsibleOpen(els.updatePanel)) {
        toggleUpdatePanel(false);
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
      els.removeError.classList.remove("is-shaking");
      if (key !== "removePrompt" && !prefersReducedMotion()) {
        void els.removeError.offsetWidth;
        els.removeError.classList.add("is-shaking");
      }
    }
  }

  els.inspRemoveToggle.addEventListener("click", () => {
    setRemoveError("removePrompt");
    setCollapsibleOpen(els.removeForm, !isCollapsibleOpen(els.removeForm));
  });

  els.removeCancel.addEventListener("click", () => {
    setCollapsibleOpen(els.removeForm, false);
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
      clearNodeRangeCache(state.selectedId);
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
    const wasHydrated = state.hasHydrated;
    state.hasHydrated = true;
    state.nodes.clear();
    state.history.clear();
    for (const node of nodes || []) {
      state.nodes.set(node.id, node);
    }
    for (const [id, points] of Object.entries(historyObj || {})) {
      state.history.set(id, points.slice(-MAX_HISTORY));
    }
    if (!wasHydrated && state.nodes.size > 0) {
      state.pendingListCascade = true;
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
    const wasHydrated = state.hasHydrated;
    state.hasHydrated = true;
    state.nodes.set(node.id, node);
    if (!wasHydrated) {
      state.pendingListCascade = true;
    }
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
          clearNodeRangeCache(msg.id);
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

  function triggerLocaleFade() {
    if (!els.shell || prefersReducedMotion()) return;
    if (state.localeFadeTimer) {
      clearTimeout(state.localeFadeTimer);
      state.localeFadeTimer = null;
    }
    els.shell.classList.remove("is-locale-switching");
    void els.shell.offsetWidth;
    els.shell.classList.add("is-locale-switching");
    state.localeFadeTimer = setTimeout(() => {
      state.localeFadeTimer = null;
      els.shell.classList.remove("is-locale-switching");
    }, 260);
  }

  function getThemeOriginPoint(triggerEl, event) {
    if (
      event &&
      typeof event.clientX === "number" &&
      typeof event.clientY === "number" &&
      (event.clientX !== 0 || event.clientY !== 0)
    ) {
      return { x: event.clientX, y: event.clientY };
    }
    const anchor = triggerEl || els.themeSwitch;
    if (anchor && typeof anchor.getBoundingClientRect === "function") {
      const rect = anchor.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        return {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        };
      }
    }
    return {
      x: typeof window !== "undefined" ? window.innerWidth / 2 : 0,
      y: 24,
    };
  }

  function applyThemeFallbackTransition(applyFn) {
    const root = document.documentElement;
    if (!root || !root.classList || prefersReducedMotion()) {
      applyFn();
      return;
    }
    if (state.themeFallbackTimer) {
      clearTimeout(state.themeFallbackTimer);
      state.themeFallbackTimer = null;
    }
    root.classList.add("is-theme-transitioning");
    void root.offsetHeight;
    applyFn();
    state.themeFallbackTimer = setTimeout(() => {
      state.themeFallbackTimer = null;
      root.classList.remove("is-theme-transitioning");
    }, 300);
  }

  function transitionTheme(nextTargetTheme, applyFn, triggerEl, event) {
    const prevTheme =
      state.pendingThemeTarget ||
      (i18n && typeof i18n.getResolvedTheme === "function"
        ? i18n.getResolvedTheme()
        : null);
    if (!nextTargetTheme || prevTheme === nextTargetTheme || prefersReducedMotion()) {
      if (prefersReducedMotion()) {
        state.themeTransitionToken++;
        state.pendingThemeTarget = null;
        if (state.themeVtSafetyTimer) {
          clearTimeout(state.themeVtSafetyTimer);
          state.themeVtSafetyTimer = null;
        }
        if (
          state.activeViewTransition &&
          typeof state.activeViewTransition.skipTransition === "function"
        ) {
          try {
            state.activeViewTransition.skipTransition();
          } catch {
            // Ignore already-finished transitions
          }
          state.activeViewTransition = null;
        }
        if (document.documentElement && document.documentElement.classList) {
          document.documentElement.classList.remove("is-theme-vt", "is-theme-transitioning");
        }
      }
      applyFn();
      return;
    }

    const root = document.documentElement;
    const canViewTransition =
      typeof document.startViewTransition === "function" &&
      root &&
      typeof root.animate === "function" &&
      document.visibilityState !== "hidden";

    if (!canViewTransition) {
      applyThemeFallbackTransition(applyFn);
      return;
    }

    const { x, y } = getThemeOriginPoint(triggerEl, event);
    const vw = typeof window !== "undefined" ? window.innerWidth : 0;
    const vh = typeof window !== "undefined" ? window.innerHeight : 0;
    const maxRadius = Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y));
    const token = ++state.themeTransitionToken;
    state.pendingThemeTarget = nextTargetTheme;

    if (state.themeFallbackTimer) {
      clearTimeout(state.themeFallbackTimer);
      state.themeFallbackTimer = null;
      root.classList.remove("is-theme-transitioning");
    }
    if (state.themeVtSafetyTimer) {
      clearTimeout(state.themeVtSafetyTimer);
      state.themeVtSafetyTimer = null;
    }
    if (
      state.activeViewTransition &&
      typeof state.activeViewTransition.skipTransition === "function"
    ) {
      try {
        state.activeViewTransition.skipTransition();
      } catch {
        // Ignore already-finished transitions
      }
      state.activeViewTransition = null;
    }

    const clearVtState = () => {
      if (state.themeTransitionToken !== token) return;
      if (state.themeVtSafetyTimer) {
        clearTimeout(state.themeVtSafetyTimer);
        state.themeVtSafetyTimer = null;
      }
      state.activeViewTransition = null;
      state.pendingThemeTarget = null;
      root.classList.remove("is-theme-vt");
    };

    root.classList.add("is-theme-vt");
    let vt;
    try {
      vt = document.startViewTransition(() => {
        if (state.themeTransitionToken !== token) return;
        applyFn();
      });
    } catch {
      clearVtState();
      applyThemeFallbackTransition(applyFn);
      return;
    }

    state.activeViewTransition = vt;
    state.themeVtSafetyTimer = setTimeout(clearVtState, 700);

    if (vt && vt.ready && typeof vt.ready.then === "function") {
      vt.ready
        .then(() => {
          if (state.themeTransitionToken !== token) return;
          try {
            root.animate(
              {
                clipPath: [
                  `circle(0px at ${x}px ${y}px)`,
                  `circle(${maxRadius}px at ${x}px ${y}px)`,
                ],
              },
              {
                duration: 380,
                easing: "cubic-bezier(0.22, 1, 0.36, 1)",
                pseudoElement: "::view-transition-new(root)",
              }
            );
          } catch {
            // Ignore animation errors on partial View Transition implementations
          }
        })
        .catch(() => {
          // Ignore AbortError when rapid toggles supersede an active transition
        });
    }

    if (vt && vt.finished && typeof vt.finished.finally === "function") {
      vt.finished
        .catch(() => {})
        .finally(clearVtState);
    } else {
      clearVtState();
    }
  }

  function refreshLocalizedUi(animate = false) {
    const prevLocale = i18n && typeof i18n.getLocale === "function" ? i18n.getLocale() : null;
    if (i18n && typeof i18n.refreshLocale === "function") {
      i18n.refreshLocale();
      i18n.applyDocumentI18n(document);
      if (els.langSelect && typeof i18n.getLocalePreference === "function") {
        els.langSelect.value = i18n.getLocalePreference();
      }
    }
    const nextLocale = i18n && typeof i18n.getLocale === "function" ? i18n.getLocale() : null;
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
    if (animate && prevLocale !== nextLocale) {
      triggerLocaleFade();
    }
  }

  if (els.themeSwitch && i18n && typeof i18n.setThemePreference === "function") {
    els.themeSwitch.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-theme-pref]");
      if (!btn) return;
      const nextPref = btn.getAttribute("data-theme-pref");
      if (!nextPref) return;
      const targetTheme =
        typeof i18n.resolveTheme === "function" ? i18n.resolveTheme(nextPref) : null;
      transitionTheme(
        targetTheme,
        () => {
          i18n.setThemePreference(nextPref, document);
        },
        btn,
        e
      );
    });
  }

  if (els.langSelect && i18n && typeof i18n.setLocalePreference === "function") {
    els.langSelect.addEventListener("change", () => {
      const prevLocale = typeof i18n.getLocale === "function" ? i18n.getLocale() : null;
      i18n.setLocalePreference(els.langSelect.value);
      const nextLocale = typeof i18n.getLocale === "function" ? i18n.getLocale() : null;
      refreshLocalizedUi(false);
      if (prevLocale !== nextLocale) {
        triggerLocaleFade();
      }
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
        const targetTheme =
          typeof i18n.resolveTheme === "function" ? i18n.resolveTheme("system") : null;
        transitionTheme(targetTheme, () => {
          i18n.applyTheme("system", document);
        });
      }
    };
    if (typeof colorSchemeMq.addEventListener === "function") {
      colorSchemeMq.addEventListener("change", onSystemThemeChange);
    } else if (typeof colorSchemeMq.addListener === "function") {
      colorSchemeMq.addListener(onSystemThemeChange);
    }
  }

  window.addEventListener("languagechange", () => {
    refreshLocalizedUi(true);
  });

  window.addEventListener("storage", (e) => {
    if (!i18n) return;
    if (!e || e.key === null || e.key === i18n.THEME_STORAGE_KEY) {
      let nextPref = "system";
      try {
        nextPref = localStorage.getItem(i18n.THEME_STORAGE_KEY) || "system";
      } catch {
        nextPref = "system";
      }
      const targetTheme =
        typeof i18n.resolveTheme === "function" ? i18n.resolveTheme(nextPref) : null;
      transitionTheme(targetTheme, () => {
        if (typeof i18n.syncThemeFromStorage === "function") {
          i18n.syncThemeFromStorage(document);
        } else {
          i18n.applyTheme(undefined, document);
        }
      });
    }
    if (!e || e.key === null || e.key === i18n.LANG_STORAGE_KEY) {
      const prevLocale = typeof i18n.getLocale === "function" ? i18n.getLocale() : null;
      if (typeof i18n.syncLocaleFromStorage === "function") {
        i18n.syncLocaleFromStorage();
      }
      const nextLocale = typeof i18n.getLocale === "function" ? i18n.getLocale() : null;
      refreshLocalizedUi(false);
      if (prevLocale !== nextLocale) {
        triggerLocaleFade();
      }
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
