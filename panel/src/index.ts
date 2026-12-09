import { MonitorHub } from "./hub";
import {
  isCronAutoUpdateEnabled,
  isSelfUpdateConfigured,
  performWorkerSelfUpdate,
} from "./self-update";
import {
  DEFAULT_THEME,
  THEME_META_COLORS,
  type Env,
  type PanelUpdateRecord,
  type UiTheme,
  isValidNodeId,
  normalizeTheme,
  timingSafeEqual,
} from "./types";
import {
  DEFAULT_UPDATE_REPO,
  PANEL_VERSION,
  fetchLatestReleaseInfo,
  isValidRepoSlug,
} from "./version";

export { MonitorHub };

const MAX_INGEST_BYTES = 16384;
const CSP_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

function withApiSecurityHeaders(res: Response): Response {
  if (res.status === 101) {
    return res;
  }
  const headers = new Headers(res.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Cache-Control", "no-store");
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function withAssetSecurityHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set("Content-Security-Policy", CSP_POLICY);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function extractBearerHeader(request: Request): string | null {
  const auth = request.headers.get("Authorization");
  if (!auth) return null;
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return match && match[1] ? match[1].trim() : null;
}

function decodeBase64Url(encoded: string): string | null {
  try {
    const b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (b64.length % 4)) % 4;
    const binary = atob(b64 + "=".repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function extractWsToken(request: Request): string | null {
  const bearer = extractBearerHeader(request);
  if (bearer) return bearer;

  const protoHeader = request.headers.get("Sec-WebSocket-Protocol");
  if (!protoHeader) return null;

  for (const part of protoHeader.split(",")) {
    const trimmed = part.trim();
    if (trimmed.startsWith("bearer.")) {
      const decoded = decodeBase64Url(trimmed.slice("bearer.".length));
      if (decoded && decoded.trim()) {
        return decoded.trim();
      }
    }
  }
  return null;
}

function getHubStub(env: Env): DurableObjectStub<MonitorHub> {
  const id = env.MONITOR_HUB.idFromName("global");
  return env.MONITOR_HUB.get(id);
}

async function getSavedTheme(env: Env): Promise<UiTheme> {
  try {
    const hub = getHubStub(env);
    const res = await hub.fetch("https://hub.internal/theme");
    if (!res.ok) {
      await res.body?.cancel();
      return DEFAULT_THEME;
    }
    const data = (await res.json().catch(() => null)) as { theme?: unknown } | null;
    return normalizeTheme(data?.theme);
  } catch {
    return DEFAULT_THEME;
  }
}

function unauthorized(message = "Unauthorized"): Response {
  return withApiSecurityHeaders(
    Response.json(
      { error: message },
      {
        status: 401,
        headers: { "WWW-Authenticate": "Bearer" },
      }
    )
  );
}

function requireIngestAuth(request: Request, env: Env): Response | null {
  const expected = env.INGEST_TOKEN?.trim();
  if (!expected) {
    return withApiSecurityHeaders(
      Response.json(
        { error: "Server INGEST_TOKEN is not configured" },
        { status: 500 }
      )
    );
  }
  const token = extractBearerHeader(request);
  if (!token || !timingSafeEqual(token, expected)) {
    return unauthorized("Invalid ingest token");
  }
  return null;
}

function requireViewAuth(request: Request, env: Env): Response | null {
  const viewToken = env.VIEW_TOKEN?.trim();
  if (viewToken) {
    const token = extractBearerHeader(request);
    if (!token || !timingSafeEqual(token, viewToken)) {
      return unauthorized("View token required");
    }
  }
  return null;
}

async function recordPanelUpdate(
  hub: DurableObjectStub<MonitorHub>,
  record: PanelUpdateRecord
): Promise<void> {
  try {
    await hub.fetch("https://hub.internal/panel-update-record", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(record),
    });
  } catch {
    // Non-fatal metadata write
  }
}

async function runScheduledSelfUpdate(env: Env): Promise<void> {
  try {
    if (!isCronAutoUpdateEnabled(env)) return;

    const info = await fetchLatestReleaseInfo(env.UPDATE_REPO, true);
    if (!info.update_available || !info.latest_version) return;

    const hub = getHubStub(env);
    const lockRes = await hub.fetch("https://hub.internal/panel-update-lock", {
      method: "POST",
    });
    if (!lockRes.ok) return;

    try {
      const result = await performWorkerSelfUpdate({
        env,
        currentVersion: PANEL_VERSION,
        repo: info.repo,
        targetVersion: info.latest_version,
      });
      await recordPanelUpdate(hub, {
        status: "updated",
        trigger: "cron",
        mode: "self-update",
        from_version: PANEL_VERSION,
        to_version: result.to_version,
        ts: Date.now(),
        error: null,
      });
    } catch (err) {
      await recordPanelUpdate(hub, {
        status: "failed",
        trigger: "cron",
        mode: "self-update",
        from_version: PANEL_VERSION,
        to_version: info.latest_version,
        ts: Date.now(),
        error: err instanceof Error ? err.message : "Cron self-update failed",
      });
    } finally {
      await hub
        .fetch("https://hub.internal/panel-update-unlock", { method: "POST" })
        .catch(() => undefined);
    }
  } catch {
    // Never fail cron handler with unhandled rejection
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "GET" && path === "/api/health") {
      return withApiSecurityHeaders(
        Response.json({
          ok: true,
          version: PANEL_VERSION,
          configured: Boolean(env.INGEST_TOKEN?.trim()),
          ts: Date.now(),
        })
      );
    }

    if (request.method === "GET" && path === "/api/update/status") {
      const authErr = requireViewAuth(request, env);
      if (authErr) return authErr;

      const refresh = url.searchParams.get("refresh") === "1";
      const hub = getHubStub(env);
      const [info, metaRes] = await Promise.all([
        fetchLatestReleaseInfo(env.UPDATE_REPO, refresh),
        hub.fetch("https://hub.internal/update-meta").catch(() => null),
      ]);

      let lastPanelUpdate: PanelUpdateRecord | null = null;
      if (metaRes && metaRes.ok) {
        const meta = (await metaRes.json().catch(() => null)) as {
          last_panel_update?: PanelUpdateRecord | null;
        } | null;
        if (meta && meta.last_panel_update) {
          lastPanelUpdate = meta.last_panel_update;
        }
      }

      const selfUpdateReady = isSelfUpdateConfigured(env);
      const ghDeployReady = Boolean(env.GITHUB_DEPLOY_TOKEN?.trim());
      const panelUpdateMode = selfUpdateReady
        ? "self-update"
        : ghDeployReady
        ? "github-actions"
        : "none";

      return withApiSecurityHeaders(
        Response.json({
          ...info,
          panel_update_mode: panelUpdateMode,
          panel_auto_update_cron: isCronAutoUpdateEnabled(env),
          can_trigger_panel_deploy: selfUpdateReady || ghDeployReady,
          last_panel_update: lastPanelUpdate,
        })
      );
    }

    if (request.method === "POST" && path === "/api/update/probes") {
      const authErr = requireIngestAuth(request, env);
      if (authErr) return authErr;

      const hub = getHubStub(env);
      const res = await hub.fetch("https://hub.internal/trigger-probe-update", {
        method: "POST",
      });
      return withApiSecurityHeaders(res);
    }

    if (request.method === "POST" && path === "/api/update/panel") {
      const authErr = requireIngestAuth(request, env);
      if (authErr) return authErr;

      let force = url.searchParams.get("force") === "1";
      if (!force && request.headers.get("Content-Type")?.includes("application/json")) {
        const body = (await request.json().catch(() => null)) as { force?: unknown } | null;
        if (body && body.force === true) {
          force = true;
        }
      }

      const hub = getHubStub(env);

      // Priority 1: Zero-CI Worker self-update directly via Cloudflare REST API
      if (isSelfUpdateConfigured(env)) {
        const info = await fetchLatestReleaseInfo(env.UPDATE_REPO, true);
        if (!info.latest_version) {
          return withApiSecurityHeaders(
            Response.json(
              { error: info.error || "Failed to resolve latest release version" },
              { status: 502 }
            )
          );
        }

        if (!force && !info.update_available) {
          return withApiSecurityHeaders(
            Response.json({
              ok: true,
              mode: "self-update",
              already_latest: true,
              panel_version: PANEL_VERSION,
              latest_version: info.latest_version,
            })
          );
        }

        const lockRes = await hub.fetch("https://hub.internal/panel-update-lock", {
          method: "POST",
        });
        if (lockRes.status === 409) {
          return withApiSecurityHeaders(
            Response.json(
              { error: "Panel update is already in progress; try again shortly" },
              { status: 409 }
            )
          );
        }
        if (!lockRes.ok) {
          return withApiSecurityHeaders(
            Response.json({ error: "Failed to acquire panel update lock" }, { status: 500 })
          );
        }

        try {
          const result = await performWorkerSelfUpdate({
            env,
            currentVersion: PANEL_VERSION,
            repo: info.repo,
            targetVersion: info.latest_version,
          });
          await recordPanelUpdate(hub, {
            status: "updated",
            trigger: "manual",
            mode: "self-update",
            from_version: PANEL_VERSION,
            to_version: result.to_version,
            ts: Date.now(),
            error: null,
          });
          return withApiSecurityHeaders(
            Response.json({
              ok: true,
              mode: "self-update",
              updated: true,
              from_version: PANEL_VERSION,
              to_version: result.to_version,
              worker_name: result.worker_name,
              uploaded_assets: result.uploaded_assets,
            })
          );
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "Worker self-update failed";
          await recordPanelUpdate(hub, {
            status: "failed",
            trigger: "manual",
            mode: "self-update",
            from_version: PANEL_VERSION,
            to_version: info.latest_version,
            ts: Date.now(),
            error: message,
          });
          return withApiSecurityHeaders(
            Response.json({ error: message }, { status: 502 })
          );
        } finally {
          await hub
            .fetch("https://hub.internal/panel-update-unlock", { method: "POST" })
            .catch(() => undefined);
        }
      }

      // Priority 2: GitHub Actions workflow_dispatch fallback
      const ghToken = env.GITHUB_DEPLOY_TOKEN?.trim();
      if (!ghToken) {
        return withApiSecurityHeaders(
          Response.json(
            {
              error:
                "Panel auto-update is not configured: set CF_API_TOKEN + CF_ACCOUNT_ID for zero-CI self-update, configure GITHUB_DEPLOY_TOKEN for GitHub Actions, or connect Cloudflare Workers Builds.",
            },
            { status: 501 }
          )
        );
      }

      const deployRepo =
        env.GITHUB_DEPLOY_REPO?.trim() ||
        env.UPDATE_REPO?.trim() ||
        DEFAULT_UPDATE_REPO;
      const workflow = env.GITHUB_DEPLOY_WORKFLOW?.trim() || "deploy-panel.yml";
      const ref = env.GITHUB_DEPLOY_REF?.trim() || "main";

      if (
        !isValidRepoSlug(deployRepo) ||
        !/^[A-Za-z0-9._-]{1,64}$/.test(workflow) ||
        !/^[A-Za-z0-9._/-]{1,64}$/.test(ref) ||
        ref.includes("..")
      ) {
        return withApiSecurityHeaders(
          Response.json(
            { error: "Invalid GITHUB_DEPLOY repository/workflow/ref configuration" },
            { status: 400 }
          )
        );
      }

      const dispatchUrl = `https://api.github.com/repos/${deployRepo}/actions/workflows/${workflow}/dispatches`;
      let ghRes: Response;
      try {
        ghRes = await fetch(dispatchUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${ghToken}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "Content-Type": "application/json",
            "User-Agent": `prts-beacon-panel/${PANEL_VERSION}`,
          },
          body: JSON.stringify({ ref }),
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        return withApiSecurityHeaders(
          Response.json(
            { error: "Failed to contact GitHub Actions workflow_dispatch API" },
            { status: 502 }
          )
        );
      }

      if (!ghRes.ok) {
        return withApiSecurityHeaders(
          Response.json(
            { error: `GitHub workflow_dispatch failed (HTTP ${ghRes.status})` },
            { status: 502 }
          )
        );
      }

      await recordPanelUpdate(hub, {
        status: "updated",
        trigger: "manual",
        mode: "github-actions",
        from_version: PANEL_VERSION,
        to_version: null,
        ts: Date.now(),
        error: null,
      });

      return withApiSecurityHeaders(
        Response.json(
          {
            ok: true,
            mode: "github-actions",
            repo: deployRepo,
            workflow,
            ref,
            actions_url: `https://github.com/${deployRepo}/actions/workflows/${workflow}`,
          },
          { status: 202 }
        )
      );
    }

    if (request.method === "POST" && path === "/api/ingest") {
      const authErr = requireIngestAuth(request, env);
      if (authErr) return authErr;

      const contentLength = Number(request.headers.get("Content-Length") || 0);
      if (Number.isFinite(contentLength) && contentLength > MAX_INGEST_BYTES) {
        return withApiSecurityHeaders(
          Response.json({ error: "Payload too large" }, { status: 413 })
        );
      }

      const hub = getHubStub(env);
      const res = await hub.fetch(new Request("https://hub.internal/ingest", request));
      return withApiSecurityHeaders(res);
    }

    if (request.method === "DELETE" && path.startsWith("/api/nodes/")) {
      const authErr = requireIngestAuth(request, env);
      if (authErr) return authErr;

      const rawSegment = path.slice("/api/nodes/".length);
      let decodedId: string;
      try {
        decodedId = decodeURIComponent(rawSegment).trim();
      } catch {
        return withApiSecurityHeaders(
          Response.json({ error: "Malformed node id" }, { status: 400 })
        );
      }
      if (!isValidNodeId(decodedId)) {
        return withApiSecurityHeaders(
          Response.json({ error: "Invalid node id" }, { status: 400 })
        );
      }

      const hub = getHubStub(env);
      const res = await hub.fetch(
        new Request(`https://hub.internal/nodes/${encodeURIComponent(decodedId)}`, {
          method: "DELETE",
        })
      );
      return withApiSecurityHeaders(res);
    }

    if (request.method === "GET" && path === "/api/theme") {
      const authErr = requireViewAuth(request, env);
      if (authErr) return authErr;

      const hub = getHubStub(env);
      const res = await hub.fetch("https://hub.internal/theme");
      if (res.status === 404) {
        await res.body?.cancel();
        return withApiSecurityHeaders(
          Response.json({ ok: true, theme: DEFAULT_THEME })
        );
      }
      return withApiSecurityHeaders(res);
    }

    if ((request.method === "PUT" || request.method === "POST") && path === "/api/theme") {
      const origin = request.headers.get("Origin");
      if (origin && origin !== url.origin) {
        return withApiSecurityHeaders(
          Response.json(
            { error: "Cross-origin theme change forbidden" },
            { status: 403 }
          )
        );
      }

      const authErr = requireViewAuth(request, env);
      if (authErr) return authErr;

      if (!request.headers.get("Content-Type")?.toLowerCase().includes("application/json")) {
        return withApiSecurityHeaders(
          Response.json({ error: "Expected application/json body" }, { status: 415 })
        );
      }

      const contentLength = Number(request.headers.get("Content-Length") || 0);
      if (Number.isFinite(contentLength) && contentLength > 1024) {
        return withApiSecurityHeaders(
          Response.json({ error: "Payload too large" }, { status: 413 })
        );
      }

      const hub = getHubStub(env);
      const res = await hub.fetch(
        new Request("https://hub.internal/theme", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: request.body,
        })
      );
      if (res.status === 404) {
        await res.body?.cancel();
        return withApiSecurityHeaders(
          Response.json(
            { error: "Panel backend is still updating; retry shortly" },
            { status: 503 }
          )
        );
      }
      return withApiSecurityHeaders(res);
    }

    if (request.method === "GET" && path === "/api/nodes") {
      const authErr = requireViewAuth(request, env);
      if (authErr) return authErr;

      const hub = getHubStub(env);
      const res = await hub.fetch("https://hub.internal/nodes");
      return withApiSecurityHeaders(res);
    }

    if (request.method === "GET" && path === "/api/ws") {
      const origin = request.headers.get("Origin");
      if (origin && origin !== url.origin) {
        return withApiSecurityHeaders(
          Response.json(
            { error: "Cross-origin WebSocket forbidden" },
            { status: 403 }
          )
        );
      }

      const viewToken = env.VIEW_TOKEN?.trim();
      if (viewToken) {
        const token = extractWsToken(request);
        if (!token || !timingSafeEqual(token, viewToken)) {
          return unauthorized("View token required");
        }
      }

      const hub = getHubStub(env);
      const res = await hub.fetch(new Request("https://hub.internal/ws", request));
      return withApiSecurityHeaders(res);
    }

    if (
      (request.method === "GET" || request.method === "HEAD") &&
      (path === "/" || path === "/index.html")
    ) {
      const assetReq = new Request(new URL("/", url.origin), {
        method: "GET",
      });
      const [initialAssetRes, savedTheme] = await Promise.all([
        env.ASSETS.fetch(assetReq),
        getSavedTheme(env),
      ]);
      let assetRes = initialAssetRes;
      if (assetRes.status === 404) {
        await assetRes.body?.cancel();
        assetRes = await env.ASSETS.fetch(
          new Request(new URL("/index.html", url.origin), { method: "GET" })
        );
      }

      const contentType = assetRes.headers.get("Content-Type") || "";
      if (!assetRes.ok || !contentType.toLowerCase().includes("text/html")) {
        return withAssetSecurityHeaders(assetRes);
      }

      if (request.method === "HEAD") {
        await assetRes.body?.cancel();
        const headers = new Headers(assetRes.headers);
        headers.set("Content-Security-Policy", CSP_POLICY);
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("X-Frame-Options", "DENY");
        headers.set("Referrer-Policy", "no-referrer");
        headers.set("Cache-Control", "no-store");
        headers.delete("ETag");
        headers.delete("Last-Modified");
        headers.delete("Content-Length");
        return new Response(null, {
          status: assetRes.status,
          statusText: assetRes.statusText,
          headers,
        });
      }

      const rewritten = new HTMLRewriter()
        .on("html", {
          element(el) {
            el.setAttribute("data-theme", savedTheme);
          },
        })
        .on('meta[name="theme-color"]', {
          element(el) {
            el.setAttribute("content", THEME_META_COLORS[savedTheme]);
          },
        })
        .transform(assetRes);

      const headers = new Headers(rewritten.headers);
      headers.set("Content-Security-Policy", CSP_POLICY);
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("X-Frame-Options", "DENY");
      headers.set("Referrer-Policy", "no-referrer");
      headers.set("Cache-Control", "no-store");
      headers.delete("ETag");
      headers.delete("Last-Modified");
      headers.delete("Content-Length");
      return new Response(rewritten.body, {
        status: rewritten.status,
        statusText: rewritten.statusText,
        headers,
      });
    }

    const assetRes = await env.ASSETS.fetch(request);
    return withAssetSecurityHeaders(assetRes);
  },

  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    ctx.waitUntil(runScheduledSelfUpdate(env));
  },
};
