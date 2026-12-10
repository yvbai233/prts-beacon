use std::ffi::{CStr, CString};
use std::fs::{self, File, Permissions};
use std::io::{Read, Write};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

pub const DEFAULT_UPDATE_REPO: &str = "yvbai233/prts-beacon";
pub const DEFAULT_UPDATE_INTERVAL_SECS: u64 = 21600;
pub const DEFAULT_CN_PROXIES: &[&str] = &[
    "https://gh-proxy.com",
    "https://edgeone.gh-proxy.org",
    "https://gh-proxy.org",
    "https://wget.la",
];

const MAX_GEO_BYTES: usize = 4096;
const MAX_ATOM_BYTES: usize = 128 * 1024;
const MAX_RELEASE_JSON_BYTES: usize = 128 * 1024;
const MAX_CHECKSUMS_BYTES: usize = 64 * 1024;
const MAX_BINARY_BYTES: usize = 16 * 1024 * 1024;

const K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/// Minimal FIPS 180-4 SHA-256 implementation to avoid adding external crypto crates.
pub struct Sha256 {
    state: [u32; 8],
    len_bytes: u64,
    buf: [u8; 64],
    buf_len: usize,
}

impl Sha256 {
    pub fn new() -> Self {
        Self {
            state: [
                0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
                0x5be0cd19,
            ],
            len_bytes: 0,
            buf: [0u8; 64],
            buf_len: 0,
        }
    }

    pub fn update(&mut self, mut data: &[u8]) {
        self.len_bytes = self.len_bytes.wrapping_add(data.len() as u64);

        if self.buf_len > 0 {
            let need = 64 - self.buf_len;
            let take = data.len().min(need);
            self.buf[self.buf_len..self.buf_len + take].copy_from_slice(&data[..take]);
            self.buf_len += take;
            data = &data[take..];

            if self.buf_len == 64 {
                let block = self.buf;
                compress(&mut self.state, &block);
                self.buf_len = 0;
            }
        }

        while data.len() >= 64 {
            compress(&mut self.state, &data[..64]);
            data = &data[64..];
        }

        if !data.is_empty() {
            self.buf[..data.len()].copy_from_slice(data);
            self.buf_len = data.len();
        }
    }

    pub fn finalize_hex(mut self) -> String {
        let total_bits = self.len_bytes.wrapping_mul(8);
        self.update(&[0x80]);

        let zero_block = [0u8; 64];
        if self.buf_len > 56 {
            let pad = 64 - self.buf_len;
            self.update(&zero_block[..pad]);
        }
        if self.buf_len < 56 {
            let pad = 56 - self.buf_len;
            self.update(&zero_block[..pad]);
        }

        self.buf[56..64].copy_from_slice(&total_bits.to_be_bytes());
        let final_block = self.buf;
        compress(&mut self.state, &final_block);

        let mut hex = String::with_capacity(64);
        const HEX: &[u8; 16] = b"0123456789abcdef";
        for word in self.state {
            for b in word.to_be_bytes() {
                hex.push(HEX[(b >> 4) as usize] as char);
                hex.push(HEX[(b & 0x0f) as usize] as char);
            }
        }
        hex
    }
}

fn compress(state: &mut [u32; 8], block: &[u8]) {
    let mut w = [0u32; 64];
    for (i, word) in w.iter_mut().take(16).enumerate() {
        let off = i * 4;
        *word = u32::from_be_bytes([block[off], block[off + 1], block[off + 2], block[off + 3]]);
    }
    for i in 16..64 {
        let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
        let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
        w[i] = w[i - 16]
            .wrapping_add(s0)
            .wrapping_add(w[i - 7])
            .wrapping_add(s1);
    }

    let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = *state;
    for i in 0..64 {
        let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
        let ch = (e & f) ^ ((!e) & g);
        let temp1 = h
            .wrapping_add(s1)
            .wrapping_add(ch)
            .wrapping_add(K[i])
            .wrapping_add(w[i]);
        let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
        let maj = (a & b) ^ (a & c) ^ (b & c);
        let temp2 = s0.wrapping_add(maj);

        h = g;
        g = f;
        f = e;
        e = d.wrapping_add(temp1);
        d = c;
        c = b;
        b = a;
        a = temp1.wrapping_add(temp2);
    }

    state[0] = state[0].wrapping_add(a);
    state[1] = state[1].wrapping_add(b);
    state[2] = state[2].wrapping_add(c);
    state[3] = state[3].wrapping_add(d);
    state[4] = state[4].wrapping_add(e);
    state[5] = state[5].wrapping_add(f);
    state[6] = state[6].wrapping_add(g);
    state[7] = state[7].wrapping_add(h);
}

pub enum UpdateOutcome {
    UpToDate(String),
    Updated { version: String, exe_path: PathBuf },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ProxyPolicy {
    Auto,
    ForceMirrors,
    PreferredWithMirrors(String),
    DirectOnly,
    Custom(String),
}

pub fn normalize_proxy_prefix(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return None;
    }
    if trimmed.len() > 256 {
        return None;
    }
    if trimmed
        .bytes()
        .any(|b| b <= 0x20 || b == 0x7f || b == b'\'' || b == b'"')
    {
        return None;
    }
    let rest = trimmed.split_once("://")?.1;
    if rest.is_empty() {
        return None;
    }
    Some(trimmed.to_string())
}

