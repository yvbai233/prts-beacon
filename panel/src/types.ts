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

export const VALID_THEMES = ["prts", "daylight"] as const;
export type UiTheme = (typeof VALID_THEMES)[number];
export const DEFAULT_THEME: UiTheme = "prts";
export const THEME_META_COLORS: Record<UiTheme, string> = {
  prts: "#111215",
  daylight: "#E4E9EF",
};

export function isValidTheme(value: unknown): value is UiTheme {
  return typeof value === "string" && (VALID_THEMES as readonly string[]).includes(value);
}

export function normalizeTheme(value: unknown): UiTheme {
  return isValidTheme(value) ? value : DEFAULT_THEME;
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
}

export type ServerMessage =
  | {
      type: "snapshot";
      nodes: NodeState[];
      history: Record<string, HistoryPoint[]>;
      panel_version?: string;
      probe_update_epoch?: number;
      theme?: UiTheme;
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
      type: "theme";
      theme: UiTheme;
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
