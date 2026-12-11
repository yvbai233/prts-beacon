import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import {
  computeHistoryPeaks,
  downsampleHistoryPoints,
  isValidNodeId,
  mergeHistoryBuckets,
  parseHistoryRange,
  timingSafeEqual,
  validateProbePayload,
} from "../src/types.ts";
import {
  extractReleaseTagFromLocation,
  isNewerVersion,
  isValidRepoSlug,
  parseSemver,
} from "../src/version.ts";
import { blake3Hex, cloudflareAssetHash } from "../scripts/blake3.mjs";
import {
  buildWorkerMetadata,
  isCronAutoUpdateEnabled,
  isSelfUpdateConfigured,
  isSingleAssetUploadJwt,
  parseSha256Sums,
  performWorkerSelfUpdate,
  resolveWorkerName,
  sha256Hex,
  validatePanelBundle,
} from "../src/self-update.ts";

function makeValidPayload(overrides = {}) {
  return {
    id: "node-1",
    name: "Tokyo Edge 01",
    group: "ap-east",
    ts: 1733640000,
    uptime: 86400,
    os: "Alpine Linux v3.21",
    arch: "x86_64",
    cpu: { usage: 12.4, cores: 4, load: [0.21, 0.18, 0.15] },
    mem: { total: 8589934592, used: 2147483648, swap_total: 0, swap_used: 0 },
    disk: { total: 42949672960, used: 10737418240 },
    net: { rx_rate: 12040, tx_rate: 8420, rx_total: 104857600, tx_total: 52428800 },
    tcp: { inuse: 24 },
    ...overrides,
  };
}

test("timingSafeEqual handles equal, unequal, different-length, empty expected, and >512 char inputs", () => {
  assert.equal(timingSafeEqual("secret-token-123", "secret-token-123"), true);
  assert.equal(timingSafeEqual("secret-token-123", "secret-token-124"), false);
  assert.equal(timingSafeEqual("short", "much-longer-token"), false);
  assert.equal(timingSafeEqual("much-longer-token", "short"), false);
  assert.equal(timingSafeEqual("", ""), false);
  assert.equal(timingSafeEqual("a", ""), false);
  assert.equal(timingSafeEqual("", "a"), false);
  const longToken = "x".repeat(513);
  assert.equal(timingSafeEqual(longToken, longToken), false);
  assert.equal(timingSafeEqual("a".repeat(513), "a"), false);
});

test("isValidNodeId blocks path traversal segments and leading punctuation", () => {
  assert.equal(isValidNodeId("node-1"), true);
  assert.equal(isValidNodeId("10.0.0.1"), true);
  assert.equal(isValidNodeId("."), false);
  assert.equal(isValidNodeId(".."), false);
  assert.equal(isValidNodeId("-leading"), false);
  assert.equal(isValidNodeId("_leading"), false);
  assert.equal(isValidNodeId(".hidden"), false);
  assert.equal(isValidNodeId("bad/id"), false);
  assert.equal(isValidNodeId("a".repeat(65)), false);
});

test("validateProbePayload accepts valid payload", () => {
  const result = validateProbePayload(makeValidPayload());
  assert.ok(result);
  assert.equal(result.id, "node-1");
  assert.equal(result.name, "Tokyo Edge 01");
  assert.equal(result.group, "ap-east");
  assert.equal(result.cpu.usage, 12.4);
  assert.equal(result.cpu.cores, 4);
  assert.deepEqual(result.cpu.load, [0.21, 0.18, 0.15]);
  assert.equal(result.tcp.inuse, 24);
});

test("validateProbePayload clamps CPU usage, used<=total bounds, and optional defaults", () => {
  const result = validateProbePayload(
    makeValidPayload({
      name: "  ",
      group: "",
      os: undefined,
      arch: undefined,
      cpu: { usage: 142.876, cores: 0, load: [1, 2, 3] },
      mem: { total: 1000, used: 5000, swap_total: 200, swap_used: 900 },
      disk: { total: 500, used: 800 },
    })
  );
  assert.ok(result);
  assert.equal(result.name, "node-1");
  assert.equal(result.group, "default");
  assert.equal(result.os, "Linux");
  assert.equal(result.arch, "unknown");
  assert.equal(result.cpu.usage, 100);
  assert.equal(result.cpu.cores, 1);
  assert.equal(result.mem.used, 1000);
  assert.equal(result.mem.swap_used, 200);
  assert.equal(result.disk.used, 500);
});

test("validateProbePayload rejects invalid id, missing blocks, NaN/negative, and >MAX_SAFE_INTEGER", () => {
  assert.equal(validateProbePayload(null), null);
  assert.equal(validateProbePayload(makeValidPayload({ id: "" })), null);
  assert.equal(validateProbePayload(makeValidPayload({ id: "." })), null);
  assert.equal(validateProbePayload(makeValidPayload({ id: ".." })), null);
  assert.equal(validateProbePayload(makeValidPayload({ id: "-leading" })), null);
  assert.equal(validateProbePayload(makeValidPayload({ id: "bad/id" })), null);
  assert.equal(validateProbePayload(makeValidPayload({ uptime: -1 })), null);
  assert.equal(
    validateProbePayload(makeValidPayload({ ts: Number.MAX_SAFE_INTEGER + 1 })),
    null
  );
  assert.equal(
    validateProbePayload(
      makeValidPayload({ cpu: { usage: Number.NaN, cores: 2, load: [0, 0, 0] } })
    ),
    null
  );
  assert.equal(
    validateProbePayload(
      makeValidPayload({ mem: { total: -10, used: 0, swap_total: 0, swap_used: 0 } })
    ),
    null
  );
  const missingNet = makeValidPayload();
  delete missingNet.net;
  assert.equal(validateProbePayload(missingNet), null);
});