pub fn parse_proxy_policy(
    proxy_raw: Option<&str>,
    cn_raw: Option<&str>,
) -> Result<ProxyPolicy, String> {
    if let Some(raw) = proxy_raw.map(str::trim).filter(|s| !s.is_empty()) {
        match raw.to_ascii_lowercase().as_str() {
            "auto" => {}
            "none" | "direct" | "off" => return Ok(ProxyPolicy::DirectOnly),
            _ => {
                let normalized = normalize_proxy_prefix(raw).ok_or_else(|| {
                    format!(
                        "invalid update proxy URL '{raw}' (expected http(s)://..., 'auto', or 'none')"
                    )
                })?;
                if let Some(cn) = cn_raw.map(str::trim).filter(|s| !s.is_empty()) {
                    match cn.to_ascii_lowercase().as_str() {
                        "1" | "true" | "yes" | "on" => {
                            return Ok(ProxyPolicy::PreferredWithMirrors(normalized));
                        }
                        "0" | "false" | "no" | "off" | "auto" => {}
                        _ => {
                            return Err(format!(
                                "invalid CN value '{cn}' (expected true, false, or auto)"
                            ));
                        }
                    }
                }
                return Ok(ProxyPolicy::Custom(normalized));
            }
        }
    }

    if let Some(raw) = cn_raw.map(str::trim).filter(|s| !s.is_empty()) {
        match raw.to_ascii_lowercase().as_str() {
            "1" | "true" | "yes" | "on" => return Ok(ProxyPolicy::ForceMirrors),
            "0" | "false" | "no" | "off" => return Ok(ProxyPolicy::DirectOnly),
            "auto" => {}
            _ => {
                return Err(format!(
                    "invalid CN value '{raw}' (expected true, false, or auto)"
                ));
            }
        }
    }

    Ok(ProxyPolicy::Auto)
}

pub fn build_source_list(policy: &ProxyPolicy, detected_cn: Option<bool>) -> Vec<Option<String>> {
    let mirrors = || DEFAULT_CN_PROXIES.iter().map(|s| Some((*s).to_string()));
    match policy {
        ProxyPolicy::DirectOnly => vec![None],
        ProxyPolicy::Custom(prefix) => vec![Some(prefix.clone())],
        ProxyPolicy::PreferredWithMirrors(prefix) => {
            let mut list = vec![Some(prefix.clone())];
            for m in DEFAULT_CN_PROXIES {
                if *m != prefix.as_str() {
                    list.push(Some((*m).to_string()));
                }
            }
            list.push(None);
            list
        }
        ProxyPolicy::ForceMirrors => {
            let mut list: Vec<Option<String>> = mirrors().collect();
            list.push(None);
            list
        }
        ProxyPolicy::Auto => match detected_cn {
            Some(true) => {
                let mut list: Vec<Option<String>> = mirrors().collect();
                list.push(None);
                list
            }
            Some(false) => vec![None],
            None => {
                let mut list = vec![None];
                list.extend(mirrors());
                list
            }
        },
    }
}

pub fn format_github_url(proxy: Option<&str>, github_url: &str) -> String {
    match proxy {
        Some(prefix) => format!("{prefix}/{github_url}"),
        None => github_url.to_string(),
    }
}

fn source_label(proxy: Option<&str>) -> &str {
    proxy.unwrap_or("github.com")
}

pub fn parse_trace_loc(body: &str) -> Option<String> {
    for line in body.lines() {
        let trimmed = line.trim();
        if let Some(val) = trimmed.strip_prefix("loc=") {
            let code = val.trim().to_ascii_uppercase();
            if code.len() == 2 && code.bytes().all(|b| b.is_ascii_alphabetic()) && code != "XX" {
                return Some(code);
            }
        }
    }
    None
}

pub fn parse_ipinfo_country(body: &str) -> Option<String> {
    let code = body.trim().to_ascii_uppercase();
    if code.len() == 2 && code.bytes().all(|b| b.is_ascii_alphabetic()) && code != "XX" {
        Some(code)
    } else {
        None
    }
}

pub fn parse_ipip_is_mainland_cn(body: &str) -> Option<bool> {
    if !body.contains("来自于") {
        return None;
    }
    if body.contains("中国") {
        if body.contains("香港")
            || body.contains("澳门")
            || body.contains("澳門")
            || body.contains("台湾")
            || body.contains("台灣")
        {
            Some(false)
        } else {
            Some(true)
        }
    } else {
        Some(false)
    }
}

pub fn extract_tag_from_releases_atom(xml: &str, repo: &str) -> Option<String> {
    let needle = format!("/{}/releases/tag/", repo.trim().to_ascii_lowercase());
    let mut best: Option<((u64, u64, u64), String)> = None;

    for entry in xml.split("<entry").skip(1) {
        let entry_body = entry.split("</entry>").next().unwrap_or(entry);
        // Only inspect entry metadata before <content> so release-note links cannot spoof tags.
        let header_part = entry_body.split("<content").next().unwrap_or(entry_body);
        let lower = header_part.to_ascii_lowercase();

        let mut search_from = 0usize;
        while let Some(rel_idx) = lower[search_from..].find(&needle) {
            let tag_start = search_from + rel_idx + needle.len();
            let rest = &header_part[tag_start..];
            let tag_end = rest
                .find(['"', '\'', '<', '>', '/', '?', '#', '&', ' ', '\t', '\r', '\n'])
                .unwrap_or(rest.len());
            let candidate = rest[..tag_end].trim();
            if let Some(ver) = parse_semver(candidate) {
                if best.as_ref().map_or(true, |(best_ver, _)| ver > *best_ver) {
                    best = Some((ver, candidate.to_string()));
                }
            }
            search_from = tag_start + tag_end;
        }
    }

    best.map(|(_, tag)| tag)
}

