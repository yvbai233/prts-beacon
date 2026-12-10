import { DurableObject } from "cloudflare:workers";
import {
  type Env,
  type HistoryPoint,
  type HistoryRange,
  type NodeHistoryResponse,
  type NodeState,
  type PanelUpdateRecord,
  type PingMetric,
  type ServerMessage,
  computeHistoryPeaks,
  downsampleHistoryPoints,
  isValidNodeId,
  mergeHistoryBuckets,
  parseHistoryRange,
  validateProbePayload,
} from "./types";
import { PANEL_VERSION } from "./version";

const MAX_HISTORY_POINTS = 60;
const MAX_INGEST_BYTES = 16384;
const MAX_NODES = 256;
const OFFLINE_EVICT_MS = 60_000;
const MINUTE_BUCKET_MS = 60_000;
const HISTORY_RETENTION_MS = 24 * 60 * 60 * 1000 + 5 * 60_000;
const HISTORY_PRUNE_INTERVAL_MS = 30 * 60_000;

interface MinuteBucketAccum {
  bucketTs: number;
  count: number;
  cpuSum: number;
  memSum: number;
  rxSum: number;
  txSum: number;
  cpuMax: number;
  memMax: number;
  rxMax: number;
  txMax: number;
  pings: Map<string, { sum: number; count: number; max: number; seenNull: boolean }>;
}

interface HistoryBucketRow {
  bucket_ts: number;
  data_json: string;
  [key: string]: SqlStorageValue;
}

interface NodeHistorySelectRow {
  history_json: string;
  [key: string]: SqlStorageValue;
}

interface NodeRow {
  id: string;
  name: string;
  grp: string;
  os: string;
  arch: string;
  cores: number;
  last_seen: number;
  latest_json: string;
  history_json: string;
  [key: string]: SqlStorageValue;
}

interface TableColumnInfo {
  name: string;
  [key: string]: SqlStorageValue;
}

class PayloadTooLargeError extends Error {}

async function readJsonBounded(request: Request, maxBytes: number): Promise<unknown> {
  if (!request.body) {
    throw new SyntaxError("Empty request body");
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new PayloadTooLargeError("Payload exceeds limit");
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const text = new TextDecoder().decode(combined);
  return JSON.parse(text);
}

function parsePointPings(raw: unknown): Record<string, number | null> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, number | null> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    const name = k.trim().slice(0, 24);
    if (!name) continue;
    if (v === null) {
      out[name] = null;
      count++;
    } else if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 30000) {
      out[name] = Number(v.toFixed(2));
      count++;
    }
    if (count >= 6) break;
  }
  return count > 0 ? out : undefined;
}

function buildPingsMap(pings?: PingMetric[]): Record<string, number | null> | undefined {
  if (!pings || pings.length === 0) return undefined;
  const out: Record<string, number | null> = {};
  for (const p of pings.slice(0, 6)) {
    out[p.name] = p.rtt_ms;
  }
  return out;
}

function parseHistoryPointObj(pt: unknown): HistoryPoint | null {
  if (!pt || typeof pt !== "object" || Array.isArray(pt)) return null;
  const rec = pt as Record<string, unknown>;
  if (
    typeof rec.ts !== "number" ||
    !Number.isFinite(rec.ts) ||
    typeof rec.cpu !== "number" ||
    !Number.isFinite(rec.cpu) ||
    typeof rec.mem_pct !== "number" ||
    !Number.isFinite(rec.mem_pct) ||
    typeof rec.rx_rate !== "number" ||
    !Number.isFinite(rec.rx_rate) ||
    typeof rec.tx_rate !== "number" ||
    !Number.isFinite(rec.tx_rate)
  ) {
    return null;
  }
  const point: HistoryPoint = {
    ts: rec.ts,
    cpu: rec.cpu,
    mem_pct: rec.mem_pct,
    rx_rate: rec.rx_rate,
    tx_rate: rec.tx_rate,
  };
  if (typeof rec.cpu_max === "number" && Number.isFinite(rec.cpu_max)) {
    point.cpu_max = rec.cpu_max;
  }
  if (typeof rec.mem_max === "number" && Number.isFinite(rec.mem_max)) {
    point.mem_max = rec.mem_max;
  }
  if (typeof rec.rx_max === "number" && Number.isFinite(rec.rx_max)) {
    point.rx_max = rec.rx_max;
  }
  if (typeof rec.tx_max === "number" && Number.isFinite(rec.tx_max)) {
    point.tx_max = rec.tx_max;
  }
  const ptPings = parsePointPings(rec.pings);
  if (ptPings) {
    point.pings = ptPings;
  }
  const ptPingsMax = parsePointPings(rec.pings_max);
  if (ptPingsMax) {
    point.pings_max = ptPingsMax;
  }
  return point;
}