test("validateProbePayload handles optional pings with timeouts, deduplication, and 6-target cap", () => {
  const withoutPings = validateProbePayload(makeValidPayload());
  assert.ok(withoutPings);
  assert.equal(withoutPings.pings, undefined);

  const emptyPings = validateProbePayload(makeValidPayload({ pings: [] }));
  assert.ok(emptyPings);
  assert.equal(emptyPings.pings, undefined);

  const withPings = validateProbePayload(
    makeValidPayload({
      pings: [
        { name: "CF", target: "1.1.1.1:443", rtt_ms: 12.345, loss: 0 },
        { name: "CF", target: "1.1.1.1:80", rtt_ms: 99, loss: 5 },
        { name: "AliDNS", target: "223.5.5.5:443", rtt_ms: null, loss: 25.04 },
        { name: "T3", target: "t3:443", rtt_ms: 30, loss: 0 },
        { name: "T4", target: "t4:443", rtt_ms: 40, loss: 0 },
        { name: "T5", target: "t5:443", rtt_ms: 50, loss: 0 },
        { name: "T6", target: "t6:443", rtt_ms: 60, loss: 0 },
        { name: "T7", target: "t7:443", rtt_ms: 70, loss: 0 },
      ],
    })
  );
  assert.ok(withPings);
  assert.ok(Array.isArray(withPings.pings));
  assert.equal(withPings.pings.length, 6);
  assert.deepEqual(withPings.pings[0], {
    name: "CF",
    target: "1.1.1.1:443",
    rtt_ms: 12.35,
    loss: 0,
  });
  assert.deepEqual(withPings.pings[1], {
    name: "AliDNS",
    target: "223.5.5.5:443",
    rtt_ms: null,
    loss: 25,
  });
  assert.equal(withPings.pings[5].name, "T6");
});

test("validateProbePayload rejects malformed pings entries", () => {
  assert.equal(validateProbePayload(makeValidPayload({ pings: "not-an-array" })), null);
  assert.equal(
    validateProbePayload(
      makeValidPayload({ pings: [{ name: "  ", target: "1.1.1.1:443", rtt_ms: 10, loss: 0 }] })
    ),
    null
  );
  assert.equal(
    validateProbePayload(
      makeValidPayload({ pings: [{ name: "CF", target: "1.1.1.1:443", rtt_ms: -1, loss: 0 }] })
    ),
    null
  );
  assert.equal(
    validateProbePayload(
      makeValidPayload({ pings: [{ name: "CF", target: "1.1.1.1:443", rtt_ms: 30001, loss: 0 }] })
    ),
    null
  );
  assert.equal(
    validateProbePayload(
      makeValidPayload({ pings: [{ name: "CF", target: "1.1.1.1:443", rtt_ms: 10, loss: 101 }] })
    ),
    null
  );
  const tooMany = Array.from({ length: 17 }, (_, i) => ({
    name: `T${i}`,
    target: `10.0.0.${i}:443`,
    rtt_ms: 10,
    loss: 0,
  }));
  assert.equal(validateProbePayload(makeValidPayload({ pings: tooMany })), null);
});

test("validateProbePayload normalizes optional version field", () => {
  const withVer = validateProbePayload(makeValidPayload({ version: "  1.1.0  " }));
  assert.ok(withVer);
  assert.equal(withVer.version, "1.1.0");

  const emptyVer = validateProbePayload(makeValidPayload({ version: "   " }));
  assert.ok(emptyVer);
  assert.equal(emptyVer.version, undefined);

  const longVer = validateProbePayload(makeValidPayload({ version: "v" + "9".repeat(40) }));
  assert.ok(longVer);
  assert.equal(longVer.version?.length, 32);
});

test("version helpers validate semver, repo slugs, and GitHub release tags", () => {
  assert.deepEqual(parseSemver("1.1.0"), [1, 1, 0]);
  assert.deepEqual(parseSemver("v2.3.4"), [2, 3, 4]);
  assert.equal(parseSemver("v1.0.0-rc1"), null);
  assert.equal(parseSemver("1.0"), null);

  assert.equal(isNewerVersion("1.0.0", "1.1.0"), true);
  assert.equal(isNewerVersion("1.1.0", "1.1.0"), false);
  assert.equal(isNewerVersion("1.2.0", "1.1.9"), false);
  assert.equal(isNewerVersion("1.0.0", "1.2.0-beta"), false);

  assert.equal(isValidRepoSlug("yvbai233/prts-beacon"), true);
  assert.equal(isValidRepoSlug("yvbai233"), false);
  assert.equal(isValidRepoSlug("../evil"), false);
  assert.equal(isValidRepoSlug("a/b/c"), false);

  assert.equal(
    extractReleaseTagFromLocation("https://github.com/yvbai233/prts-beacon/releases/tag/v1.1.0"),
    "v1.1.0"
  );
  assert.equal(
    extractReleaseTagFromLocation("/yvbai233/prts-beacon/releases/tag/v1.2.3?foo=1"),
    "v1.2.3"
  );
  assert.equal(extractReleaseTagFromLocation("https://github.com/yvbai233/prts-beacon"), null);
});

function encodeFakeJwt(payloadObj) {
  const b64url = (obj) =>
    Buffer.from(JSON.stringify(obj), "utf8")
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  return `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url(payloadObj)}.sig`;
}

