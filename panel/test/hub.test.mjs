import test from "node:test";
import assert from "node:assert/strict";
import { isValidNodeId, timingSafeEqual, validateProbePayload } from "../src/types.ts";
import {
  extractReleaseTagFromLocation,
  isNewerVersion,
  isValidRepoSlug,
  parseSemver,
} from "../src/version.ts";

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