function parseHistoryPointJson(raw: string | undefined): HistoryPoint | null {
  if (!raw) return null;
  try {
    return parseHistoryPointObj(JSON.parse(raw));
  } catch {
    return null;
  }
}

function parseHistoryJson(raw: string | undefined): HistoryPoint[] {
  if (!raw || raw === "[]") return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: HistoryPoint[] = [];
    for (const pt of parsed) {
      const point = parseHistoryPointObj(pt);
      if (point) {
        valid.push(point);
      }
    }
    return valid.slice(-MAX_HISTORY_POINTS);
  } catch {
    return [];
  }
}

export class MonitorHub extends DurableObject<Env> {
  private history: Map<string, HistoryPoint[]> = new Map();
  private minuteAccum: Map<string, MinuteBucketAccum> = new Map();
  private lastPruneAt = 0;
  private probeUpdateEpoch: number | null = null;
  private panelUpdateLockUntil = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS nodes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        grp TEXT NOT NULL,
        os TEXT NOT NULL,
        arch TEXT NOT NULL,
        cores INTEGER NOT NULL,
        last_seen INTEGER NOT NULL,
        latest_json TEXT NOT NULL,
        history_json TEXT NOT NULL DEFAULT '[]'
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS history_buckets (
        node_id TEXT NOT NULL,
        bucket_ts INTEGER NOT NULL,
        data_json TEXT NOT NULL,
        PRIMARY KEY (node_id, bucket_ts)
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE INDEX IF NOT EXISTS idx_history_buckets_ts ON history_buckets (bucket_ts)
    `);

    // Migrate pre-existing tables without history_json column.
    const cols = this.ctx.storage.sql
      .exec<TableColumnInfo>("PRAGMA table_info(nodes)")
      .toArray();
    if (!cols.some((c) => c.name === "history_json")) {
      this.ctx.storage.sql.exec(
        "ALTER TABLE nodes ADD COLUMN history_json TEXT NOT NULL DEFAULT '[]'"
      );
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "POST" && path === "/ingest") {
      return this.handleIngest(request);
    }

    if (request.method === "GET" && path === "/nodes") {
      const snapshot = this.buildSnapshot();
      return Response.json({
        nodes: snapshot.nodes,
        history: snapshot.history,
        panel_version: snapshot.panel_version,
        probe_update_epoch: snapshot.probe_update_epoch,
      });
    }

    if (request.method === "POST" && path === "/trigger-probe-update") {
      const epoch = this.bumpProbeUpdateEpoch();
      return Response.json({ ok: true, update_epoch: epoch });
    }

    if (request.method === "GET" && path === "/update-meta") {
      return Response.json({
        probe_update_epoch: this.getProbeUpdateEpoch(),
        last_panel_update: this.getLastPanelUpdate(),
      });
    }

    if (request.method === "POST" && path === "/panel-update-lock") {
      const now = Date.now();
      if (now < this.panelUpdateLockUntil) {
        return Response.json(
          { ok: false, error: "Update already in progress" },
          { status: 409 }
        );
      }
      this.panelUpdateLockUntil = now + 90_000;
      return Response.json({ ok: true, lock_until: this.panelUpdateLockUntil });
    }

    if (request.method === "POST" && path === "/panel-update-unlock") {
      this.panelUpdateLockUntil = 0;
      return Response.json({ ok: true });
    }

    if (request.method === "POST" && path === "/panel-update-record") {
      return this.handleSavePanelUpdateRecord(request);
    }

    if (request.method === "GET" && path.startsWith("/nodes/") && path.endsWith("/history")) {
      const rawId = path.slice("/nodes/".length, -"/history".length);
      let id: string;
      try {
        id = decodeURIComponent(rawId).trim();
      } catch {
        return Response.json({ error: "Malformed node id" }, { status: 400 });
      }
      if (!id || !isValidNodeId(id)) {
        return Response.json({ error: "Invalid node id" }, { status: 400 });
      }
      const rangeParam = url.searchParams.get("range") || "5m";
      const range = parseHistoryRange(rangeParam);
      if (!range) {
        return Response.json({ error: "Invalid history range" }, { status: 400 });
      }
      return this.handleGetNodeHistory(id, range);
    }

    if (request.method === "DELETE" && path.startsWith("/nodes/")) {
      let id: string;
      try {
        id = decodeURIComponent(path.slice("/nodes/".length)).trim();
      } catch {
        return Response.json({ error: "Malformed node id" }, { status: 400 });
      }
      return this.handleDeleteNode(id);
    }

    if (request.method === "GET" && path === "/ws") {
      return this.handleWebSocketUpgrade(request);
    }

    return new Response("Not Found", { status: 404 });
  }

  private async handleIngest(request: Request): Promise<Response> {
    let body: unknown;
    try {
      body = await readJsonBounded(request, MAX_INGEST_BYTES);
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        return Response.json({ error: "Payload too large" }, { status: 413 });
      }
      return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const payload = validateProbePayload(body);
    if (!payload) {
      return Response.json({ error: "Payload validation failed" }, { status: 400 });
    }

    const now = Date.now();

    // Hydrate series from SQLite if DO just woke up from hibernation
    let series = this.history.get(payload.id);
    if (!series) {
      const existing = this.ctx.storage.sql
        .exec<{ history_json: string }>(
          "SELECT history_json FROM nodes WHERE id = ?",
          payload.id
        )
        .toArray();

      if (existing.length > 0) {
        series = parseHistoryJson(existing[0].history_json);
      } else {
        // Enforce bounded node capacity before inserting a new node
        const countRows = this.ctx.storage.sql
          .exec<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM nodes")
          .toArray();
        const totalCount = countRows[0]?.cnt ?? 0;

        if (totalCount >= MAX_NODES) {
          const stale = this.ctx.storage.sql
            .exec<{ id: string }>(
              "SELECT id FROM nodes WHERE last_seen < ? ORDER BY last_seen ASC LIMIT 1",
              now - OFFLINE_EVICT_MS
            )
            .toArray();
          if (stale.length > 0) {
            const evictedId = stale[0].id;
            this.ctx.storage.sql.exec("DELETE FROM nodes WHERE id = ?", evictedId);
            this.ctx.storage.sql.exec("DELETE FROM history_buckets WHERE node_id = ?", evictedId);
            this.history.delete(evictedId);
            this.minuteAccum.delete(evictedId);
            this.broadcast({ type: "remove", id: evictedId });
          } else {
            return Response.json({ error: "Node capacity limit reached" }, { status: 429 });
          }
        }
        series = [];
      }
      this.history.set(payload.id, series);
    }

    const node: NodeState = {
      ...payload,
      last_seen: now,
    };

    const memPct =
      node.mem.total > 0
        ? Number(((node.mem.used / node.mem.total) * 100).toFixed(2))
        : 0;

    const pointPings = buildPingsMap(node.pings);
    const point: HistoryPoint = {
      ts: now,
      cpu: node.cpu.usage,
      mem_pct: memPct,
      rx_rate: node.net.rx_rate,
      tx_rate: node.net.tx_rate,
      ...(pointPings ? { pings: pointPings } : {}),
    };

    series.push(point);
    if (series.length > MAX_HISTORY_POINTS) {
      series.splice(0, series.length - MAX_HISTORY_POINTS);
    }

    const latestJson = JSON.stringify(node);
    const historyJson = JSON.stringify(series);

    this.ctx.storage.sql.exec(
      `INSERT INTO nodes (id, name, grp, os, arch, cores, last_seen, latest_json, history_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         grp = excluded.grp,
         os = excluded.os,
         arch = excluded.arch,
         cores = excluded.cores,
         last_seen = excluded.last_seen,
         latest_json = excluded.latest_json,
         history_json = excluded.history_json`,
      node.id,
      node.name,
      node.group,
      node.os,
      node.arch,
      node.cpu.cores,
      now,
      latestJson,
      historyJson
    );

    this.recordMinuteSample(node.id, point);

    this.broadcast({
      type: "update",
      node,
      point,
    });

    const updateEpoch = this.getProbeUpdateEpoch();
    return Response.json({
      ok: true,
      ...(updateEpoch > 0 ? { update_epoch: updateEpoch } : {}),
    });
  }

  private finalizeAccumulator(acc: MinuteBucketAccum): HistoryPoint {
    const n = Math.max(1, acc.count);
    let pingsOut: Record<string, number | null> | undefined;
    let pingsMaxOut: Record<string, number | null> | undefined;

    if (acc.pings.size > 0) {
      const avgMap: Record<string, number | null> = {};
      const maxMap: Record<string, number | null> = {};
      let hasAny = false;
      for (const [name, p] of acc.pings.entries()) {
        if (p.count > 0) {
          avgMap[name] = Number((p.sum / p.count).toFixed(2));
          maxMap[name] = Number((p.max >= 0 ? p.max : p.sum / p.count).toFixed(2));
          hasAny = true;
        } else if (p.seenNull) {
          avgMap[name] = null;
          maxMap[name] = p.max >= 0 ? Number(p.max.toFixed(2)) : null;
          hasAny = true;
        }
      }
      if (hasAny) {
        pingsOut = avgMap;
        pingsMaxOut = maxMap;
      }
    }

    return {
      ts: acc.bucketTs,
      cpu: Number((acc.cpuSum / n).toFixed(2)),
      mem_pct: Number((acc.memSum / n).toFixed(2)),
      rx_rate: Math.round(acc.rxSum / n),
      tx_rate: Math.round(acc.txSum / n),
      cpu_max: Number(acc.cpuMax.toFixed(2)),
      mem_max: Number(acc.memMax.toFixed(2)),
      rx_max: Math.round(acc.rxMax),
      tx_max: Math.round(acc.txMax),
      ...(pingsOut ? { pings: pingsOut } : {}),
      ...(pingsMaxOut ? { pings_max: pingsMaxOut } : {}),
    };
  }

  private recordMinuteSample(nodeId: string, point: HistoryPoint): void {
    let bucketTs = Math.floor(point.ts / MINUTE_BUCKET_MS) * MINUTE_BUCKET_MS;
    let acc = this.minuteAccum.get(nodeId);
    if (acc && bucketTs < acc.bucketTs) {
      bucketTs = acc.bucketTs;
    }

    if (acc && acc.bucketTs !== bucketTs) {
      const finalized = this.finalizeAccumulator(acc);
      this.ctx.storage.sql.exec(
        `INSERT INTO history_buckets (node_id, bucket_ts, data_json)
         VALUES (?, ?, ?)
         ON CONFLICT(node_id, bucket_ts) DO UPDATE SET data_json = excluded.data_json`,
        nodeId,
        finalized.ts,
        JSON.stringify(finalized)
      );

      if (point.ts - this.lastPruneAt >= HISTORY_PRUNE_INTERVAL_MS) {
        this.lastPruneAt = point.ts;
        const expireBefore = point.ts - HISTORY_RETENTION_MS;
        this.ctx.storage.sql.exec(
          "DELETE FROM history_buckets WHERE bucket_ts < ?",
          expireBefore
        );
      }

      acc = undefined;
    }

    if (!acc) {
      acc = {
        bucketTs,
        count: 0,
        cpuSum: 0,
        memSum: 0,
        rxSum: 0,
        txSum: 0,
        cpuMax: 0,
        memMax: 0,
        rxMax: 0,
        txMax: 0,
        pings: new Map(),
      };
      this.minuteAccum.set(nodeId, acc);
    }

    acc.count += 1;
    acc.cpuSum += point.cpu;
    acc.memSum += point.mem_pct;
    acc.rxSum += point.rx_rate;
    acc.txSum += point.tx_rate;
    if (point.cpu > acc.cpuMax) acc.cpuMax = point.cpu;
    if (point.mem_pct > acc.memMax) acc.memMax = point.mem_pct;
    if (point.rx_rate > acc.rxMax) acc.rxMax = point.rx_rate;
    if (point.tx_rate > acc.txMax) acc.txMax = point.tx_rate;

    if (point.pings) {
      for (const [name, rawVal] of Object.entries(point.pings)) {
        let entry = acc.pings.get(name);
        if (!entry) {
          entry = { sum: 0, count: 0, max: -1, seenNull: false };
          acc.pings.set(name, entry);
        }
        if (typeof rawVal === "number" && Number.isFinite(rawVal)) {
          entry.sum += rawVal;
          entry.count += 1;
          if (rawVal > entry.max) entry.max = rawVal;
        } else if (rawVal === null) {
          entry.seenNull = true;
        }
      }
    }
  }

  private handleGetNodeHistory(id: string, range: HistoryRange): Response {
    const nodeRows = this.ctx.storage.sql
      .exec<NodeHistorySelectRow>(
        "SELECT history_json FROM nodes WHERE id = ?",
        id
      )
      .toArray();
    if (nodeRows.length === 0) {
      return Response.json({ error: "Node not found" }, { status: 404 });
    }

    let liveSeries = this.history.get(id);
    if (!liveSeries || liveSeries.length === 0) {
      liveSeries = parseHistoryJson(nodeRows[0].history_json);
      if (liveSeries.length > 0) {
        this.history.set(id, liveSeries);
      }
    }

    const windowMap: Record<HistoryRange, { windowMs: number; resolutionMs: number }> = {
      "5m": { windowMs: 5 * 60_000, resolutionMs: 5_000 },
      "1h": { windowMs: 60 * 60_000, resolutionMs: 60_000 },
      "6h": { windowMs: 6 * 60 * 60_000, resolutionMs: 5 * 60_000 },
      "24h": { windowMs: 24 * 60 * 60_000, resolutionMs: 15 * 60_000 },
    };
    const cfg = windowMap[range];

    let points: HistoryPoint[];
    if (range === "5m") {
      points = liveSeries.slice();
    } else {
      const cutoffTs = Date.now() - cfg.windowMs;
      const rows = this.ctx.storage.sql
        .exec<HistoryBucketRow>(
          "SELECT bucket_ts, data_json FROM history_buckets WHERE node_id = ? AND bucket_ts >= ? ORDER BY bucket_ts ASC",
          id,
          cutoffTs
        )
        .toArray();

      const persisted: HistoryPoint[] = [];
      for (const row of rows) {
        const pt = parseHistoryPointJson(row.data_json);
        if (pt) {
          persisted.push({ ...pt, ts: row.bucket_ts });
        }
      }

      const activeAccum = this.minuteAccum.get(id);
      if (activeAccum && activeAccum.bucketTs >= cutoffTs) {
        const currentPoint = this.finalizeAccumulator(activeAccum);
        if (!persisted.some((p) => p.ts === currentPoint.ts)) {
          persisted.push(currentPoint);
        }
      }

      const merged1m = mergeHistoryBuckets(
        persisted,
        liveSeries,
        cutoffTs,
        MINUTE_BUCKET_MS
      );
      points =
        cfg.resolutionMs > MINUTE_BUCKET_MS
          ? downsampleHistoryPoints(merged1m, cfg.resolutionMs)
          : merged1m;
    }

    const peaks = computeHistoryPeaks(points);
    const coverageMs =
      points.length >= 2
        ? Math.max(0, points[points.length - 1].ts - points[0].ts)
        : 0;

    const payload: NodeHistoryResponse = {
      id,
      range,
      points,
      peaks,
      window_ms: cfg.windowMs,
      resolution_ms: cfg.resolutionMs,
      coverage_ms: coverageMs,
    };

    return Response.json(payload);
  }

  private getProbeUpdateEpoch(): number {
    if (this.probeUpdateEpoch !== null) {
      return this.probeUpdateEpoch;
    }
    const rows = this.ctx.storage.sql
      .exec<{ value: string }>("SELECT value FROM meta WHERE key = 'probe_update_epoch'")
      .toArray();
    const parsed = rows.length > 0 ? Number(rows[0].value) : 0;
    const epoch =
      Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
    this.probeUpdateEpoch = epoch;
    return epoch;
  }

  private bumpProbeUpdateEpoch(): number {
    const next = Math.max(Date.now(), this.getProbeUpdateEpoch() + 1);
    this.ctx.storage.sql.exec(
      `INSERT INTO meta (key, value) VALUES ('probe_update_epoch', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      String(next)
    );
    this.probeUpdateEpoch = next;
    return next;
  }

  private getLastPanelUpdate(): PanelUpdateRecord | null {
    const rows = this.ctx.storage.sql
      .exec<{ value: string }>("SELECT value FROM meta WHERE key = 'last_panel_update'")
      .toArray();
    if (rows.length === 0) return null;
    try {
      const parsed = JSON.parse(rows[0].value) as Partial<PanelUpdateRecord>;
      if (
        !parsed ||
        typeof parsed !== "object" ||
        !["updated", "already_latest", "failed"].includes(String(parsed.status)) ||
        !["cron", "manual"].includes(String(parsed.trigger)) ||
        !["self-update", "github-actions"].includes(String(parsed.mode)) ||
        typeof parsed.from_version !== "string" ||
        typeof parsed.ts !== "number"
      ) {
        return null;
      }
      return {
        status: parsed.status as PanelUpdateRecord["status"],
        trigger: parsed.trigger as PanelUpdateRecord["trigger"],
        mode: parsed.mode as PanelUpdateRecord["mode"],
        from_version: parsed.from_version,
        to_version: typeof parsed.to_version === "string" ? parsed.to_version : null,
        ts: parsed.ts,
        error: typeof parsed.error === "string" ? parsed.error : null,
      };
    } catch {
      return null;
    }
  }

  private async handleSavePanelUpdateRecord(request: Request): Promise<Response> {
    let raw: unknown;
    try {
      raw = await readJsonBounded(request, 4096);
    } catch {
      return Response.json({ error: "Invalid update record" }, { status: 400 });
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return Response.json({ error: "Invalid update record" }, { status: 400 });
    }
    const rec = raw as Partial<PanelUpdateRecord>;
    if (
      !["updated", "already_latest", "failed"].includes(String(rec.status)) ||
      !["cron", "manual"].includes(String(rec.trigger)) ||
      !["self-update", "github-actions"].includes(String(rec.mode)) ||
      typeof rec.from_version !== "string" ||
      typeof rec.ts !== "number" ||
      !Number.isFinite(rec.ts)
    ) {
      return Response.json({ error: "Malformed update record" }, { status: 400 });
    }
    const normalized: PanelUpdateRecord = {
      status: rec.status as PanelUpdateRecord["status"],
      trigger: rec.trigger as PanelUpdateRecord["trigger"],
      mode: rec.mode as PanelUpdateRecord["mode"],
      from_version: rec.from_version.slice(0, 32),
      to_version: typeof rec.to_version === "string" ? rec.to_version.slice(0, 32) : null,
      ts: Math.floor(rec.ts),
      error: typeof rec.error === "string" ? rec.error.slice(0, 240) : null,
    };
    this.ctx.storage.sql.exec(
      `INSERT INTO meta (key, value) VALUES ('last_panel_update', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      JSON.stringify(normalized)
    );
    return Response.json({ ok: true });
  }

  private handleDeleteNode(id: string): Response {
    if (!id || !isValidNodeId(id)) {
      return Response.json({ error: "Invalid node id" }, { status: 400 });
    }

    this.ctx.storage.sql.exec("DELETE FROM nodes WHERE id = ?", id);
    this.ctx.storage.sql.exec("DELETE FROM history_buckets WHERE node_id = ?", id);
    this.history.delete(id);
    this.minuteAccum.delete(id);
    this.broadcast({ type: "remove", id });
    return Response.json({ ok: true, id });
  }

  private handleWebSocketUpgrade(request: Request): Response {
    const upgradeHeader = request.headers.get("Upgrade");
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== "websocket") {
      return new Response("Expected Upgrade: websocket", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);

    const snapshot = this.buildSnapshot();
    try {
      server.send(JSON.stringify(snapshot));
    } catch {
      try {
        server.close(1011, "snapshot failed");
      } catch {
        // Ignore
      }
    }

    const headers = new Headers();
    const protoHeader = request.headers.get("Sec-WebSocket-Protocol");
    if (protoHeader) {
      const requested = protoHeader.split(",").map((s) => s.trim());
      if (requested.includes("pulse-v1")) {
        headers.set("Sec-WebSocket-Protocol", "pulse-v1");
      }
    }

    return new Response(null, {
      status: 101,
      webSocket: client,
      headers,
    });
  }

  private buildSnapshot(): Extract<ServerMessage, { type: "snapshot" }> {
    const rows = this.ctx.storage.sql
      .exec<NodeRow>(
        "SELECT id, name, grp, os, arch, cores, last_seen, latest_json, history_json FROM nodes ORDER BY grp ASC, name ASC"
      )
      .toArray();

    const nodes: NodeState[] = [];
    const historyObj: Record<string, HistoryPoint[]> = {};

    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.latest_json) as NodeState;
        parsed.last_seen = row.last_seen;
        nodes.push(parsed);

        let series = this.history.get(row.id);
        if (!series || series.length === 0) {
          series = parseHistoryJson(row.history_json);
          if (series.length === 0) {
            const memPct =
              parsed.mem.total > 0
                ? Number(((parsed.mem.used / parsed.mem.total) * 100).toFixed(2))
                : 0;
            const fallbackPings = buildPingsMap(parsed.pings);
            series = [
              {
                ts: row.last_seen,
                cpu: parsed.cpu.usage,
                mem_pct: memPct,
                rx_rate: parsed.net.rx_rate,
                tx_rate: parsed.net.tx_rate,
                ...(fallbackPings ? { pings: fallbackPings } : {}),
              },
            ];
          }
          this.history.set(row.id, series);
        }
        historyObj[row.id] = series;
      } catch {
        // Ignore corrupted row
      }
    }

    return {
      type: "snapshot",
      nodes,
      history: historyObj,
      panel_version: PANEL_VERSION,
      probe_update_epoch: this.getProbeUpdateEpoch(),
    };
  }

  private broadcast(message: ServerMessage): void {
    const encoded = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(encoded);
      } catch {
        try {
          ws.close(1011, "send failed");
        } catch {
          // Already closed
        }
      }
    }
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    if (typeof message !== "string") return;
    const trimmed = message.trim();
    if (trimmed === "ping") {
      try {
        ws.send(JSON.stringify({ type: "pong", ts: Date.now() }));
      } catch {
        // Socket closed
      }
    }
  }

  webSocketClose(
    ws: WebSocket,
    code: number,
    _reason: string,
    _wasClean: boolean
  ): void {
    try {
      ws.close(code, "closed");
    } catch {
      // Already closed
    }
  }

  webSocketError(ws: WebSocket, _error: unknown): void {
    try {
      ws.close(1011, "socket error");
    } catch {
      // Already closed
    }
  }
}
