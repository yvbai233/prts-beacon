import type { Env } from "./types";

const MAX_CHECKSUMS_BYTES = 64 * 1024;
const MAX_BUNDLE_BYTES = 4 * 1024 * 1024;
const DEFAULT_WORKER_NAME = "pulse-monitor";
const ACCOUNT_ID_RE = /^[a-f0-9]{32}$/i;
const WORKER_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,62}$/i;
const ASSET_HASH_RE = /^[a-f0-9]{32}$/;

export interface PanelBundleAsset {
  base64: string;
  size: number;
  content_type: string;
}

export interface PanelBundleManifestEntry {
  hash: string;
  size: number;
}

export interface PanelBundle {
  format: number;
  version: string;
  main_module: string;
  compatibility_date: string;
  script: string;
  manifest: Record<string, PanelBundleManifestEntry>;
  assets: Record<string, PanelBundleAsset>;
  assets_config: {
    run_worker_first: string[];
    _headers?: string;
  };
}

export interface DurableObjectBindingInfo {
  name: string;
  class_name: string;
  namespace_id?: string;
}

export interface SelfUpdateParams {
  env: Env;
  currentVersion: string;
  repo: string;
  targetVersion: string;
  fetchImpl?: typeof fetch;
}

export interface SelfUpdateResult {
  ok: true;
  from_version: string;
  to_version: string;
  worker_name: string;
  uploaded_assets: number;
}

interface CloudflareEnvelope<T> {
  success?: boolean;
  errors?: Array<{ code?: number; message?: string }>;
  result?: T;
}

interface WorkerSettingsResult {
  compatibility_flags?: string[];
  bindings?: Array<{
    type?: string;
    name?: string;
    class_name?: string;
    namespace_id?: string;
  }>;
}

interface AssetsSessionResult {
  jwt?: string;
  buckets?: string[][];
}

interface AssetsUploadResult {
  jwt?: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function isSelfUpdateConfigured(env: Env): boolean {
  return Boolean(env.CF_API_TOKEN?.trim() && env.CF_ACCOUNT_ID?.trim());
}

export function isCronAutoUpdateEnabled(env: Env): boolean {
  if (!isSelfUpdateConfigured(env)) return false;
  const raw = env.PANEL_AUTO_UPDATE?.trim().toLowerCase();
  if (!raw) return true;
  return !["0", "false", "no", "off"].includes(raw);
}

export function isValidAccountId(raw: string): boolean {
  return ACCOUNT_ID_RE.test(raw.trim());
}

export function resolveWorkerName(env: Env): string | null {
  const raw = env.CF_WORKER_NAME?.trim();
  const name = raw ? raw : DEFAULT_WORKER_NAME;
  return WORKER_NAME_RE.test(name) ? name : null;
}

export function parseSha256Sums(text: string, filename: string): string | null {
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line);
    if (!match) continue;
    const digest = match[1].toLowerCase();
    const assetPath = match[2].trim();
    const slashIdx = Math.max(assetPath.lastIndexOf("/"), assetPath.lastIndexOf("\\"));
    const base = slashIdx >= 0 ? assetPath.slice(slashIdx + 1) : assetPath;
    if (base === filename) {
      return digest;
    }
  }
  return null;
}

