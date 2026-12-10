import type { MonitorHub } from "./hub";

export interface Env {
  MONITOR_HUB: DurableObjectNamespace<MonitorHub>;
  ASSETS: Fetcher;
  INGEST_TOKEN: string;
  VIEW_TOKEN?: string;
  UPDATE_REPO?: string;
  GITHUB_DEPLOY_TOKEN?: string;
  GITHUB_DEPLOY_REPO?: string;
  GITHUB_DEPLOY_WORKFLOW?: string;
  GITHUB_DEPLOY_REF?: string;
  CF_API_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  CF_WORKER_NAME?: string;
  PANEL_AUTO_UPDATE?: string;
}

export interface PanelUpdateRecord {
  status: "updated" | "already_latest" | "failed";
  trigger: "cron" | "manual";
  mode: "self-update" | "github-actions";
  from_version: string;
  to_version: string | null;
  ts: number;
  error: string | null;
}

export interface CpuMetrics {
  usage: number;
  cores: number;
  load: [number, number, number];
}

export interface MemMetrics {
  total: number;
  used: number;
  swap_total: number;
  swap_used: number;
}

export interface DiskMetrics {
  total: number;
  used: number;
}

export interface NetMetrics {
  rx_rate: number;
  tx_rate: number;
  rx_total: number;
  tx_total: number;
}

export interface TcpMetrics {
  inuse: number;
}

export interface PingMetric {
  name: string;
  target: string;
  rtt_ms: number | null;
  loss: number;
}

export interface ProbePayload {
  id: string;
  name: string;
  group: string;
  ts: number;
  uptime: number;
  os: string;
  arch: string;
  version?: string;
  cpu: CpuMetrics;
  mem: MemMetrics;
  disk: DiskMetrics;
  net: NetMetrics;
  tcp: TcpMetrics;
  pings?: PingMetric[];
}

export interface NodeState extends ProbePayload {
  last_seen: number;
}

export interface HistoryPoint {
  ts: number;
  cpu: number;
  mem_pct: number;
  rx_rate: number;
  tx_rate: number;
  pings?: Record<string, number | null>;
  cpu_max?: number;
  mem_max?: number;
  rx_max?: number;
  tx_max?: number;
  pings_max?: Record<string, number | null>;
}

export type HistoryRange = "5m" | "1h" | "6h" | "24h";

export const VALID_HISTORY_RANGES: readonly HistoryRange[] = ["5m", "1h", "6h", "24h"];

export interface HistoryPeaks {
  cpu: number;
  mem_pct: number;
  rx_rate: number;
  tx_rate: number;
  ping: { name: string; rtt_ms: number } | null;
}

export interface NodeHistoryResponse {
  id: string;
  range: HistoryRange;
  points: HistoryPoint[];
  peaks: HistoryPeaks;
  window_ms: number;
  resolution_ms: number;
  coverage_ms: number;
}

export type ServerMessage =
  | {
      type: "snapshot";
      nodes: NodeState[];
      history: Record<string, HistoryPoint[]>;
      panel_version?: string;
      probe_update_epoch?: number;
    }
  | {
      type: "update";
      node: NodeState;
      point: HistoryPoint;
    }
  | {
      type: "remove";
      id: string;
    }
  | {
      type: "pong";
      ts: number;
    };

const NODE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MAX_TOKEN_LEN = 512;
const textEncoder = new TextEncoder();

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isFiniteNonNeg(v: unknown): v is number {
  return (
    typeof v === "number" &&
    Number.isFinite(v) &&
    v >= 0 &&
    v <= Number.MAX_SAFE_INTEGER
  );
}