function makeTestBundle(overrides = {}) {
  const html = "<!doctype html><html></html>";
  const css = "body{}";
  const js = "console.log('1.2.0');";
  const files = {
    "/index.html": { bytes: Buffer.from(html, "utf8"), ext: "html", ct: "text/html; charset=utf-8" },
    "/styles.css": { bytes: Buffer.from(css, "utf8"), ext: "css", ct: "text/css; charset=utf-8" },
    "/app.js": { bytes: Buffer.from(js, "utf8"), ext: "js", ct: "text/javascript; charset=utf-8" },
  };
  const manifest = {};
  const assets = {};
  for (const [webPath, info] of Object.entries(files)) {
    const hash = cloudflareAssetHash(info.bytes, info.ext);
    manifest[webPath] = { hash, size: info.bytes.byteLength };
    assets[hash] = {
      base64: info.bytes.toString("base64"),
      size: info.bytes.byteLength,
      content_type: info.ct,
    };
  }
  return {
    format: 1,
    version: "1.2.0",
    main_module: "index.js",
    compatibility_date: "2025-04-01",
    script: "export class MonitorHub {}\nexport default { async fetch() {} };",
    manifest,
    assets,
    assets_config: {
      run_worker_first: ["/api/*"],
      _headers: "/*\n  X-Content-Type-Options: nosniff\n",
    },
    ...overrides,
  };
}

test("blake3Hex matches official BLAKE3 vectors and deterministic multi-chunk hashing", () => {
  assert.equal(
    blake3Hex(""),
    "af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262"
  );
  assert.equal(
    blake3Hex("abc"),
    "6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85"
  );

  const bigA = new Uint8Array(3500);
  for (let i = 0; i < bigA.length; i++) bigA[i] = i & 0xff;
  const bigB = Uint8Array.from(bigA);
  bigB[2500] ^= 0x01;

  const hA1 = blake3Hex(bigA);
  const hA2 = blake3Hex(bigA);
  const hB = blake3Hex(bigB);
  assert.equal(hA1.length, 64);
  assert.equal(hA1, hA2);
  assert.notEqual(hA1, hB);
  assert.equal(cloudflareAssetHash(bigA, "js").length, 32);
});

test("self-update helpers validate env, SHA256SUMS, JWT mode, bundles, and metadata", () => {
  assert.equal(isSelfUpdateConfigured({ CF_API_TOKEN: "tok", CF_ACCOUNT_ID: "a".repeat(32) }), true);
  assert.equal(isSelfUpdateConfigured({ CF_API_TOKEN: "tok" }), false);
  assert.equal(isCronAutoUpdateEnabled({ CF_API_TOKEN: "tok", CF_ACCOUNT_ID: "a".repeat(32) }), true);
  assert.equal(
    isCronAutoUpdateEnabled({
      CF_API_TOKEN: "tok",
      CF_ACCOUNT_ID: "a".repeat(32),
      PANEL_AUTO_UPDATE: "false",
    }),
    false
  );
  assert.equal(resolveWorkerName({}), "pulse-monitor");
  assert.equal(resolveWorkerName({ CF_WORKER_NAME: "my-monitor_01" }), "my-monitor_01");
  assert.equal(resolveWorkerName({ CF_WORKER_NAME: "../bad" }), null);

  const sums = [
    `${"a".repeat(64)}  pulse-probe-linux-amd64`,
    `${"b".repeat(64)} *./panel-bundle.json`,
  ].join("\n");
  assert.equal(parseSha256Sums(sums, "panel-bundle.json"), "b".repeat(64));
  assert.equal(parseSha256Sums(sums, "missing.json"), null);

  assert.equal(isSingleAssetUploadJwt(encodeFakeJwt({ wrangler_single_asset_uploads: true })), true);
  assert.equal(isSingleAssetUploadJwt(encodeFakeJwt({ wrangler_single_asset_uploads: false })), false);

  const valid = makeTestBundle();
  assert.ok(validatePanelBundle(valid, "1.2.0"));
  assert.equal(validatePanelBundle(valid, "1.3.0"), null);
  assert.equal(validatePanelBundle({ ...valid, script: "export default {};" }, "1.2.0"), null);
  const missingIndex = { ...valid, manifest: { ...valid.manifest } };
  delete missingIndex.manifest["/index.html"];
  assert.equal(validatePanelBundle(missingIndex, "1.2.0"), null);

  const meta = buildWorkerMetadata(
    valid,
    "comp-jwt",
    { name: "MONITOR_HUB", class_name: "MonitorHub", namespace_id: "ns123" },
    ["nodejs_compat"],
    "1.2.0"
  );
  assert.deepEqual(meta.keep_bindings, ["secret_text", "secret_key", "plain_text", "json"]);
  assert.deepEqual(meta.code_update_strategy, { mode: "immediate" });
  assert.equal(meta.assets.jwt, "comp-jwt");
});