pub fn extract_tag_from_release_json(body: &str) -> Option<String> {
    let key = "\"tag_name\"";
    let mut rest = body;
    while let Some(idx) = rest.find(key) {
        let after_key = &rest[idx + key.len()..];
        let trimmed = after_key.trim_start();
        if let Some(after_colon) = trimmed.strip_prefix(':') {
            let after_ws = after_colon.trim_start();
            if let Some(after_quote) = after_ws.strip_prefix('"') {
                if let Some(end_quote) = after_quote.find('"') {
                    let candidate = after_quote[..end_quote].trim();
                    if !candidate.is_empty()
                        && !candidate.contains('\\')
                        && parse_semver(candidate).is_some()
                    {
                        return Some(candidate.to_string());
                    }
                }
            }
        }
        rest = after_key;
    }
    None
}

pub fn is_valid_repo(repo: &str) -> bool {
    let trimmed = repo.trim();
    let Some((owner, name)) = trimmed.split_once('/') else {
        return false;
    };
    if name.contains('/') {
        return false;
    }
    let valid_seg = |seg: &str| {
        !seg.is_empty()
            && seg.len() <= 100
            && seg != "."
            && seg != ".."
            && seg
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
    };
    valid_seg(owner) && valid_seg(name)
}

/// Parse strict `X.Y.Z` (or `vX.Y.Z`) semver. Rejects pre-release tags like `-rc1`.
pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let stripped = raw.trim().trim_start_matches(['v', 'V']);
    if stripped.is_empty() {
        return None;
    }
    let mut parts = stripped.split('.');
    let major = parse_ascii_u64(parts.next()?)?;
    let minor = parse_ascii_u64(parts.next()?)?;
    let patch = parse_ascii_u64(parts.next()?)?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

fn parse_ascii_u64(s: &str) -> Option<u64> {
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    s.parse::<u64>().ok()
}

pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    match (parse_semver(current), parse_semver(candidate)) {
        (Some(cur), Some(cand)) => cand > cur,
        _ => false,
    }
}

pub fn extract_tag_from_location(location: &str) -> Option<String> {
    let marker = "/releases/tag/";
    let idx = location.find(marker)?;
    let rest = &location[idx + marker.len()..];
    let end = rest
        .find(['/', '?', '#'])
        .unwrap_or(rest.len());
    let tag = rest[..end].trim();
    if tag.is_empty() {
        None
    } else {
        Some(tag.to_string())
    }
}

pub fn parse_sha256_for_asset(sums_txt: &str, asset: &str) -> Option<String> {
    for line in sums_txt.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let hash = parts.next()?;
        let file = parts.next()?;
        if hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit()) {
            let clean_file = file.trim_start_matches('*').trim_start_matches("./");
            if clean_file == asset {
                return Some(hash.to_ascii_lowercase());
            }
        }
    }
    None
}

pub fn parse_update_epoch(body: &str) -> Option<u64> {
    let idx = body.find("\"update_epoch\"")?;
    let after_key = body[idx + "\"update_epoch\"".len()..].trim_start();
    let after_colon = after_key.strip_prefix(':')?.trim_start();
    let digits_end = after_colon
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(after_colon.len());
    if digits_end == 0 {
        return None;
    }
    after_colon[..digits_end].parse::<u64>().ok()
}

fn asset_for_arch() -> Option<&'static str> {
    match std::env::consts::ARCH {
        "x86_64" => Some("pulse-probe-linux-amd64"),
        "aarch64" => Some("pulse-probe-linux-arm64"),
        _ => None,
    }
}

fn expected_elf_machine() -> Option<u16> {
    match std::env::consts::ARCH {
        "x86_64" => Some(62),   // EM_X86_64
        "aarch64" => Some(183), // EM_AARCH64
        _ => None,
    }
}

fn resolve_current_exe() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| format!("cannot locate current executable: {e}"))?;
    let bytes = exe.as_os_str().as_bytes();
    const DELETED_SUFFIX: &[u8] = b" (deleted)";
    let clean = if bytes.ends_with(DELETED_SUFFIX) {
        let stripped = &bytes[..bytes.len() - DELETED_SUFFIX.len()];
        PathBuf::from(std::ffi::OsStr::from_bytes(stripped))
    } else {
        exe
    };
    if clean.parent().is_none() {
        return Err("current executable has no parent directory".to_string());
    }
    Ok(clean)
}

struct TempFileGuard {
    path: Option<PathBuf>,
}

impl TempFileGuard {
    fn new(path: PathBuf) -> Self {
        Self { path: Some(path) }
    }

    fn disarm(&mut self) {
        self.path = None;
    }
}

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        if let Some(ref p) = self.path {
            let _ = fs::remove_file(p);
        }
    }
}

fn smoke_test_binary(path: &Path, expected_version: &str) -> Result<(), String> {
    let mut child = Command::new(path)
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("failed to run downloaded binary for smoke test: {e}"))?;

    let deadline = Instant::now() + Duration::from_secs(5);
    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("smoke test --version timed out".to_string());
                }
                thread::sleep(Duration::from_millis(25));
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("smoke test wait error: {e}"));
            }
        }
    };

    if !status.success() {
        return Err(format!("smoke test --version exited with {status}"));
    }

    let mut out = String::new();
    if let Some(mut stdout) = child.stdout.take() {
        let _ = stdout.take(256).read_to_string(&mut out);
    }
    let trimmed = out.trim();
    let expected = format!("pulse-probe {expected_version}");
    if trimmed != expected {
        return Err(format!(
            "unexpected --version output: got '{trimmed}', expected '{expected}'"
        ));
    }
    Ok(())
}

