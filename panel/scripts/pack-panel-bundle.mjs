import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflareAssetHash } from "./blake3.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const panelDir = path.resolve(__dirname, "..");

const MAX_BUNDLE_BYTES = 2 * 1024 * 1024;
const SKIP_BASENAMES = new Set(["_headers", "_redirects", ".assetsignore"]);

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

function parseOutArg(argv) {
  let outPath = path.join(panelDir, "panel-bundle.json");
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out" && i + 1 < argv.length) {
      outPath = path.resolve(process.cwd(), argv[i + 1]);
      i++;
    } else if (arg.startsWith("--out=")) {
      outPath = path.resolve(process.cwd(), arg.slice("--out=".length));
    }
  }
  return outPath;
}

function parseWranglerConfig(tomlText) {
  const compatMatch = /^compatibility_date\s*=\s*"([^"]+)"/m.exec(tomlText);
  if (!compatMatch || !compatMatch[1]) {
    throw new Error("Failed to parse compatibility_date from wrangler.toml");
  }
  const compatibilityDate = compatMatch[1].trim();

  let runWorkerFirst = ["/api/*"];
  const rwfBoolMatch = /^run_worker_first\s*=\s*(true|false)/m.exec(tomlText);
  const rwfArrMatch = /^run_worker_first\s*=\s*(\[[^\]]*\])/m.exec(tomlText);
  if (rwfArrMatch) {
    const parsed = JSON.parse(rwfArrMatch[1]);
    if (!Array.isArray(parsed) || parsed.some((v) => typeof v !== "string")) {
      throw new Error("Invalid run_worker_first array in wrangler.toml");
    }
    runWorkerFirst = parsed;
  } else if (rwfBoolMatch) {
    runWorkerFirst = rwfBoolMatch[1] === "true" ? ["/*"] : [];
  }

  return { compatibilityDate, runWorkerFirst };
}

function collectPublicFiles(dir, prefix = "", acc = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name, "en"));

  for (const entry of entries) {
    if (entry.name.startsWith(".") || SKIP_BASENAMES.has(entry.name)) {
      continue;
    }
    const abs = path.join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      collectPublicFiles(abs, rel, acc);
    } else if (entry.isFile()) {
      acc.push({ abs, webPath: `/${rel}` });
    }
  }
  return acc;
}

function main() {
  const outPath = parseOutArg(process.argv.slice(2));
  const pkg = JSON.parse(fs.readFileSync(path.join(panelDir, "package.json"), "utf8"));
  const wranglerToml = fs.readFileSync(path.join(panelDir, "wrangler.toml"), "utf8");
  const { compatibilityDate, runWorkerFirst } = parseWranglerConfig(wranglerToml);

  const tmpDir = fs.mkdtempSync(path.join(panelDir, ".wrangler-bundle-tmp-"));
  let script = "";
  try {
    const wranglerBin = path.join(panelDir, "node_modules", "wrangler", "bin", "wrangler.js");
    if (!fs.existsSync(wranglerBin)) {
      throw new Error(`wrangler CLI not found at ${wranglerBin}`);
    }
    execFileSync(
      process.execPath,
      [wranglerBin, "deploy", "--dry-run", "--outdir", tmpDir],
      { cwd: panelDir, stdio: "inherit" }
    );
    const bundledIndex = path.join(tmpDir, "index.js");
    if (!fs.existsSync(bundledIndex)) {
      throw new Error("wrangler --dry-run did not emit index.js");
    }
    script = fs.readFileSync(bundledIndex, "utf8");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const publicDir = path.join(panelDir, "public");
  const publicFiles = collectPublicFiles(publicDir);
  const manifest = {};
  const assets = {};

  for (const file of publicFiles) {
    const bytes = fs.readFileSync(file.abs);
    const ext = path.extname(file.abs).toLowerCase();
    const extWithoutDot = ext.startsWith(".") ? ext.slice(1) : ext;
    const hash = cloudflareAssetHash(bytes, extWithoutDot);
    manifest[file.webPath] = {
      hash,
      size: bytes.byteLength,
    };
    assets[hash] = {
      base64: bytes.toString("base64"),
      size: bytes.byteLength,
      content_type: CONTENT_TYPES[ext] || "application/octet-stream",
    };
  }

  const headersPath = path.join(publicDir, "_headers");
  const headersText = fs.existsSync(headersPath)
    ? fs.readFileSync(headersPath, "utf8").replace(/\r\n/g, "\n")
    : undefined;

  const bundle = {
    format: 1,
    version: String(pkg.version || "").trim(),
    main_module: "index.js",
    compatibility_date: compatibilityDate,
    script,
    manifest,
    assets,
    assets_config: {
      run_worker_first: runWorkerFirst,
      ...(headersText ? { _headers: headersText } : {}),
    },
  };

  const encoded = `${JSON.stringify(bundle)}\n`;
  const byteLen = Buffer.byteLength(encoded, "utf8");
  if (byteLen >= MAX_BUNDLE_BYTES) {
    throw new Error(`Bundle exceeds 2 MiB limit (${byteLen} bytes)`);
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, encoded, "utf8");

  const sha256 = crypto.createHash("sha256").update(encoded, "utf8").digest("hex");
  console.log(
    `Packed panel bundle: ${outPath} (version=${bundle.version}, size=${byteLen} bytes, assets=${Object.keys(manifest).length}, sha256=${sha256})`
  );
}

main();
