import { MonitorHub } from "./hub";
import { type Env, isValidNodeId, timingSafeEqual } from "./types";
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "GET" && path === "/api/health") {
      return withApiSecurityHeaders(
        Response.json({ ok: true, version: PANEL_VERSION, ts: Date.now() })
      );
    }

    if (request.method === "GET" && path === "/api/update/status") {
      const authErr = requireViewAuth(request, env);
      if (authErr) return authErr;

      const refresh = url.searchParams.get("refresh") === "1";
      const info = await fetchLatestReleaseInfo(env.UPDATE_REPO, refresh);
      return withApiSecurityHeaders(
        Response.json({
          ...info,
          can_trigger_panel_deploy: Boolean(env.GITHUB_DEPLOY_TOKEN?.trim()),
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

      const ghToken = env.GITHUB_DEPLOY_TOKEN?.trim();
      if (!ghToken) {
        return withApiSecurityHeaders(
          Response.json(
            {
              error:
                "GITHUB_DEPLOY_TOKEN is not configured; enable GitHub Actions auto-deploy or run npm run deploy",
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

      return withApiSecurityHeaders(
        Response.json(
          {
            ok: true,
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

    const assetRes = await env.ASSETS.fetch(request);
    return withAssetSecurityHeaders(assetRes);
  },
};