fn fetch_short_text(agent: &ureq::Agent, url: &str, max_bytes: usize) -> Option<String> {
    let resp = agent.get(url).call().ok()?;
    if resp.status() != 200 {
        return None;
    }
    let mut buf = Vec::with_capacity(max_bytes.min(1024));
    resp.into_reader()
        .take(max_bytes as u64)
        .read_to_end(&mut buf)
        .ok()?;
    Some(String::from_utf8_lossy(&buf).into_owned())
}

fn detect_is_china_mainland(ua: &str) -> Option<bool> {
    let geo_agent = ureq::AgentBuilder::new()
        .user_agent(ua)
        .redirects(3)
        .max_idle_connections(0)
        .timeout(Duration::from_secs(8))
        .timeout_connect(Duration::from_secs(3))
        .timeout_read(Duration::from_secs(4))
        .build();

    for trace_url in [
        "https://www.cloudflare-cn.com/cdn-cgi/trace",
        "https://cloudflare.com/cdn-cgi/trace",
    ] {
        if let Some(body) = fetch_short_text(&geo_agent, trace_url, MAX_GEO_BYTES) {
            if let Some(code) = parse_trace_loc(&body) {
                return Some(code == "CN");
            }
        }
    }

    if let Some(body) = fetch_short_text(&geo_agent, "https://ipinfo.io/country", MAX_GEO_BYTES) {
        if let Some(code) = parse_ipinfo_country(&body) {
            return Some(code == "CN");
        }
    }

    if let Some(body) = fetch_short_text(
        &geo_agent,
        "https://www.qualcomm.cn/cdn-cgi/trace",
        MAX_GEO_BYTES,
    ) {
        if let Some(code) = parse_trace_loc(&body) {
            return Some(code == "CN");
        }
    }

    if let Some(body) = fetch_short_text(&geo_agent, "https://myip.ipip.net", MAX_GEO_BYTES) {
        if let Some(is_cn) = parse_ipip_is_mainland_cn(&body) {
            return Some(is_cn);
        }
    }

    None
}

fn try_resolve_via_redirect(
    no_redir: &ureq::Agent,
    repo: &str,
    proxy: Option<&str>,
) -> Result<String, String> {
    let latest_url = format_github_url(proxy, &format!("https://github.com/{repo}/releases/latest"));
    match no_redir.get(&latest_url).call() {
        Ok(resp) | Err(ureq::Error::Status(_, resp)) => {
            let status = resp.status();
            if matches!(status, 301 | 302 | 303 | 307 | 308) {
                if let Some(loc) = resp.header("location") {
                    if let Some(tag) = extract_tag_from_location(loc) {
                        if parse_semver(tag.trim_start_matches(['v', 'V'])).is_some() {
                            return Ok(tag);
                        }
                        Err(format!("ignoring non-semver release tag '{tag}'"))
                    } else {
                        Err(format!("cannot extract release tag from Location '{loc}'"))
                    }
                } else {
                    Err("missing Location header on releases/latest redirect".to_string())
                }
            } else {
                Err(format!("unexpected status {status} from {latest_url}"))
            }
        }
        Err(e) => Err(format!("request error on {latest_url}: {e}")),
    }
}

fn try_resolve_via_atom(
    api_agent: &ureq::Agent,
    repo: &str,
    proxy: Option<&str>,
) -> Result<String, String> {
    let atom_url = format_github_url(proxy, &format!("https://github.com/{repo}/releases.atom"));
    let atom_resp = api_agent
        .get(&atom_url)
        .set("Accept", "application/atom+xml, application/xml, text/xml")
        .call()
        .map_err(|e| format!("atom feed error: {e}"))?;
    let mut buf = Vec::with_capacity(8192);
    atom_resp
        .into_reader()
        .take(MAX_ATOM_BYTES as u64 + 1)
        .read_to_end(&mut buf)
        .map_err(|e| format!("atom feed read failed: {e}"))?;
    if buf.len() > MAX_ATOM_BYTES {
        return Err("atom feed exceeds size limit".to_string());
    }
    let xml = String::from_utf8_lossy(&buf);
    extract_tag_from_releases_atom(&xml, repo)
        .ok_or_else(|| "atom feed returned no valid semver release tag".to_string())
}

