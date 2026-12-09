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

fn smoke_test_binary(path: &Path) -> Result<(), String> {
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
    if !out.starts_with("pulse-probe ") {
        return Err(format!("unexpected --version output: {}", out.trim()));
    }
    Ok(())
}

pub fn check_and_install(repo: &str, current_version: &str) -> Result<UpdateOutcome, String> {
    let clean_repo = repo.trim();
    if !is_valid_repo(clean_repo) {
        return Err(format!("invalid update repo slug: {clean_repo}"));
    }

    let asset = asset_for_arch()
        .ok_or_else(|| format!("unsupported architecture for self-update: {}", std::env::consts::ARCH))?;

    let ua = concat!("pulse-probe/", env!("CARGO_PKG_VERSION"));

    let no_redir = ureq::AgentBuilder::new()
        .user_agent(ua)
        .redirects(0)
        .timeout_connect(Duration::from_secs(5))
        .timeout_read(Duration::from_secs(10))
        .build();

    let latest_url = format!("https://github.com/{clean_repo}/releases/latest");
    let latest_resp = match no_redir.get(&latest_url).call() {
        Ok(r) => r,
        Err(ureq::Error::Status(_, r)) => r,
        Err(e) => return Err(format!("failed to check latest release: {e}")),
    };

    let status = latest_resp.status();
    if !matches!(status, 301 | 302 | 303 | 307 | 308) {
        return Err(format!("unexpected status {status} from {latest_url}"));
    }
    let location = latest_resp
        .header("location")
        .ok_or_else(|| "missing Location header on releases/latest redirect".to_string())?;
    let tag = extract_tag_from_location(location)
        .ok_or_else(|| format!("cannot extract release tag from Location '{location}'"))?;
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

    let dl_agent = ureq::AgentBuilder::new()
        .user_agent(ua)
        .redirects(5)
        .timeout_connect(Duration::from_secs(10))
        .timeout_read(Duration::from_secs(30))
        .build();

    let sums_url = format!("https://github.com/{clean_repo}/releases/download/{tag}/SHA256SUMS.txt");
    let sums_resp = dl_agent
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

    let tmp_path = parent_dir.join(format!(".pulse-probe.update.{}.tmp", std::process::id()));
    let _ = fs::remove_file(&tmp_path);
    let mut tmp_guard = TempFileGuard::new(tmp_path.clone());

    let asset_url = format!("https://github.com/{clean_repo}/releases/download/{tag}/{asset}");
    let asset_resp = dl_agent
        .get(&asset_url)
        .call()
        .map_err(|e| format!("failed to download {asset}: {e}"))?;

    let computed_sha = {
        let mut reader = asset_resp.into_reader();
        let mut file =
            File::create(&tmp_path).map_err(|e| format!("cannot create {}: {e}", tmp_path.display()))?;
        let mut hasher = Sha256::new();
        let mut chunk = [0u8; 16384];
        let mut total_bytes: usize = 0;
        let mut magic = [0u8; 4];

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
                if total_bytes + i < 4 {
                    magic[total_bytes + i] = b;
                }
            }
            total_bytes += n;
            hasher.update(&chunk[..n]);
            file.write_all(&chunk[..n])
                .map_err(|e| format!("failed writing temp binary: {e}"))?;
        }

        if total_bytes < 4 || magic != [0x7f, b'E', b'L', b'F'] {
            return Err("downloaded file is not a valid Linux ELF binary".to_string());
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

    fs::set_permissions(&tmp_path, Permissions::from_mode(0o755))
        .map_err(|e| format!("chmod failed: {e}"))?;

    smoke_test_binary(&tmp_path)?;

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
}