function clampStr(v: unknown, fallback: string, maxLen: number): string {
  if (typeof v !== "string") return fallback;
  const trimmed = v.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

export function isValidNodeId(id: string): boolean {
  return NODE_ID_RE.test(id);
}

/**
 * Constant-time token comparison bounded by expected length and capped at MAX_TOKEN_LEN.
 */
export function timingSafeEqual(input: string, expected: string): boolean {
  if (!expected || input.length > MAX_TOKEN_LEN || expected.length > MAX_TOKEN_LEN) {
    return false;
  }
  const bytesInput = textEncoder.encode(input);
  const bytesExpected = textEncoder.encode(expected);
  let diff = bytesInput.length ^ bytesExpected.length;
  for (let i = 0; i < bytesExpected.length; i++) {
    const bi = i < bytesInput.length ? bytesInput[i] : 0;
    diff |= bi ^ bytesExpected[i];
  }
  return diff === 0;
}

/**
 * Validate and normalize an incoming probe telemetry payload.
 * Returns null if required fields are missing or contain invalid/non-finite numbers.
 */
export function validateProbePayload(raw: unknown): ProbePayload | null {
  if (!isRecord(raw)) return null;

  if (typeof raw.id !== "string") return null;
  const id = raw.id.trim();
  if (!isValidNodeId(id)) return null;

  if (!isFiniteNonNeg(raw.ts) || !isFiniteNonNeg(raw.uptime)) return null;

  if (!isRecord(raw.cpu) || !isRecord(raw.mem) || !isRecord(raw.disk) || !isRecord(raw.net)) {
    return null;
  }

  const cpu = raw.cpu;
  if (
    typeof cpu.usage !== "number" ||
    !Number.isFinite(cpu.usage) ||
    !isFiniteNonNeg(cpu.cores) ||
    !Array.isArray(cpu.load) ||
    cpu.load.length !== 3 ||
    !isFiniteNonNeg(cpu.load[0]) ||
    !isFiniteNonNeg(cpu.load[1]) ||
    !isFiniteNonNeg(cpu.load[2])
  ) {
    return null;
  }

  const mem = raw.mem;
  if (
    !isFiniteNonNeg(mem.total) ||
    !isFiniteNonNeg(mem.used) ||
    !isFiniteNonNeg(mem.swap_total) ||
    !isFiniteNonNeg(mem.swap_used)
  ) {
    return null;
  }

  const disk = raw.disk;
  if (!isFiniteNonNeg(disk.total) || !isFiniteNonNeg(disk.used)) {
    return null;
  }

  const net = raw.net;
  if (
    !isFiniteNonNeg(net.rx_rate) ||
    !isFiniteNonNeg(net.tx_rate) ||
    !isFiniteNonNeg(net.rx_total) ||
    !isFiniteNonNeg(net.tx_total)
  ) {
    return null;
  }

  let tcpInuse = 0;
  if (raw.tcp !== undefined) {
    if (!isRecord(raw.tcp) || !isFiniteNonNeg(raw.tcp.inuse)) {
      return null;
    }
    tcpInuse = Math.floor(raw.tcp.inuse);
  }

  let pings: PingMetric[] | undefined;
  if (raw.pings !== undefined) {
    if (!Array.isArray(raw.pings) || raw.pings.length > 16) {
      return null;
    }
    const seenNames = new Set<string>();
    const validated: PingMetric[] = [];
    for (const item of raw.pings) {
      if (!isRecord(item)) return null;
      const pingName = clampStr(item.name, "", 24);
      if (!pingName) return null;
      const target = clampStr(item.target, pingName, 64);

      let rttMs: number | null;
      if (item.rtt_ms === null) {
        rttMs = null;
      } else if (
        typeof item.rtt_ms === "number" &&
        Number.isFinite(item.rtt_ms) &&
        item.rtt_ms >= 0 &&
        item.rtt_ms <= 30000
      ) {
        rttMs = Number(item.rtt_ms.toFixed(2));
      } else {
        return null;
      }

      let loss = 0;
      if (item.loss !== undefined) {
        if (
          typeof item.loss !== "number" ||
          !Number.isFinite(item.loss) ||
          item.loss < 0 ||
          item.loss > 100
        ) {
          return null;
        }
        loss = Number(item.loss.toFixed(1));
      }

      if (seenNames.has(pingName)) {
        continue;
      }
      seenNames.add(pingName);
      if (validated.length < 6) {
        validated.push({
          name: pingName,
          target,
          rtt_ms: rttMs,
          loss,
        });
      }
    }
    if (validated.length > 0) {
      pings = validated;
    }
  }

  const clampedUsage = Math.min(100, Math.max(0, Number(cpu.usage.toFixed(2))));
  const clampedCores = Math.min(4096, Math.max(1, Math.floor(cpu.cores)));

  const memTotal = Math.floor(mem.total);
  const memUsed = Math.min(Math.floor(mem.used), memTotal);
  const swapTotal = Math.floor(mem.swap_total);
  const swapUsed = Math.min(Math.floor(mem.swap_used), swapTotal);
  const diskTotal = Math.floor(disk.total);
  const diskUsed = Math.min(Math.floor(disk.used), diskTotal);

  const version = clampStr(raw.version, "", 32);

  return {
    id,
    name: clampStr(raw.name, id, 64),
    group: clampStr(raw.group, "default", 32),
    ts: Math.floor(raw.ts),
    uptime: Math.floor(raw.uptime),
    os: clampStr(raw.os, "Linux", 64),
    arch: clampStr(raw.arch, "unknown", 24),
    ...(version ? { version } : {}),
    cpu: {
      usage: clampedUsage,
      cores: clampedCores,
      load: [
        Number(cpu.load[0].toFixed(2)),
        Number(cpu.load[1].toFixed(2)),
        Number(cpu.load[2].toFixed(2)),
      ],
    },
    mem: {
      total: memTotal,
      used: memUsed,
      swap_total: swapTotal,
      swap_used: swapUsed,
    },
    disk: {
      total: diskTotal,
      used: diskUsed,
    },
    net: {
      rx_rate: Math.floor(net.rx_rate),
      tx_rate: Math.floor(net.tx_rate),
      rx_total: Math.floor(net.rx_total),
      tx_total: Math.floor(net.tx_total),
    },
    tcp: {
      inuse: tcpInuse,
    },
    ...(pings ? { pings } : {}),
  };
}

export function parseHistoryRange(raw: string | null | undefined): HistoryRange | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  return (VALID_HISTORY_RANGES as readonly string[]).includes(trimmed)
    ? (trimmed as HistoryRange)
    : null;
}