fn try_resolve_via_api(
    api_agent: &ureq::Agent,
    repo: &str,
    proxy: Option<&str>,
) -> Result<String, String> {
    let api_url = format_github_url(
        proxy,
        &format!("https://api.github.com/repos/{repo}/releases/latest"),
    );
    let api_resp = api_agent
        .get(&api_url)
        .set("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| format!("API error: {e}"))?;
    let mut buf = Vec::with_capacity(4096);
    api_resp
        .into_reader()
        .take(MAX_RELEASE_JSON_BYTES as u64 + 1)
        .read_to_end(&mut buf)
        .map_err(|e| format!("API read failed: {e}"))?;
    if buf.len() > MAX_RELEASE_JSON_BYTES {
        return Err("API response exceeds size limit".to_string());
    }
    let json_text = String::from_utf8_lossy(&buf);
    extract_tag_from_release_json(&json_text)
        .ok_or_else(|| "API returned no valid semver tag_name".to_string())
}

fn resolve_latest_tag_from_source(
    no_redir: &ureq::Agent,
    api_agent: &ureq::Agent,
    repo: &str,
    proxy: Option<&str>,
) -> Result<String, String> {
    // Public GitHub mirrors commonly serve their own homepage on /releases/latest and hit
    // GitHub's 60 req/hr shared-IP 403 limit on api.github.com, whereas /releases.atom is
    // unthrottled and proxied cleanly by gh-proxy.com / edgeone.gh-proxy.org / gh-proxy.org.
    if proxy.is_some() {
        let atom_err = match try_resolve_via_atom(api_agent, repo, proxy) {
            Ok(tag) => return Ok(tag),
            Err(e) => e,
        };
        let redir_err = match try_resolve_via_redirect(no_redir, repo, proxy) {
            Ok(tag) => return Ok(tag),
            Err(e) => e,
        };
        try_resolve_via_api(api_agent, repo, proxy)
            .map_err(|api_err| format!("{atom_err}; {redir_err}; {api_err}"))
    } else {
        let redir_err = match try_resolve_via_redirect(no_redir, repo, proxy) {
            Ok(tag) => return Ok(tag),
            Err(e) => e,
        };
        let atom_err = match try_resolve_via_atom(api_agent, repo, proxy) {
            Ok(tag) => return Ok(tag),
            Err(e) => e,
        };
        try_resolve_via_api(api_agent, repo, proxy)
            .map_err(|api_err| format!("{redir_err}; {atom_err}; {api_err}"))
    }
}

fn download_and_verify_from_source(
    sums_agent: &ureq::Agent,
    dl_agent: &ureq::Agent,
    repo: &str,
    tag: &str,
    expected_version: &str,
    asset: &str,
    proxy: Option<&str>,
    tmp_path: &Path,
) -> Result<(), String> {
    let _ = fs::remove_file(tmp_path);

    let sums_url = format_github_url(
        proxy,
        &format!("https://github.com/{repo}/releases/download/{tag}/SHA256SUMS.txt"),
    );
    let sums_resp = sums_agent
        .get(&sums_url)
        .call()
        .map_err(|e| format!("failed to fetch SHA256SUMS.txt: {e}"))?;
    let mut sums_buf = Vec::with_capacity(512);
    sums_resp
        .into_reader()
        .take(MAX_CHECKSUMS_BYTES as u64 + 1)
        .read_to_end(&mut sums_buf)
        .map_err(|e| format!("failed reading SHA256SUMS.txt: {e}"))?;
    if sums_buf.len() > MAX_CHECKSUMS_BYTES {
        return Err("SHA256SUMS.txt exceeds size limit".to_string());
    }
    let sums_txt = String::from_utf8_lossy(&sums_buf);
    let expected_sha = parse_sha256_for_asset(&sums_txt, asset)
        .ok_or_else(|| format!("SHA-256 entry for {asset} not found in SHA256SUMS.txt"))?;

    let asset_url = format_github_url(
        proxy,
        &format!("https://github.com/{repo}/releases/download/{tag}/{asset}"),
    );
    let asset_resp = dl_agent
        .get(&asset_url)
        .call()
        .map_err(|e| format!("failed to download {asset}: {e}"))?;

    let computed_sha = {
        let mut reader = asset_resp.into_reader();
        let mut file = File::create(tmp_path)
            .map_err(|e| format!("cannot create {}: {e}", tmp_path.display()))?;
        let mut hasher = Sha256::new();
        let mut chunk = [0u8; 16384];
        let mut total_bytes: usize = 0;
        let mut elf_hdr = [0u8; 20];

        loop {
            let n = reader
                .read(&mut chunk)
                .map_err(|e| format!("download read error: {e}"))?;
            if n == 0 {
                break;
            }
            if total_bytes + n > MAX_BINARY_BYTES {
                return Err("downloaded binary exceeds 16 MiB safety limit".to_string());
            }
            for (i, &b) in chunk[..n].iter().enumerate() {
                let pos = total_bytes + i;
                if pos < elf_hdr.len() {
                    elf_hdr[pos] = b;
                }
            }
            total_bytes += n;
            hasher.update(&chunk[..n]);
            file.write_all(&chunk[..n])
                .map_err(|e| format!("failed writing temp binary: {e}"))?;
        }

        if total_bytes < elf_hdr.len() || elf_hdr[0..4] != [0x7f, b'E', b'L', b'F'] {
            return Err("downloaded file is not a valid Linux ELF binary".to_string());
        }
        if elf_hdr[4] != 2 || elf_hdr[5] != 1 {
            return Err("downloaded ELF binary is not 64-bit little-endian".to_string());
        }
        if let Some(want_machine) = expected_elf_machine() {
            let got_machine = u16::from_le_bytes([elf_hdr[18], elf_hdr[19]]);
            if got_machine != want_machine {
                return Err(format!(
                    "downloaded ELF architecture mismatch (expected e_machine={want_machine}, got {got_machine})"
                ));
            }
        }
        file.sync_all()
            .map_err(|e| format!("failed syncing temp binary: {e}"))?;
        hasher.finalize_hex()
    };

    if computed_sha != expected_sha {
        return Err(format!(
            "SHA-256 verification failed (expected {expected_sha}, got {computed_sha})"
        ));
    }

    fs::set_permissions(tmp_path, Permissions::from_mode(0o755))
        .map_err(|e| format!("chmod failed: {e}"))?;

    smoke_test_binary(tmp_path, expected_version)?;
    Ok(())
}

pub fn check_and_install(
    repo: &str,
    current_version: &str,
    policy: &ProxyPolicy,
    cached_cn: &mut Option<bool>,
) -> Result<UpdateOutcome, String> {
    let clean_repo = repo.trim();
    if !is_valid_repo(clean_repo) {
        return Err(format!("invalid update repo slug: {clean_repo}"));
    }

    let asset = asset_for_arch().ok_or_else(|| {
        format!(
            "unsupported architecture for self-update: {}",
            std::env::consts::ARCH
        )
    })?;

    let ua = concat!("pulse-probe/", env!("CARGO_PKG_VERSION"));

    let detected_cn = match policy {
        ProxyPolicy::Auto => {
            if cached_cn.is_none() {
                *cached_cn = detect_is_china_mainland(ua);
                if matches!(*cached_cn, Some(true)) {
                    eprintln!(
                        "pulse-probe: updater detected China Mainland region, enabling GitHub mirror fallback"
                    );
                }
            }
            *cached_cn
        }
        _ => None,
    };

    let sources = build_source_list(policy, detected_cn);

    let no_redir = ureq::AgentBuilder::new()
        .user_agent(ua)
        .redirects(0)
        .max_idle_connections(0)
        .timeout(Duration::from_secs(12))
        .timeout_connect(Duration::from_secs(5))
        .timeout_read(Duration::from_secs(8))
        .build();

    let api_agent = ureq::AgentBuilder::new()
        .user_agent(ua)
        .redirects(3)
        .max_idle_connections(0)
        .timeout(Duration::from_secs(15))
        .timeout_connect(Duration::from_secs(5))
        .timeout_read(Duration::from_secs(10))
        .build();

    let mut resolved: Option<(usize, String)> = None;
    let mut last_tag_err = String::new();
    for (idx, src) in sources.iter().enumerate() {
        match resolve_latest_tag_from_source(&no_redir, &api_agent, clean_repo, src.as_deref()) {
            Ok(tag) => {
                resolved = Some((idx, tag));
                break;
            }
            Err(err) => {
                if sources.len() > 1 {
                    eprintln!(
                        "pulse-probe: release check via {} failed ({err})",
                        source_label(src.as_deref())
                    );
                }
                last_tag_err = err;
            }
        }
    }

    let Some((preferred_idx, tag)) = resolved else {
        return Err(format!("failed to check latest release: {last_tag_err}"));
    };

    let remote_ver = tag.trim_start_matches(['v', 'V']);
    if parse_semver(remote_ver).is_none() {
        return Err(format!("ignoring non-semver release tag '{tag}'"));
    }
    if !is_newer_version(current_version, remote_ver) {
        return Ok(UpdateOutcome::UpToDate(remote_ver.to_string()));
    }

    let exe_path = resolve_current_exe()?;
    let parent_dir = exe_path
        .parent()
        .ok_or_else(|| "cannot resolve executable parent directory".to_string())?;

    let sums_agent = ureq::AgentBuilder::new()
        .user_agent(ua)
        .redirects(5)
        .max_idle_connections(0)
        .timeout(Duration::from_secs(15))
        .timeout_connect(Duration::from_secs(8))
        .timeout_read(Duration::from_secs(10))
        .build();

    let dl_agent = ureq::AgentBuilder::new()
        .user_agent(ua)
        .redirects(5)
        .max_idle_connections(0)
        .timeout(Duration::from_secs(90))
        .timeout_connect(Duration::from_secs(10))
        .timeout_read(Duration::from_secs(30))
        .build();

    let tmp_path = parent_dir.join(format!(".pulse-probe.update.{}.tmp", std::process::id()));
    let _ = fs::remove_file(&tmp_path);
    let mut tmp_guard = TempFileGuard::new(tmp_path.clone());

    let mut downloaded = false;
    let mut last_dl_err = String::new();
    for offset in 0..sources.len() {
        let idx = (preferred_idx + offset) % sources.len();
        let src = sources[idx].as_deref();
        match download_and_verify_from_source(
            &sums_agent,
            &dl_agent,
            clean_repo,
            &tag,
            remote_ver,
            asset,
            src,
            &tmp_path,
        ) {
            Ok(()) => {
                if let Some(proxy) = src {
                    eprintln!("pulse-probe: verified v{remote_ver} binary via {proxy}");
                }
                downloaded = true;
                break;
            }
            Err(err) => {
                let _ = fs::remove_file(&tmp_path);
                if sources.len() > 1 {
                    eprintln!(
                        "pulse-probe: update download via {} failed ({err})",
                        source_label(src)
                    );
                }
                last_dl_err = err;
            }
        }
    }

    if !downloaded {
        return Err(format!("failed to download verified {asset}: {last_dl_err}"));
    }

    fs::rename(&tmp_path, &exe_path)
        .map_err(|e| format!("failed replacing {}: {e}", exe_path.display()))?;
    tmp_guard.disarm();

    Ok(UpdateOutcome::Updated {
        version: remote_ver.to_string(),
        exe_path,
    })
}

/// Replace current process image in-place using `execv`, preserving exact PID.
pub fn exec_self(exe_path: &Path) -> Result<(), String> {
    let exe_cstr = CString::new(exe_path.as_os_str().as_bytes())
        .map_err(|_| "executable path contains NUL byte".to_string())?;

    let mut argv_cstrs: Vec<CString> = Vec::new();
    for (idx, arg) in std::env::args_os().enumerate() {
        let bytes = arg.as_bytes();
        let cstr = CString::new(bytes).map_err(|_| "process arg contains NUL byte".to_string())?;
        if idx == 0 && bytes.is_empty() {
            argv_cstrs.push(exe_cstr.clone());
        } else {
            argv_cstrs.push(cstr);
        }
    }
    if argv_cstrs.is_empty() {
        argv_cstrs.push(exe_cstr.clone());
    }

    let mut ptrs: Vec<*const libc::c_char> = argv_cstrs
        .iter()
        .map(|s| CStr::as_ptr(s))
        .collect();
    ptrs.push(std::ptr::null());

    unsafe {
        libc::execv(exe_cstr.as_ptr(), ptrs.as_ptr());
    }
    let err = std::io::Error::last_os_error();
    Err(format!("execv failed: {err}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sha256_once(data: &[u8]) -> String {
        let mut h = Sha256::new();
        h.update(data);
        h.finalize_hex()
    }

    #[test]
    fn test_sha256_nist_vectors() {
        assert_eq!(
            sha256_once(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_once(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            sha256_once(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );
    }

    #[test]
    fn test_semver_comparison() {
        assert_eq!(parse_semver("1.0.0"), Some((1, 0, 0)));
        assert_eq!(parse_semver("v2.10.3"), Some((2, 10, 3)));
        assert_eq!(parse_semver("v1.2.3-rc1"), None);
        assert_eq!(parse_semver("1.2"), None);
        assert!(is_newer_version("1.0.0", "1.0.1"));
        assert!(is_newer_version("1.0.9", "1.1.0"));
        assert!(is_newer_version("1.9.9", "2.0.0"));
        assert!(!is_newer_version("1.1.0", "1.1.0"));
        assert!(!is_newer_version("1.2.0", "1.1.9"));
        assert!(!is_newer_version("1.0.0", "1.1.0-beta.1"));
    }

    #[test]
    fn test_extract_tag_and_checksums() {
        assert_eq!(
            extract_tag_from_location("https://github.com/yvbai233/prts-beacon/releases/tag/v1.1.0"),
            Some("v1.1.0".to_string())
        );
        assert_eq!(
            extract_tag_from_location("/https://github.com/yvbai233/prts-beacon/releases/tag/v1.2.0"),
            Some("v1.2.0".to_string())
        );
        assert_eq!(
            extract_tag_from_location("/owner/repo/releases/tag/v2.0.0?foo=1"),
            Some("v2.0.0".to_string())
        );
        let sums = "B0E7D8226AA6187016EB23E49F67FD42DBA7F87B0D478137EEE48199D9C2BA51  pulse-probe-linux-amd64\ne5b545e7b441276c70ce9371272d1d7da8ede0be33ada30a97a0cc7ea7529556 *./pulse-probe-linux-arm64\n";
        assert_eq!(
            parse_sha256_for_asset(sums, "pulse-probe-linux-amd64"),
            Some("b0e7d8226aa6187016eb23e49f67fd42dba7f87b0d478137eee48199d9c2ba51".to_string())
        );
        assert_eq!(
            parse_sha256_for_asset(sums, "pulse-probe-linux-arm64"),
            Some("e5b545e7b441276c70ce9371272d1d7da8ede0be33ada30a97a0cc7ea7529556".to_string())
        );
        assert_eq!(parse_sha256_for_asset(sums, "other"), None);
    }

    #[test]
    fn test_parse_update_epoch_and_repo() {
        assert_eq!(parse_update_epoch("{\"ok\":true}"), None);
        assert_eq!(parse_update_epoch("{\"ok\":true,\"update_epoch\":1796800123456}"), Some(1796800123456));
        assert_eq!(parse_update_epoch("{\"ok\":true, \"update_epoch\" : 42 }"), Some(42));
        assert!(is_valid_repo("yvbai233/prts-beacon"));
        assert!(!is_valid_repo("yvbai233"));
        assert!(!is_valid_repo("a/b/c"));
        assert!(!is_valid_repo("../bad"));
        assert!(!is_valid_repo("a/b?x=1"));
    }

    #[test]
    fn test_proxy_policy_and_source_list() {
        assert_eq!(
            normalize_proxy_prefix("https://gh-proxy.com///"),
            Some("https://gh-proxy.com".to_string())
        );
        assert_eq!(
            normalize_proxy_prefix("https://My.Proxy/Path/"),
            Some("https://My.Proxy/Path".to_string())
        );
        assert_eq!(normalize_proxy_prefix("ftp://bad.test"), None);
        assert_eq!(normalize_proxy_prefix("https:///"), None);
        assert_eq!(normalize_proxy_prefix("https://bad host.test"), None);
        assert_eq!(normalize_proxy_prefix("https://bad'quote.test"), None);

        assert_eq!(parse_proxy_policy(None, None), Ok(ProxyPolicy::Auto));
        assert_eq!(
            parse_proxy_policy(Some("none"), Some("true")),
            Ok(ProxyPolicy::DirectOnly)
        );
        assert_eq!(
            parse_proxy_policy(Some("https://My.Proxy/Path/"), Some("false")),
            Ok(ProxyPolicy::Custom("https://My.Proxy/Path".to_string()))
        );
        assert_eq!(
            parse_proxy_policy(Some("https://wget.la/"), Some("true")),
            Ok(ProxyPolicy::PreferredWithMirrors(
                "https://wget.la".to_string()
            ))
        );
        assert_eq!(
            parse_proxy_policy(Some("auto"), Some("true")),
            Ok(ProxyPolicy::ForceMirrors)
        );
        assert_eq!(
            parse_proxy_policy(None, Some("false")),
            Ok(ProxyPolicy::DirectOnly)
        );
        assert!(parse_proxy_policy(Some("not-a-url"), None).is_err());
        assert!(parse_proxy_policy(None, Some("maybe")).is_err());
        assert!(parse_proxy_policy(Some("https://wget.la"), Some("maybe")).is_err());

        let cn_sources = build_source_list(&ProxyPolicy::Auto, Some(true));
        assert_eq!(cn_sources.len(), DEFAULT_CN_PROXIES.len() + 1);
        assert_eq!(
            cn_sources.first().unwrap().as_deref(),
            Some("https://gh-proxy.com")
        );
        assert_eq!(cn_sources.last().unwrap(), &None);

        let pref_sources = build_source_list(
            &ProxyPolicy::PreferredWithMirrors("https://wget.la".to_string()),
            None,
        );
        assert_eq!(pref_sources.len(), DEFAULT_CN_PROXIES.len() + 1);
        assert_eq!(pref_sources[0].as_deref(), Some("https://wget.la"));
        assert_eq!(pref_sources[1].as_deref(), Some("https://gh-proxy.com"));
        assert_eq!(pref_sources.last().unwrap(), &None);
        assert_eq!(
            pref_sources
                .iter()
                .filter(|s| s.as_deref() == Some("https://wget.la"))
                .count(),
            1
        );

        assert_eq!(
            build_source_list(&ProxyPolicy::Auto, Some(false)),
            vec![None]
        );

        let unknown_sources = build_source_list(&ProxyPolicy::Auto, None);
        assert_eq!(unknown_sources.len(), DEFAULT_CN_PROXIES.len() + 1);
        assert_eq!(unknown_sources.first().unwrap(), &None);
        assert_eq!(unknown_sources[1].as_deref(), Some("https://gh-proxy.com"));

        assert_eq!(
            build_source_list(&ProxyPolicy::Custom("https://p.test".to_string()), Some(true)),
            vec![Some("https://p.test".to_string())]
        );
        assert_eq!(
            format_github_url(Some("https://gh-proxy.com"), "https://github.com/a/b"),
            "https://gh-proxy.com/https://github.com/a/b"
        );
        assert_eq!(
            format_github_url(None, "https://github.com/a/b"),
            "https://github.com/a/b"
        );
    }

    #[test]
    fn test_geo_parsers_and_release_json_tag() {
        assert_eq!(
            parse_trace_loc("fl=1\r\nloc=cn\r\ncolo=TNA\r\n"),
            Some("CN".to_string())
        );
        assert_eq!(parse_trace_loc("loc=HK\n"), Some("HK".to_string()));
        assert_eq!(parse_trace_loc("loc=XX\n"), None);
        assert_eq!(parse_trace_loc("loc=T1\n"), None);

        assert_eq!(parse_ipinfo_country("CN\r\n"), Some("CN".to_string()));
        assert_eq!(parse_ipinfo_country("SG\n"), Some("SG".to_string()));
        assert_eq!(parse_ipinfo_country("XX"), None);
        assert_eq!(parse_ipinfo_country("<html>err</html>"), None);

        assert_eq!(
            parse_ipip_is_mainland_cn("当前 IP：1.2.3.4  来自于：中国 广东 深圳  电信"),
            Some(true)
        );
        assert_eq!(
            parse_ipip_is_mainland_cn("当前 IP：1.2.3.4  来自于：中国 香港  电讯盈科"),
            Some(false)
        );
        assert_eq!(
            parse_ipip_is_mainland_cn("当前 IP：1.2.3.4  来自于：中国 澳门  CTM"),
            Some(false)
        );
        assert_eq!(
            parse_ipip_is_mainland_cn("当前 IP：1.2.3.4  来自于：中国 台湾  中华电信"),
            Some(false)
        );
        assert_eq!(
            parse_ipip_is_mainland_cn("当前 IP：1.2.3.4  来自于：新加坡 新加坡"),
            Some(false)
        );
        assert_eq!(
            parse_ipip_is_mainland_cn("<html>Your IP is blocked</html>"),
            None
        );

        assert_eq!(
            extract_tag_from_release_json("{\"id\":1,\"tag_name\" : \"v1.3.0\",\"draft\":false}"),
            Some("v1.3.0".to_string())
        );
        assert_eq!(
            extract_tag_from_release_json("{\"tag_name\":\"v1.3.0-rc1\"}"),
            None
        );
        assert_eq!(
            extract_tag_from_release_json("{\"note\":\"mentions \\\"tag_name\\\"\",\"tag_name\":\"v2.0.1\"}"),
            Some("v2.0.1".to_string())
        );

        let atom = concat!(
            "<feed><entry>",
            "<link rel=\"alternate\" type=\"text/html\" href=\"https://github.com/yvbai233/prts-beacon/releases/tag/v2.2.0-rc1\"/>",
            "<content type=\"html\">&lt;a href=\"https://github.com/yvbai233/prts-beacon/releases/tag/v9.9.9\"&gt;</content>",
            "</entry><entry>",
            "<link rel=\"alternate\" type=\"text/html\" href=\"https://github.com/yvbai233/prts-beacon/releases/tag/v2.0.0\"/>",
            "<content type=\"html\">older</content>",
            "</entry><entry>",
            "<link rel=\"alternate\" type=\"text/html\" href=\"https://github.com/yvbai233/prts-beacon/releases/tag/v2.1.0\"/>",
            "<content type=\"html\">latest stable</content>",
            "</entry></feed>"
        );
        assert_eq!(
            extract_tag_from_releases_atom(atom, "yvbai233/prts-beacon"),
            Some("v2.1.0".to_string())
        );
        assert_eq!(
            extract_tag_from_releases_atom(atom, "other/repo"),
            None
        );
        assert_eq!(
            extract_tag_from_releases_atom("<feed></feed>", "yvbai233/prts-beacon"),
            None
        );
    }
}