export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const buf =
    bytes instanceof Uint8Array
      ? new Uint8Array(bytes)
      : new Uint8Array(bytes.slice(0));
  const digest = await crypto.subtle.digest("SHA-256", buf);
  const view = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < view.length; i++) {
    hex += view[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  const parts = jwt.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (b64.length % 4)) % 4;
    const bin = atob(b64 + "=".repeat(padLen));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function isSingleAssetUploadJwt(jwt: string): boolean {
  const payload = decodeJwtPayload(jwt);
  return payload?.wrangler_single_asset_uploads === true;
}

export function validatePanelBundle(
  raw: unknown,
  expectedVersion: string
): PanelBundle | null {
  if (!isRecord(raw)) return null;
  if (raw.format !== 1) return null;
  if (typeof raw.version !== "string" || raw.version.trim() !== expectedVersion.trim()) {
    return null;
  }
  if (raw.main_module !== "index.js") return null;
  if (
    typeof raw.compatibility_date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(raw.compatibility_date)
  ) {
    return null;
  }
  if (
    typeof raw.script !== "string" ||
    raw.script.length === 0 ||
    raw.script.length >= 2 * 1024 * 1024 ||
    !raw.script.includes("MonitorHub")
  ) {
    return null;
  }
  if (!isRecord(raw.manifest) || !isRecord(raw.assets) || !isRecord(raw.assets_config)) {
    return null;
  }

  for (const requiredPath of ["/index.html", "/styles.css", "/app.js"]) {
    if (!Object.prototype.hasOwnProperty.call(raw.manifest, requiredPath)) {
      return null;
    }
  }

  const manifest: Record<string, PanelBundleManifestEntry> = {};
  const assets: Record<string, PanelBundleAsset> = {};

  for (const [webPath, entry] of Object.entries(raw.manifest)) {
    if (
      !webPath.startsWith("/") ||
      webPath.includes("..") ||
      webPath.includes("\\") ||
      !isRecord(entry)
    ) {
      return null;
    }
    if (typeof entry.hash !== "string" || !ASSET_HASH_RE.test(entry.hash)) {
      return null;
    }
    if (
      typeof entry.size !== "number" ||
      !Number.isSafeInteger(entry.size) ||
      entry.size <= 0 ||
      entry.size > MAX_BUNDLE_BYTES
    ) {
      return null;
    }
    const assetRaw = raw.assets[entry.hash];
    if (!isRecord(assetRaw)) return null;
    if (
      assetRaw.size !== entry.size ||
      typeof assetRaw.base64 !== "string" ||
      assetRaw.base64.length === 0 ||
      typeof assetRaw.content_type !== "string" ||
      assetRaw.content_type.trim().length === 0
    ) {
      return null;
    }
    manifest[webPath] = { hash: entry.hash, size: entry.size };
    assets[entry.hash] = {
      base64: assetRaw.base64,
      size: assetRaw.size,
      content_type: assetRaw.content_type.trim(),
    };
  }

  const rwf = raw.assets_config.run_worker_first;
  if (
    !Array.isArray(rwf) ||
    rwf.length === 0 ||
    !rwf.every((s) => typeof s === "string" && s.startsWith("/"))
  ) {
    return null;
  }
  const headersRaw = raw.assets_config._headers;
  if (headersRaw !== undefined && typeof headersRaw !== "string") {
    return null;
  }

  return {
    format: 1,
    version: raw.version.trim(),
    main_module: "index.js",
    compatibility_date: raw.compatibility_date,
    script: raw.script,
    manifest,
    assets,
    assets_config: {
      run_worker_first: rwf,
      ...(typeof headersRaw === "string" ? { _headers: headersRaw } : {}),
    },
  };
}

export function buildWorkerMetadata(
  bundle: PanelBundle,
  completionJwt: string,
  doBinding: DurableObjectBindingInfo,
  compatibilityFlags: string[],
  toVersion: string
): Record<string, unknown> {
  const bindings: Array<Record<string, unknown>> = [
    { type: "assets", name: "ASSETS" },
    {
      type: "durable_object_namespace",
      name: doBinding.name,
      class_name: doBinding.class_name,
      ...(doBinding.namespace_id ? { namespace_id: doBinding.namespace_id } : {}),
    },
  ];

  return {
    main_module: bundle.main_module,
    compatibility_date: bundle.compatibility_date,
    ...(compatibilityFlags.length > 0 ? { compatibility_flags: compatibilityFlags } : {}),
    bindings,
    keep_bindings: ["secret_text", "secret_key", "plain_text", "json"],
    assets: {
      jwt: completionJwt,
      config: {
        run_worker_first: bundle.assets_config.run_worker_first,
        ...(bundle.assets_config._headers ? { _headers: bundle.assets_config._headers } : {}),
      },
    },
    code_update_strategy: { mode: "immediate" },
    observability: {
      enabled: true,
      traces: { enabled: true },
    },
    annotations: {
      "workers/message": `PRTS Beacon self-update to v${toVersion}`,
    },
  };
}

function redactToken(msg: string, token: string): string {
  if (!token) return msg;
  return msg.split(token).join("[REDACTED]");
}

async function readBytesBounded(
  res: Response,
  maxBytes: number,
  label: string
): Promise<Uint8Array> {
  const lenHeader = Number(res.headers.get("Content-Length") || 0);
  if (Number.isFinite(lenHeader) && lenHeader > maxBytes) {
    throw new Error(`${label} exceeds size limit`);
  }
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new Error(`${label} exceeds size limit`);
    }
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error(`${label} exceeds size limit`);
    }
    chunks.push(value);
  }

  const out = new Uint8Array(total);
  let off = 0;
  for (const chunk of chunks) {
    out.set(chunk, off);
    off += chunk.byteLength;
  }
  return out;
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function cfApiRequest<T>(
  fetchImpl: typeof fetch,
  url: string,
  token: string,
  init: RequestInit,
  label: string
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const res = await fetchImpl(url, {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(15_000),
  });
  const payload = (await res.json().catch(() => null)) as CloudflareEnvelope<T> | null;
  if (!res.ok || !payload?.success || payload.result === undefined) {
    const errMsg =
      payload?.errors
        ?.map((e) => e.message || String(e.code || ""))
        .filter(Boolean)
        .join("; ") || `HTTP ${res.status}`;
    throw new Error(redactToken(`Cloudflare ${label} failed: ${errMsg}`, token));
  }
  return payload.result;
}