function finiteNonNegOrZero(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
}

/**
 * Compute true peaks across a history series, preferring preserved bucket maximums (`*_max`) when present.
 */
export function computeHistoryPeaks(points: HistoryPoint[]): HistoryPeaks {
  let cpu = 0;
  let memPct = 0;
  let rxRate = 0;
  let txRate = 0;
  let bestPing: { name: string; rtt_ms: number } | null = null;

  for (const pt of points) {
    if (!pt || typeof pt !== "object") continue;
    const ptCpu = finiteNonNegOrZero(pt.cpu_max ?? pt.cpu);
    const ptMem = finiteNonNegOrZero(pt.mem_max ?? pt.mem_pct);
    const ptRx = finiteNonNegOrZero(pt.rx_max ?? pt.rx_rate);
    const ptTx = finiteNonNegOrZero(pt.tx_max ?? pt.tx_rate);
    if (ptCpu > cpu) cpu = ptCpu;
    if (ptMem > memPct) memPct = ptMem;
    if (ptRx > rxRate) rxRate = ptRx;
    if (ptTx > txRate) txRate = ptTx;

    const pingSource = pt.pings_max ?? pt.pings;
    if (pingSource && typeof pingSource === "object") {
      for (const [name, rawRtt] of Object.entries(pingSource)) {
        if (
          typeof rawRtt === "number" &&
          Number.isFinite(rawRtt) &&
          rawRtt >= 0 &&
          rawRtt <= 30000
        ) {
          if (!bestPing || rawRtt > bestPing.rtt_ms) {
            bestPing = { name, rtt_ms: Number(rawRtt.toFixed(2)) };
          }
        }
      }
    }
  }

  return {
    cpu: Number(cpu.toFixed(2)),
    mem_pct: Number(memPct.toFixed(2)),
    rx_rate: Math.round(rxRate),
    tx_rate: Math.round(txRate),
    ping: bestPing,
  };
}