test("performWorkerSelfUpdate completes bulk asset + immediate DO upload on valid release", async () => {
  const bundle = makeTestBundle();
  const bundleJson = JSON.stringify(bundle);
  const bundleHash = await sha256Hex(Buffer.from(bundleJson, "utf8"));
  const sumsText = `${bundleHash}  panel-bundle.json\n`;
  const allHashes = Object.values(bundle.manifest).map((m) => m.hash);

  const calls = [];
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ method: init.method || "GET", url: u, headers: init.headers, body: init.body });

    if (u.endsWith("/SHA256SUMS.txt")) {
      return new Response(sumsText, { status: 200 });
    }
    if (u.endsWith("/panel-bundle.json")) {
      return new Response(bundleJson, { status: 200 });
    }
    if (u.endsWith("/workers/scripts/pulse-monitor/settings")) {
      return Response.json({
        success: true,
        result: {
          compatibility_flags: [],
          bindings: [
            { type: "durable_object_namespace", name: "MONITOR_HUB", class_name: "MonitorHub", namespace_id: "ns-do-1" },
          ],
        },
      });
    }
    if (u.endsWith("/workers/scripts/pulse-monitor/assets-upload-session")) {
      return Response.json({
        success: true,
        result: {
          jwt: encodeFakeJwt({ sub: "bulk" }),
          buckets: [allHashes],
        },
      });
    }
    if (u.endsWith("/workers/assets/upload?base64=true")) {
      assert.ok(init.body instanceof FormData);
      return Response.json({ success: true, result: { jwt: "final-completion-jwt" } });
    }
    if (init.method === "PUT" && u.endsWith("/workers/scripts/pulse-monitor")) {
      assert.ok(init.body instanceof FormData);
      const metaBlob = init.body.get("metadata");
      const metaObj = JSON.parse(await metaBlob.text());
      assert.equal(metaObj.assets.jwt, "final-completion-jwt");
      assert.deepEqual(metaObj.code_update_strategy, { mode: "immediate" });
      assert.ok(metaObj.keep_bindings.includes("secret_text"));
      return Response.json({ success: true, result: { id: "pulse-monitor" } });
    }
    return new Response("Unexpected URL: " + u, { status: 500 });
  };

  const res = await performWorkerSelfUpdate({
    env: { CF_API_TOKEN: "cf-secret-tok", CF_ACCOUNT_ID: "0123456789abcdef0123456789abcdef" },
    currentVersion: "1.1.0",
    repo: "yvbai233/prts-beacon",
    targetVersion: "1.2.0",
    fetchImpl: mockFetch,
  });

  assert.equal(res.ok, true);
  assert.equal(res.from_version, "1.1.0");
  assert.equal(res.to_version, "1.2.0");
  assert.equal(res.uploaded_assets, 3);
  assert.equal(calls.filter((c) => c.method === "PUT").length, 1);
});

test("performWorkerSelfUpdate supports single-asset upload JWT and zero-bucket cache hit", async () => {
  const bundle = makeTestBundle();
  const bundleJson = JSON.stringify(bundle);
  const bundleHash = await sha256Hex(Buffer.from(bundleJson, "utf8"));
  const sumsText = `${bundleHash}  panel-bundle.json\n`;
  const oneHash = bundle.manifest["/app.js"].hash;

  for (const singleMode of [true, false]) {
    const calls = [];
    const mockFetch = async (url, init = {}) => {
      const u = String(url);
      calls.push({ method: init.method || "GET", url: u });
      if (u.endsWith("/SHA256SUMS.txt")) return new Response(sumsText, { status: 200 });
      if (u.endsWith("/panel-bundle.json")) return new Response(bundleJson, { status: 200 });
      if (u.endsWith("/settings")) {
        return Response.json({
          success: true,
          result: {
            bindings: [{ type: "durable_object_namespace", name: "MONITOR_HUB", class_name: "MonitorHub", namespace_id: "ns1" }],
          },
        });
      }
      if (u.endsWith("/assets-upload-session")) {
        return Response.json({
          success: true,
          result: {
            jwt: singleMode ? encodeFakeJwt({ wrangler_single_asset_uploads: true }) : "cached-completion-jwt",
            buckets: singleMode ? [[oneHash]] : [],
          },
        });
      }
      if (u.includes(`/workers/assets/upload/${oneHash}`)) {
        return Response.json({ success: true, result: { jwt: "single-done-jwt" } });
      }
      if (init.method === "PUT" && u.endsWith("/workers/scripts/pulse-monitor")) {
        const metaObj = JSON.parse(await init.body.get("metadata").text());
        assert.equal(metaObj.assets.jwt, singleMode ? "single-done-jwt" : "cached-completion-jwt");
        return Response.json({ success: true, result: { id: "pulse-monitor" } });
      }
      return new Response("Unexpected: " + u, { status: 500 });
    };

    const res = await performWorkerSelfUpdate({
      env: { CF_API_TOKEN: "tok", CF_ACCOUNT_ID: "a".repeat(32) },
      currentVersion: "1.1.0",
      repo: "yvbai233/prts-beacon",
      targetVersion: "1.2.0",
      fetchImpl: mockFetch,
    });
    assert.equal(res.uploaded_assets, singleMode ? 1 : 0);
  }
});

test("performWorkerSelfUpdate aborts on SHA-256 mismatch or missing MONITOR_HUB binding", async () => {
  const bundle = makeTestBundle();
  const bundleJson = JSON.stringify(bundle);
  const badSums = `${"f".repeat(64)}  panel-bundle.json\n`;
  let cfCalled = false;

  await assert.rejects(
    () =>
      performWorkerSelfUpdate({
        env: { CF_API_TOKEN: "super-secret-cf-token", CF_ACCOUNT_ID: "a".repeat(32) },
        currentVersion: "1.1.0",
        repo: "yvbai233/prts-beacon",
        targetVersion: "1.2.0",
        fetchImpl: async (url) => {
          const u = String(url);
          if (u.includes("api.cloudflare.com")) cfCalled = true;
          if (u.endsWith("/SHA256SUMS.txt")) return new Response(badSums, { status: 200 });
          if (u.endsWith("/panel-bundle.json")) return new Response(bundleJson, { status: 200 });
          return new Response("Unexpected", { status: 500 });
        },
      }),
    /SHA-256 mismatch/
  );
  assert.equal(cfCalled, false);

  const validHash = await sha256Hex(Buffer.from(bundleJson, "utf8"));
  let putCalled = false;
  await assert.rejects(
    () =>
      performWorkerSelfUpdate({
        env: { CF_API_TOKEN: "super-secret-cf-token", CF_ACCOUNT_ID: "a".repeat(32) },
        currentVersion: "1.1.0",
        repo: "yvbai233/prts-beacon",
        targetVersion: "1.2.0",
        fetchImpl: async (url, init = {}) => {
          const u = String(url);
          if (init.method === "PUT") putCalled = true;
          if (u.endsWith("/SHA256SUMS.txt")) return new Response(`${validHash}  panel-bundle.json\n`, { status: 200 });
          if (u.endsWith("/panel-bundle.json")) return new Response(bundleJson, { status: 200 });
          if (u.endsWith("/settings")) {
            return Response.json({ success: true, result: { bindings: [{ type: "assets", name: "ASSETS" }] } });
          }
          return new Response("Unexpected", { status: 500 });
        },
      }),
    /missing MONITOR_HUB Durable Object binding/
  );
  assert.equal(putCalled, false);
});

