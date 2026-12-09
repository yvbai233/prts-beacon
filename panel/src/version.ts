export const PANEL_VERSION = "1.2.0";
export const DEFAULT_UPDATE_REPO = "yvbai233/prts-beacon";
const UPDATE_CACHE_TTL_MS = 30 * 60 * 1000;
const ERROR_CACHE_TTL_MS = 60 * 1000;

export interface ReleaseCheckResult {
  panel_version: string;
  latest_version: string | null;
  update_available: boolean;
  repo: string;
  release_url: string;
  checked_at: number;
  error: string | null;
}

interface CacheEntry {
  result: ReleaseCheckResult;
  ttlMs: number;
}

const releaseCache = new Map<string, CacheEntry>();

export function isValidRepoSlug(repo: string): boolean {
  const trimmed = repo.trim();
  const parts = trimmed.split("/");
  if (parts.length !== 2) return false;
  const segRe = /^[A-Za-z0-9._-]{1,100}$/;
  return parts.every((seg) => seg !== "." && seg !== ".." && segRe.test(seg));
}

export function parseSemver(raw: string): [number, number, number] | null {
  const cleaned = raw.trim().replace(/^[vV]/, "");
  if (!cleaned) return null;
  const parts = cleaned.split(".");
  if (parts.length !== 3) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isSafeInteger(n)) return null;
    nums.push(n);
  }
  return [nums[0], nums[1], nums[2]];
}

export function isNewerVersion(current: string, candidate: string): boolean {
  const cur = parseSemver(current);
  const cand = parseSemver(candidate);
  if (!cur || !cand) return false;
  for (let i = 0; i < 3; i++) {
    if (cand[i] > cur[i]) return true;
    if (cand[i] < cur[i]) return false;
  }
  return false;
}

export function extractReleaseTagFromLocation(location: string): string | null {
  const marker = "/releases/tag/";
  const idx = location.indexOf(marker);
  if (idx < 0) return null;
  const rest = location.slice(idx + marker.length);
  const stopMatch = /[/?#]/.exec(rest);
  const tag = (stopMatch ? rest.slice(0, stopMatch.index) : rest).trim();
  return tag.length > 0 ? tag : null;
}

/**
 * Resolve latest GitHub release tag via unauthenticated `/releases/latest` 302 redirect,
 * cached in module memory for 30 minutes to keep upstream requests minimal.
 */
export async function fetchLatestReleaseInfo(
  repoInput?: string,
  forceRefresh = false
): Promise<ReleaseCheckResult> {
  const repo =
    repoInput && isValidRepoSlug(repoInput.trim())
      ? repoInput.trim()
      : DEFAULT_UPDATE_REPO;
  const now = Date.now();
  const cached = releaseCache.get(repo);

  if (!forceRefresh && cached && now - cached.result.checked_at < cached.ttlMs) {
    return cached.result;
  }

  const latestEndpoint = `https://github.com/${repo}/releases/latest`;
  let latestVersion: string | null = null;
  let releaseUrl = latestEndpoint;
  let error: string | null = null;

  try {
    const res = await fetch(latestEndpoint, {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": `prts-beacon-panel/${PANEL_VERSION}`,
      },
      signal: AbortSignal.timeout(5000),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("Location") || "";
      const tag = extractReleaseTagFromLocation(location);
      if (tag) {
        const parsed = parseSemver(tag);
        if (parsed) {
          latestVersion = tag.replace(/^[vV]/, "");
          releaseUrl = `https://github.com/${repo}/releases/tag/${encodeURIComponent(tag)}`;
        } else {
          error = `Unsupported non-semver release tag: ${tag}`;
        }
      } else {
        error = "Release tag missing from redirect Location header";
      }
    } else {
      error = `GitHub returned HTTP ${res.status}`;
    }
  } catch (err) {
    error = err instanceof Error ? err.message : "Failed to reach GitHub releases";
  }

  const result: ReleaseCheckResult = {
    panel_version: PANEL_VERSION,
    latest_version: latestVersion,
    update_available: latestVersion ? isNewerVersion(PANEL_VERSION, latestVersion) : false,
    repo,
    release_url: releaseUrl,
    checked_at: now,
    error,
  };

  releaseCache.set(repo, {
    result,
    ttlMs: error ? ERROR_CACHE_TTL_MS : UPDATE_CACHE_TTL_MS,
  });

  return result;
}