interface BucketAggregate {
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

/**
 * Downsample history points into fixed time buckets while preserving true intra-bucket peaks.
 */
export function downsampleHistoryPoints(
  points: HistoryPoint[],
  bucketMs: number
): HistoryPoint[] {
  if (!Array.isArray(points) || points.length === 0) return [];
  const stepMs = Math.max(1, Math.floor(bucketMs));
  const sorted = points
    .filter((pt) => pt && typeof pt.ts === "number" && Number.isFinite(pt.ts) && pt.ts >= 0)
    .slice()
    .sort((a, b) => a.ts - b.ts);

  const buckets = new Map<number, BucketAggregate>();
  for (const pt of sorted) {
    const bucketTs = Math.floor(pt.ts / stepMs) * stepMs;
    let agg = buckets.get(bucketTs);
    if (!agg) {
      agg = {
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
      buckets.set(bucketTs, agg);
    }

    const cpu = finiteNonNegOrZero(pt.cpu);
    const mem = finiteNonNegOrZero(pt.mem_pct);
    const rx = finiteNonNegOrZero(pt.rx_rate);
    const tx = finiteNonNegOrZero(pt.tx_rate);
    const cpuPeak = finiteNonNegOrZero(pt.cpu_max ?? pt.cpu);
    const memPeak = finiteNonNegOrZero(pt.mem_max ?? pt.mem_pct);
    const rxPeak = finiteNonNegOrZero(pt.rx_max ?? pt.rx_rate);
    const txPeak = finiteNonNegOrZero(pt.tx_max ?? pt.tx_rate);

    agg.count += 1;
    agg.cpuSum += cpu;
    agg.memSum += mem;
    agg.rxSum += rx;
    agg.txSum += tx;
    if (cpuPeak > agg.cpuMax) agg.cpuMax = cpuPeak;
    if (memPeak > agg.memMax) agg.memMax = memPeak;
    if (rxPeak > agg.rxMax) agg.rxMax = rxPeak;
    if (txPeak > agg.txMax) agg.txMax = txPeak;

    const avgPings = pt.pings;
    const peakPings = pt.pings_max;
    if (avgPings || peakPings) {
      const targetNames = new Set<string>([
        ...(avgPings ? Object.keys(avgPings) : []),
        ...(peakPings ? Object.keys(peakPings) : []),
      ]);
      for (const name of targetNames) {
        let entry = agg.pings.get(name);
        if (!entry) {
          entry = { sum: 0, count: 0, max: -1, seenNull: false };
          agg.pings.set(name, entry);
        }
        const valAvg = avgPings ? avgPings[name] : undefined;
        const valPeak = peakPings ? peakPings[name] : undefined;
        if (typeof valAvg === "number" && Number.isFinite(valAvg) && valAvg >= 0) {
          entry.sum += valAvg;
          entry.count += 1;
          const peakCandidate =
            typeof valPeak === "number" && Number.isFinite(valPeak) && valPeak >= 0
              ? valPeak
              : valAvg;
          if (peakCandidate > entry.max) entry.max = peakCandidate;
        } else if (valAvg === null) {
          entry.seenNull = true;
          if (typeof valPeak === "number" && Number.isFinite(valPeak) && valPeak >= 0) {
            if (valPeak > entry.max) entry.max = valPeak;
          }
        } else if (typeof valPeak === "number" && Number.isFinite(valPeak) && valPeak >= 0) {
          entry.sum += valPeak;
          entry.count += 1;
          if (valPeak > entry.max) entry.max = valPeak;
        }
      }
    }
  }

  const result: HistoryPoint[] = [];
  const orderedKeys = Array.from(buckets.keys()).sort((a, b) => a - b);
  for (const bucketTs of orderedKeys) {
    const agg = buckets.get(bucketTs)!;
    const n = Math.max(1, agg.count);
    let pingsOut: Record<string, number | null> | undefined;
    let pingsMaxOut: Record<string, number | null> | undefined;

    if (agg.pings.size > 0) {
      const avgMap: Record<string, number | null> = {};
      const maxMap: Record<string, number | null> = {};
      let hasAvg = false;
      let hasMax = false;
      for (const [name, p] of agg.pings.entries()) {
        if (p.count > 0) {
          avgMap[name] = Number((p.sum / p.count).toFixed(2));
          maxMap[name] = Number((p.max >= 0 ? p.max : p.sum / p.count).toFixed(2));
          hasAvg = true;
          hasMax = true;
        } else if (p.seenNull) {
          avgMap[name] = null;
          maxMap[name] = p.max >= 0 ? Number(p.max.toFixed(2)) : null;
          hasAvg = true;
          hasMax = true;
        }
      }
      if (hasAvg) pingsOut = avgMap;
      if (hasMax) pingsMaxOut = maxMap;
    }

    result.push({
      ts: bucketTs,
      cpu: Number((agg.cpuSum / n).toFixed(2)),
      mem_pct: Number((agg.memSum / n).toFixed(2)),
      rx_rate: Math.round(agg.rxSum / n),
      tx_rate: Math.round(agg.txSum / n),
      cpu_max: Number(agg.cpuMax.toFixed(2)),
      mem_max: Number(agg.memMax.toFixed(2)),
      rx_max: Math.round(agg.rxMax),
      tx_max: Math.round(agg.txMax),
      ...(pingsOut ? { pings: pingsOut } : {}),
      ...(pingsMaxOut ? { pings_max: pingsMaxOut } : {}),
    });
  }

  return result;
}

/**
 * Merge persisted 1-minute rollup buckets with live 5s points, keeping everything at or above `cutoffTs`.
 */
export function mergeHistoryBuckets(
  persisted: HistoryPoint[],
  livePoints: HistoryPoint[],
  cutoffTs: number,
  minuteMs = 60_000
): HistoryPoint[] {
  const stepMs = Math.max(1, Math.floor(minuteMs));
  const alignedCutoff = Math.floor(cutoffTs / stepMs) * stepMs;
  const byBucket = new Map<number, HistoryPoint>();

  for (const pt of persisted) {
    if (!pt || typeof pt.ts !== "number" || !Number.isFinite(pt.ts)) continue;
    const bucketTs = Math.floor(pt.ts / stepMs) * stepMs;
    if (bucketTs < alignedCutoff) continue;
    byBucket.set(bucketTs, { ...pt, ts: bucketTs });
  }

  const liveBuckets = downsampleHistoryPoints(livePoints, stepMs);
  for (const lb of liveBuckets) {
    if (lb.ts < alignedCutoff) continue;
    if (!byBucket.has(lb.ts)) {
      byBucket.set(lb.ts, lb);
    }
  }

  return Array.from(byBucket.values()).sort((a, b) => a.ts - b.ts);
}