const PANEL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loadI18nModule(langs = ["en-US"], opts = {}) {
  const code = fs.readFileSync(path.join(PANEL_ROOT, "public", "i18n.js"), "utf8");
  const store = new Map(Object.entries(opts.storage || {}));
  let themeAttr = "";
  let metaColor = "#111215";
  const prefersLight = Boolean(opts.prefersLight);
  const sandbox = {
    navigator: { languages: langs, language: langs[0] || "" },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    window: {
      matchMedia: (q) => ({
        matches: q.includes("light") ? prefersLight : !prefersLight,
      }),
    },
    document: {
      documentElement: {
        lang: "zh-CN",
        setAttribute: (k, v) => {
          if (k === "data-theme") themeAttr = String(v);
        },
        getAttribute: (k) => (k === "data-theme" ? themeAttr : null),
      },
      title: "",
      querySelector: (sel) =>
        sel === 'meta[name="theme-color"]'
          ? {
              setAttribute: (k, v) => {
                if (k === "content") metaColor = String(v);
              },
            }
          : null,
      querySelectorAll: () => [],
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { filename: "i18n.js" });
  return {
    i18n: sandbox.PRTS_I18N,
    store,
    getThemeAttr: () => themeAttr,
    getMetaColor: () => metaColor,
  };
}

test("i18n detectLocale maps zh-CN, zh-TW, en, ja and fallbacks accurately", () => {
  const { i18n } = loadI18nModule(["en-US"]);
  assert.deepEqual(Array.from(i18n.SUPPORTED_LOCALES), ["zh-CN", "zh-TW", "en", "ja"]);

  const cases = [
    [["zh-CN"], "zh-CN"],
    [["zh-SG"], "zh-CN"],
    [["zh-Hans", "en-US"], "zh-CN"],
    [["zh"], "zh-CN"],
    [["zh-TW"], "zh-TW"],
    [["zh-HK"], "zh-TW"],
    [["zh-MO"], "zh-TW"],
    [["zh-Hant"], "zh-TW"],
    [["zh-Hant-HK"], "zh-TW"],
    [["zh_TW"], "zh-TW"],
    [["en-US"], "en"],
    [["en-GB"], "en"],
    [["en"], "en"],
    [["ja-JP"], "ja"],
    [["ja"], "ja"],
    [["fr-FR", "zh-HK", "en-US"], "zh-TW"],
    [["ko-KR", "ja"], "ja"],
    [["de-DE", "fr-FR"], "en"],
    [[], "en"],
  ];

  for (const [langs, expected] of cases) {
    assert.equal(i18n.detectLocale(langs), expected, `detectLocale(${JSON.stringify(langs)})`);
  }
});

test("i18n local preferences support system default, manual overrides, and localStorage cleanup", () => {
  // Default system mode follows OS light preference and browser language
  const lightEnv = loadI18nModule(["ja-JP"], { prefersLight: true });
  assert.equal(lightEnv.i18n.getThemePreference(), "system");
  assert.equal(lightEnv.i18n.getResolvedTheme(), "daylight");
  assert.equal(lightEnv.getThemeAttr(), "daylight");
  assert.equal(lightEnv.getMetaColor(), "#E4E9EF");
  assert.equal(lightEnv.i18n.getLocalePreference(), "system");
  assert.equal(lightEnv.i18n.getLocale(), "ja");

  // Manual theme & language overrides persist to localStorage
  lightEnv.i18n.setThemePreference("prts");
  assert.equal(lightEnv.i18n.getThemePreference(), "prts");
  assert.equal(lightEnv.i18n.getResolvedTheme(), "prts");
  assert.equal(lightEnv.getThemeAttr(), "prts");
  assert.equal(lightEnv.getMetaColor(), "#111215");
  assert.equal(lightEnv.store.get("prts_theme_pref"), "prts");

  lightEnv.i18n.setLocalePreference("zh-TW");
  assert.equal(lightEnv.i18n.getLocalePreference(), "zh-TW");
  assert.equal(lightEnv.i18n.getLocale(), "zh-TW");
  assert.equal(lightEnv.store.get("prts_lang_pref"), "zh-TW");
  // tSystem always follows browser language (ja-JP), ignoring manual UI override (zh-TW)
  assert.equal(lightEnv.i18n.tSystem("langSystem"), "システム");
  assert.equal(lightEnv.i18n.tSystem("langSystem", null, ["zh-CN"]), "跟随系统");
  assert.equal(lightEnv.i18n.tSystem("langSystem", null, ["zh-TW"]), "跟隨系統");
  assert.equal(lightEnv.i18n.tSystem("langSystem", null, ["en-US"]), "System");

  // Switching back to "system" removes localStorage key and re-follows device
  lightEnv.i18n.setThemePreference("system");
  assert.equal(lightEnv.store.has("prts_theme_pref"), false);
  assert.equal(lightEnv.i18n.getResolvedTheme(), "daylight");

  lightEnv.i18n.setLocalePreference("system");
  assert.equal(lightEnv.store.has("prts_lang_pref"), false);
  assert.equal(lightEnv.i18n.getLocale(), "ja");

  // Invalid stored values safely fall back to system
  const badStored = loadI18nModule(["zh-CN"], {
    prefersLight: false,
    storage: { prts_theme_pref: "invalid", prts_lang_pref: "xx-YY" },
  });
  assert.equal(badStored.i18n.getThemePreference(), "system");
  assert.equal(badStored.i18n.getResolvedTheme(), "prts");
  assert.equal(badStored.i18n.getLocalePreference(), "system");
  assert.equal(badStored.i18n.getLocale(), "zh-CN");

  // Restricted localStorage (throws SecurityError): manual switches must still stick in-memory
  const code = fs.readFileSync(path.join(PANEL_ROOT, "public", "i18n.js"), "utf8");
  const throwingStorage = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("SecurityError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };
  const restrictedSandbox = {
    navigator: { languages: ["en-US"], language: "en-US" },
    localStorage: throwingStorage,
    window: { matchMedia: () => ({ matches: false }) },
    document: {
      documentElement: { lang: "zh-CN", setAttribute() {} },
      title: "",
      querySelector: () => null,
      querySelectorAll: () => [],
    },
  };
  restrictedSandbox.globalThis = restrictedSandbox;
  vm.runInNewContext(code, restrictedSandbox, { filename: "i18n.js" });
  restrictedSandbox.PRTS_I18N.setLocalePreference("ja");
  restrictedSandbox.PRTS_I18N.refreshLocale();
  assert.equal(restrictedSandbox.PRTS_I18N.getLocalePreference(), "ja");
  assert.equal(restrictedSandbox.PRTS_I18N.getLocale(), "ja");
  restrictedSandbox.PRTS_I18N.setThemePreference("daylight");
  restrictedSandbox.PRTS_I18N.applyTheme();
  assert.equal(restrictedSandbox.PRTS_I18N.getThemePreference(), "daylight");
  assert.equal(restrictedSandbox.PRTS_I18N.getResolvedTheme(), "daylight");

  // Default 5 ping regions unify to CN/HK/JP/US/EU across all 4 locales while custom labels stay untouched
  for (const loc of ["zh-CN", "zh-TW", "en", "ja"]) {
    lightEnv.i18n.setLocalePreference(loc);
    const actual = ["中国", "香港", "日本", "美国", "欧洲"].map((raw) =>
      lightEnv.i18n.localizePingName(raw)
    );
    assert.deepEqual(actual, ["CN", "HK", "JP", "US", "EU"], `localizePingName for ${loc}`);
    assert.equal(lightEnv.i18n.localizePingName("Cloudflare"), "Cloudflare");
    assert.equal(lightEnv.i18n.localizePingName("电信"), "电信");
  }
});

test("i18n dictionaries have full 4-locale parity and exact HTML/JS key coverage", () => {
  const { i18n } = loadI18nModule(["en-US"]);
  const locales = Array.from(i18n.SUPPORTED_LOCALES);
  const baseLocale = locales[0];
  const baseDict = i18n.MESSAGES[baseLocale];
  const baseKeys = Object.keys(baseDict).sort();
  const extractVars = (str) =>
    Array.from(new Set(Array.from(str.matchAll(/\{([A-Za-z0-9_]+)\}/g), (m) => m[1]))).sort();

  for (const loc of locales) {
    const dict = i18n.MESSAGES[loc];
    assert.ok(dict, `missing locale ${loc}`);
    assert.deepEqual(Object.keys(dict).sort(), baseKeys, `key mismatch in locale ${loc}`);
    for (const key of baseKeys) {
      assert.equal(typeof dict[key], "string", `${loc}.${key} must be string`);
      assert.ok(dict[key].trim().length > 0, `${loc}.${key} must not be empty`);
      assert.deepEqual(
        extractVars(dict[key]),
        extractVars(baseDict[key]),
        `placeholder mismatch for ${loc}.${key}`
      );
    }
  }

  const html = fs.readFileSync(path.join(PANEL_ROOT, "public", "index.html"), "utf8");
  const appJs = fs.readFileSync(path.join(PANEL_ROOT, "public", "app.js"), "utf8");
  const usedKeys = new Set(["pageTitle"]);

  for (const match of html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) {
    const key = match[1];
    assert.ok(Object.prototype.hasOwnProperty.call(baseDict, key), `missing HTML i18n key: ${key}`);
    usedKeys.add(key);
  }

  for (const match of appJs.matchAll(/\bt\(\s*"([A-Za-z0-9_]+)"/g)) {
    const key = match[1];
    assert.ok(Object.prototype.hasOwnProperty.call(baseDict, key), `missing JS t() key: ${key}`);
    usedKeys.add(key);
  }

  for (const match of appJs.matchAll(
    /\b(?:setWsStatus|setUpdateFeedback|setRemoveError|copyWithFeedback)\([^)]*"([A-Za-z0-9_]+)"/g
  )) {
    const candidate = match[1];
    if (Object.prototype.hasOwnProperty.call(baseDict, candidate)) {
      usedKeys.add(candidate);
    }
  }

  const unused = baseKeys.filter((k) => !usedKeys.has(k));
  assert.deepEqual(unused, [], `unused i18n keys: ${unused.join(", ")}`);
});

test("panel uses local theme/language preferences with follow-system default and zero server theme sync", () => {
  const wrangler = fs.readFileSync(path.join(PANEL_ROOT, "wrangler.toml"), "utf8");
  const html = fs.readFileSync(path.join(PANEL_ROOT, "public", "index.html"), "utf8");
  const css = fs.readFileSync(path.join(PANEL_ROOT, "public", "styles.css"), "utf8");
  const appJs = fs.readFileSync(path.join(PANEL_ROOT, "public", "app.js"), "utf8");
  const workerTs = fs.readFileSync(path.join(PANEL_ROOT, "src", "index.ts"), "utf8");
  const hubTs = fs.readFileSync(path.join(PANEL_ROOT, "src", "hub.ts"), "utf8");

  assert.match(wrangler, /run_worker_first\s*=\s*\[\s*"\/api\/\*"\s*\]/);
  assert.doesNotMatch(wrangler, /"\/index\.html"/);

  assert.ok(
    html.indexOf('<script src="/i18n.js"></script>') <
      html.indexOf('<link rel="stylesheet" href="/styles.css" />'),
    "i18n.js must load in <head> before styles.css for zero-FOUC local theme/locale bootstrap"
  );
  assert.match(html, /id="theme-switch"/);
  assert.match(html, /data-theme-pref="system"/);
  assert.match(html, /data-theme-pref="prts"/);
  assert.match(html, /data-theme-pref="daylight"/);
  assert.match(html, /id="lang-select"/);
  assert.match(html, /<option value="system"/);
  assert.doesNotMatch(html, /theme-banner/);
  assert.doesNotMatch(html, /POLL_INTERVAL/);

  assert.match(css, /:root\[data-theme="daylight"\]/);
  assert.match(css, /\.theme-switch/);
  assert.match(css, /\.lang-switch/);
  assert.doesNotMatch(css, /\.theme-banner/);

  for (const [name, content] of [
    ["app.js", appJs],
    ["src/index.ts", workerTs],
    ["src/hub.ts", hubTs],
  ]) {
    assert.doesNotMatch(
      content,
      /\/api\/theme|HTMLRewriter|getUiTheme|handleSetTheme|saveTheme|showThemeNotice/,
      `legacy server theme sync code found in ${name}`
    );
  }
});

test("panel transition animations include View Transitions, fallback fade, GPU bars, and reduced-motion guardrails", () => {
  const css = fs.readFileSync(path.join(PANEL_ROOT, "public", "styles.css"), "utf8");
  const appJs = fs.readFileSync(path.join(PANEL_ROOT, "public", "app.js"), "utf8");

  // Balanced braces in styles.css
  let depth = 0;
  for (const ch of css) {
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    assert.ok(depth >= 0, "CSS closing brace exceeded opening brace");
  }
  assert.equal(depth, 0, "CSS braces must be balanced");

  // Native spring tokens & bidirectional motion rules
  assert.match(css, /--ease-spring:/);
  assert.match(css, /--ease-spring-overshoot:/);
  assert.match(css, /:root\.is-theme-vt::view-transition-new\(root\)/);
  assert.match(css, /:root\.is-theme-transitioning/);
  assert.match(css, /\.shell\.is-locale-switching/);
  assert.match(css, /\.fleet-table tbody tr\.is-row-entering/);
  assert.match(css, /\.status-diamond:not\(\.offline\)::after/);
  assert.match(css, /\.bar-fill\s*\{[\s\S]*transform:\s*scaleX\(0\)/);
  assert.match(css, /\.inspector\.is-closing/);
  assert.match(css, /\.mobile-backdrop\.is-open/);
  assert.match(css, /\.mobile-backdrop\.is-closing/);
  assert.match(css, /\.btn\.is-copy-ok/);
  assert.match(css, /\.btn\.is-copy-fail/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*::view-transition-new\(root\)/);

  // Runtime motion helpers and View Transitions API + fallback + reduced-motion handling
  assert.match(appJs, /function prefersReducedMotion\(/);
  assert.match(appJs, /function setCollapsibleOpen\(/);
  assert.match(appJs, /function transitionTheme\(/);
  assert.match(appJs, /function applyThemeFallbackTransition\(/);
  assert.match(appJs, /document\.startViewTransition/);
  assert.match(appJs, /::view-transition-new\(root\)/);
  assert.match(appJs, /function setBarFill\(/);
  assert.match(appJs, /function triggerRowEnter\(/);
  assert.match(appJs, /function triggerLocaleFade\(/);

  // Zero hardcoded CJK characters in app.js (all UI strings must come from i18n.js)
  assert.doesNotMatch(appJs, /[\u4e00-\u9fff\u3040-\u30ff]/);
});

test("history helpers parse ranges, downsample buckets with true peaks, and merge persisted/live data", () => {
  assert.equal(parseHistoryRange("5m"), "5m");
  assert.equal(parseHistoryRange(" 24H "), "24h");
  assert.equal(parseHistoryRange("1h"), "1h");
  assert.equal(parseHistoryRange("6h"), "6h");
  assert.equal(parseHistoryRange("7d"), null);
  assert.equal(parseHistoryRange(null), null);

  const bucketA = 1_700_000_100_000;
  const bucketB = bucketA + 60_000;
  const raw = [
    {
      ts: bucketA + 5_000,
      cpu: 10,
      mem_pct: 40,
      rx_rate: 1000,
      tx_rate: 500,
      pings: { 中国: 20, 日本: null },
    },
    {
      ts: bucketA + 25_000,
      cpu: 50,
      mem_pct: 60,
      rx_rate: 5000,
      tx_rate: 1500,
      pings: { 中国: 80, 日本: null },
    },
    {
      ts: bucketB + 5_000,
      cpu: 30,
      mem_pct: 50,
      rx_rate: 2000,
      tx_rate: 3000,
      pings: { 中国: 30, 香港: 120 },
    },
  ];

  // Raw peaks across 5s points
  const rawPeaks = computeHistoryPeaks(raw);
  assert.equal(rawPeaks.cpu, 50);
  assert.equal(rawPeaks.mem_pct, 60);
  assert.equal(rawPeaks.rx_rate, 5000);
  assert.equal(rawPeaks.tx_rate, 3000);
  assert.deepEqual(rawPeaks.ping, { name: "香港", rtt_ms: 120 });

  // 1-minute downsample preserves averages AND true intra-bucket peaks
  const oneMin = downsampleHistoryPoints(raw, 60_000);
  assert.equal(oneMin.length, 2);
  assert.equal(oneMin[0].cpu, 30);
  assert.equal(oneMin[0].cpu_max, 50);
  assert.equal(oneMin[0].mem_pct, 50);
  assert.equal(oneMin[0].mem_max, 60);
  assert.equal(oneMin[0].rx_rate, 3000);
  assert.equal(oneMin[0].rx_max, 5000);
  assert.equal(oneMin[0].pings["中国"], 50);
  assert.equal(oneMin[0].pings_max["中国"], 80);
  // Target with only null timeouts stays null
  assert.equal(oneMin[0].pings["日本"], null);
  assert.equal(oneMin[0].pings_max["日本"], null);

  // Downsample again to 5-minute bucket -> peaks must still reflect original 5s spikes (not averaged down!)
  const fiveMin = downsampleHistoryPoints(oneMin, 300_000);
  assert.equal(fiveMin.length, 1);
  assert.equal(fiveMin[0].cpu, 30);
  assert.equal(fiveMin[0].cpu_max, 50);
  assert.equal(fiveMin[0].rx_max, 5000);
  assert.equal(fiveMin[0].tx_max, 3000);
  assert.deepEqual(computeHistoryPeaks(fiveMin), {
    cpu: 50,
    mem_pct: 60,
    rx_rate: 5000,
    tx_rate: 3000,
    ping: { name: "香港", rtt_ms: 120 },
  });

  // Merge persisted 1m buckets with newer live samples & enforce cutoffTs
  const olderPersisted = [
    { ts: oneMin[0].ts - 120_000, cpu: 99, mem_pct: 99, rx_rate: 9, tx_rate: 9, cpu_max: 99, mem_max: 99, rx_max: 9, tx_max: 9 },
    oneMin[0],
  ];
  const merged = mergeHistoryBuckets(olderPersisted, [raw[2]], oneMin[0].ts, 60_000);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].ts, oneMin[0].ts);
  assert.equal(merged[1].ts, oneMin[1].ts);
});

test("DO history persistence is additive and inspector range controls wire cleanly", () => {
  const wrangler = fs.readFileSync(path.join(PANEL_ROOT, "wrangler.toml"), "utf8");
  const hubTs = fs.readFileSync(path.join(PANEL_ROOT, "src", "hub.ts"), "utf8");
  const indexTs = fs.readFileSync(path.join(PANEL_ROOT, "src", "index.ts"), "utf8");
  const html = fs.readFileSync(path.join(PANEL_ROOT, "public", "index.html"), "utf8");
  const appJs = fs.readFileSync(path.join(PANEL_ROOT, "public", "app.js"), "utf8");

  assert.match(wrangler, /\[\[migrations\]\][\s\S]*tag\s*=\s*"v1"/);
  assert.match(hubTs, /CREATE TABLE IF NOT EXISTS history_buckets/);
  assert.doesNotMatch(hubTs, /DROP TABLE/i);
  assert.match(indexTs, /\/api\/nodes\/[\s\S]*\/history/);
  assert.match(indexTs, /DO_UPGRADING/);

  assert.match(html, /id="chart-range-tabs"/);
  for (const r of ["5m", "1h", "6h", "24h"]) {
    assert.match(html, new RegExp(`data-range="${r}"`));
  }
  assert.doesNotMatch(appJs, /MAX \/\//);
  assert.match(appJs, /peakSpans/);
});

test("v3.0 UI fluidity architecture enforces right-angle dark chrome, overlays, split sheet, and chart scrubbing", () => {
  const html = fs.readFileSync(path.join(PANEL_ROOT, "public", "index.html"), "utf8");
  const css = fs.readFileSync(path.join(PANEL_ROOT, "public", "styles.css"), "utf8");
  const appJs = fs.readFileSync(path.join(PANEL_ROOT, "public", "app.js"), "utf8");

  // Dark chrome is crisp 0px right-angled with zero clip-path bevels or hazard stripes
  assert.doesNotMatch(css, /clip-path\s*:/);
  assert.doesNotMatch(css, /\.btn-crisis[^}]*repeating-linear-gradient/);
  assert.doesNotMatch(html, /preserveAspectRatio="none"/);
  assert.doesNotMatch(appJs, /preserveAspectRatio="none"/);

  // Split-chrome overlay sheets, slide-over desktop inspector, segmented thumbs & interactive chart scrub
  assert.match(html, /id="overlay-backdrop"/);
  assert.match(html, /id="insp-chrome"/);
  assert.match(html, /id="insp-body"/);
  assert.match(html, /id="deploy-body"/);
  assert.match(html, /id="update-body"/);
  assert.match(html, /id="chart-scrub-tooltip"/);
  assert.match(html, /id="insp-prev"/);
  assert.match(html, /id="insp-next"/);
  assert.match(css, /\.inspector\s*\{[\s\S]*position:\s*fixed;/);
  assert.match(css, /\.tool-sheet\s*\{[\s\S]*position:\s*fixed;/);
  assert.match(css, /\.seg-thumb\s*\{/);
  assert.match(css, /\.chart-scrub-tooltip\s*\{/);
  assert.match(css, /@media\s*\(max-width:\s*720px\)[\s\S]*\.tex-noise,\s*\.tex-scanlines\s*\{\s*display:\s*none;/);

  // Runtime rAF coalescing, physics bottom-sheet drag, chart scrubbing, and keyboard accessibility
  assert.match(appJs, /function scheduleRender\(/);
  assert.match(appJs, /function setupBottomSheetDrag\(/);
  assert.match(appJs, /function attachChartScrubInteractions\(/);
  assert.match(appJs, /function syncSlidingThumb\(/);
  assert.match(appJs, /function updateInspectorSpecsInPlace\(/);
  assert.match(appJs, /tr\.tabIndex\s*=\s*0/);
});