/**
 * Download and verify the release `panel-bundle.json` against `SHA256SUMS.txt`,
 * then upload updated static assets and Worker module directly to Cloudflare REST API.
 */
export async function performWorkerSelfUpdate({
  env,
  currentVersion,
  repo,
  targetVersion,
  fetchImpl = fetch,
}: SelfUpdateParams): Promise<SelfUpdateResult> {
  const cfToken = env.CF_API_TOKEN?.trim() || "";
  const accountId = env.CF_ACCOUNT_ID?.trim() || "";
  if (!cfToken || !accountId) {
    throw new Error("CF_API_TOKEN or CF_ACCOUNT_ID is not configured");
  }
  if (!isValidAccountId(accountId)) {
    throw new Error("Invalid CF_ACCOUNT_ID format");
  }
  const workerName = resolveWorkerName(env);
  if (!workerName) {
    throw new Error("Invalid CF_WORKER_NAME");
  }

  const tag = `v${targetVersion.replace(/^[vV]/, "")}`;
  const releaseBase = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}`;
  const ua = `prts-beacon-panel/${currentVersion}`;

  const sumsRes = await fetchImpl(`${releaseBase}/SHA256SUMS.txt`, {
    headers: { "User-Agent": ua },
    signal: AbortSignal.timeout(8000),
  });
  if (!sumsRes.ok) {
    throw new Error(`Failed to download SHA256SUMS.txt (HTTP ${sumsRes.status})`);
  }
  const sumsText = new TextDecoder().decode(
    await readBytesBounded(sumsRes, MAX_CHECKSUMS_BYTES, "SHA256SUMS.txt")
  );
  const expectedHash = parseSha256Sums(sumsText, "panel-bundle.json");
  if (!expectedHash) {
    throw new Error("panel-bundle.json checksum missing from SHA256SUMS.txt");
  }

  const bundleRes = await fetchImpl(`${releaseBase}/panel-bundle.json`, {
    headers: { "User-Agent": ua },
    signal: AbortSignal.timeout(12_000),
  });
  if (!bundleRes.ok) {
    throw new Error(`Failed to download panel-bundle.json (HTTP ${bundleRes.status})`);
  }
  const bundleBytes = await readBytesBounded(bundleRes, MAX_BUNDLE_BYTES, "panel-bundle.json");
  const actualHash = await sha256Hex(bundleBytes);
  if (actualHash !== expectedHash) {
    throw new Error(`panel-bundle.json SHA-256 mismatch (expected ${expectedHash}, got ${actualHash})`);
  }

  let parsedBundle: unknown;
  try {
    parsedBundle = JSON.parse(new TextDecoder().decode(bundleBytes));
  } catch {
    throw new Error("panel-bundle.json contains invalid JSON");
  }
  const bundle = validatePanelBundle(parsedBundle, targetVersion);
  if (!bundle) {
    throw new Error("panel-bundle.json failed structural validation");
  }

  const cfBase = `https://api.cloudflare.com/client/v4/accounts/${accountId}`;

  // Safety check: ensure target Worker already hosts PRTS Beacon's MonitorHub Durable Object.
  const settings = await cfApiRequest<WorkerSettingsResult>(
    fetchImpl,
    `${cfBase}/workers/scripts/${encodeURIComponent(workerName)}/settings`,
    cfToken,
    { method: "GET" },
    "settings check"
  );
  const monitorBinding = settings.bindings?.find(
    (b) =>
      b.type === "durable_object_namespace" &&
      b.name === "MONITOR_HUB" &&
      b.class_name === "MonitorHub"
  );
  if (!monitorBinding) {
    throw new Error(
      `Target Worker "${workerName}" is missing MONITOR_HUB Durable Object binding; aborting self-update`
    );
  }

  const doBinding: DurableObjectBindingInfo = {
    name: "MONITOR_HUB",
    class_name: "MonitorHub",
    ...(monitorBinding.namespace_id ? { namespace_id: monitorBinding.namespace_id } : {}),
  };
  const compatFlags = Array.isArray(settings.compatibility_flags)
    ? settings.compatibility_flags.filter((f): f is string => typeof f === "string")
    : [];

  const session = await cfApiRequest<AssetsSessionResult>(
    fetchImpl,
    `${cfBase}/workers/scripts/${encodeURIComponent(workerName)}/assets-upload-session`,
    cfToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ manifest: bundle.manifest }),
    },
    "assets-upload-session"
  );

  if (!session.jwt) {
    throw new Error("Cloudflare assets-upload-session omitted upload JWT");
  }

  const buckets = Array.isArray(session.buckets) ? session.buckets : [];
  const flatHashes = buckets.flat();
  let completionJwt = session.jwt;
  let uploadedAssets = 0;

  if (flatHashes.length > 0) {
    if (isSingleAssetUploadJwt(session.jwt)) {
      for (const hash of flatHashes) {
        const asset = bundle.assets[hash];
        if (!asset) {
          throw new Error(`Requested asset hash ${hash} missing from bundle`);
        }
        const uploadRes = await cfApiRequest<AssetsUploadResult>(
          fetchImpl,
          `${cfBase}/workers/assets/upload/${encodeURIComponent(hash)}`,
          session.jwt,
          {
            method: "POST",
            headers: { "Content-Type": asset.content_type },
            body: base64ToUint8Array(asset.base64),
          },
          `single asset upload (${hash})`
        );
        uploadedAssets++;
        if (uploadRes.jwt) {
          completionJwt = uploadRes.jwt;
        }
      }
    } else {
      for (const bucket of buckets) {
        if (!Array.isArray(bucket) || bucket.length === 0) continue;
        const form = new FormData();
        for (const hash of bucket) {
          const asset = bundle.assets[hash];
          if (!asset) {
            throw new Error(`Requested asset hash ${hash} missing from bundle`);
          }
          form.append(hash, new Blob([asset.base64], { type: asset.content_type }), hash);
          uploadedAssets++;
        }
        const uploadRes = await cfApiRequest<AssetsUploadResult>(
          fetchImpl,
          `${cfBase}/workers/assets/upload?base64=true`,
          session.jwt,
          {
            method: "POST",
            body: form,
          },
          "bulk asset upload"
        );
        if (uploadRes.jwt) {
          completionJwt = uploadRes.jwt;
        }
      }
    }
  }

  const metadata = buildWorkerMetadata(
    bundle,
    completionJwt,
    doBinding,
    compatFlags,
    bundle.version
  );

  const workerForm = new FormData();
  workerForm.append(
    "metadata",
    new Blob([JSON.stringify(metadata)], { type: "application/json" })
  );
  workerForm.append(
    bundle.main_module,
    new Blob([bundle.script], { type: "application/javascript+module" }),
    bundle.main_module
  );

  await cfApiRequest<unknown>(
    fetchImpl,
    `${cfBase}/workers/scripts/${encodeURIComponent(workerName)}`,
    cfToken,
    {
      method: "PUT",
      body: workerForm,
      signal: AbortSignal.timeout(20_000),
    },
    "worker upload"
  );

  return {
    ok: true,
    from_version: currentVersion,
    to_version: bundle.version,
    worker_name: workerName,
    uploaded_assets: uploadedAssets,
  };
}
