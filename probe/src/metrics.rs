use std::ffi::CString;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use crate::json::{
    CpuMetrics, DiskMetrics, MemMetrics, MetricsPayload, NetMetrics, PingMetric, TcpMetrics,
};

const MAX_PROC_READ_BYTES: u64 = 262_144;

pub struct Collector {
    proc_dir: PathBuf,
    rootfs_cstr: CString,
    cgroup_dir: PathBuf,
    net_ignore_prefixes: Vec<String>,
    os_name: String,
    arch: &'static str,
    buf: String,
    prev_total: u64,
    prev_idle: u64,
    has_prev_cpu: bool,
    prev_cg_usec: u64,
    prev_cg_at: Option<Instant>,
    prev_rx: u64,
    prev_tx: u64,
    prev_net_at: Option<Instant>,
}

impl Collector {
    pub fn new(
        proc_dir: PathBuf,
        rootfs_dir: PathBuf,
        os_release_override: Option<PathBuf>,
        net_ignore_prefixes: Vec<String>,
    ) -> Self {
        let os_name = read_os_name(&rootfs_dir, os_release_override);

        let rootfs_str = rootfs_dir.to_string_lossy();
        let rootfs_cstr =
            CString::new(rootfs_str.as_bytes()).unwrap_or_else(|_| CString::new("/").unwrap());

        Self {
            proc_dir,
            rootfs_cstr,
            cgroup_dir: PathBuf::from("/sys/fs/cgroup"),
            net_ignore_prefixes,
            os_name,
            arch: std::env::consts::ARCH,
            buf: String::with_capacity(4096),
            prev_total: 0,
            prev_idle: 0,
            has_prev_cpu: false,
            prev_cg_usec: 0,
            prev_cg_at: None,
            prev_rx: 0,
            prev_tx: 0,
            prev_net_at: None,
        }
    }

    pub fn read_hostname(&mut self) -> String {
        let path = self.proc_dir.join("sys/kernel/hostname");
        if self.read_into_buf(&path) {
            let trimmed = self.buf.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }

        let mut raw = [0u8; 256];
        let rc = unsafe { libc::gethostname(raw.as_mut_ptr() as *mut libc::c_char, raw.len()) };
        if rc == 0 {
            let len = raw.iter().position(|&b| b == 0).unwrap_or(raw.len());
            if let Ok(s) = std::str::from_utf8(&raw[..len]) {
                let trimmed = s.trim();
                if !trimmed.is_empty() {
                    return trimmed.to_string();
                }
            }
        }

        "unknown".to_string()
    }

    /// Take an initial baseline sample for CPU and network delta counters.
    pub fn warmup(&mut self) {
        let _ = self.read_cpu();
        let _ = self.read_net();
    }

    pub fn collect<'a>(
        &'a mut self,
        id: &'a str,
        name: &'a str,
        group: &'a str,
        pings: &'a [PingMetric],
    ) -> MetricsPayload<'a> {
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);

        let (usage, cores) = self.read_cpu();
        let load = self.read_loadavg();
        let uptime = self.read_uptime();
        let mem = self.read_meminfo();
        let disk = self.read_disk();
        let net = self.read_net();
        let tcp = self.read_tcp();

        MetricsPayload {
            id,
            name,
            group,
            ts,
            uptime,
            os: &self.os_name,
            arch: self.arch,
            version: env!("CARGO_PKG_VERSION"),
            cpu: CpuMetrics { usage, cores, load },
            mem,
            disk,
            net,
            tcp,
            pings,
        }
    }

    fn read_into_buf(&mut self, path: &Path) -> bool {
        self.buf.clear();
        let Ok(file) = File::open(path) else {
            return false;
        };
        file.take(MAX_PROC_READ_BYTES)
            .read_to_string(&mut self.buf)
            .is_ok()
    }

    fn read_cpu(&mut self) -> (f64, u32) {
        let path = self.proc_dir.join("stat");
        if !self.read_into_buf(&path) {
            return (0.0, 1);
        }

        let mut total = 0u64;
        let mut idle = 0u64;
        let mut parsed_agg = false;
        let mut cores = 0u32;

        for line in self.buf.lines() {
            if !parsed_agg && line.starts_with("cpu ") {
                let mut idx = 0usize;
                for tok in line.split_whitespace().skip(1) {
                    let val = tok.parse::<u64>().unwrap_or(0);
                    total = total.saturating_add(val);
                    // col 3 = idle, col 4 = iowait
                    if idx == 3 || idx == 4 {
                        idle = idle.saturating_add(val);
                    }
                    idx += 1;
                }
                parsed_agg = true;
            } else if let Some(rest) = line.strip_prefix("cpu") {
                if rest
                    .as_bytes()
                    .first()
                    .is_some_and(|b| b.is_ascii_digit())
                {
                    cores += 1;
                }
            }
        }

        let cores = cores.max(1);
        if !parsed_agg {
            return (0.0, cores);
        }

        let usage = if self.has_prev_cpu && total >= self.prev_total && idle >= self.prev_idle {
            let delta_total = total - self.prev_total;
            let delta_idle = idle - self.prev_idle;
            if delta_total > 0 {
                let busy = delta_total.saturating_sub(delta_idle);
                ((busy as f64) * 100.0 / (delta_total as f64)).clamp(0.0, 100.0)
            } else {
                0.0
            }
        } else {
            0.0
        };

        self.prev_total = total;
        self.prev_idle = idle;
        self.has_prev_cpu = true;

        if let Some((cg_usage, cg_cores)) = self.read_cgroup_cpu(cores) {
            return (cg_usage, cg_cores);
        }

        (usage, cores)
    }

    fn read_cgroup_cpu(&mut self, host_cores: u32) -> Option<(f64, u32)> {
        let max_path = self.cgroup_dir.join("cpu.max");
        if !self.read_into_buf(&max_path) {
            return None;
        }

        let mut parts = self.buf.split_whitespace();
        let quota_tok = parts.next()?;
        if quota_tok == "max" {
            return None;
        }
        let quota = quota_tok.parse::<u64>().ok()?;
        let period = parts.next().and_then(|s| s.parse::<u64>().ok())?;
        if quota == 0 || period == 0 {
            return None;
        }

        let quota_cores = (quota as f64) / (period as f64);
        if quota_cores >= (host_cores as f64) {
            return None;
        }

        let stat_path = self.cgroup_dir.join("cpu.stat");
        if !self.read_into_buf(&stat_path) {
            return None;
        }

        let mut cur_usec: Option<u64> = None;
        for line in self.buf.lines() {
            if let Some(rest) = line.strip_prefix("usage_usec") {
                cur_usec = rest.split_whitespace().next().and_then(|s| s.parse::<u64>().ok());
                break;
            }
        }
        let cur_usec = cur_usec?;
        let now = Instant::now();

        let cg_usage = match self.prev_cg_at {
            Some(prev_at) if cur_usec >= self.prev_cg_usec => {
                let elapsed_usec = now.duration_since(prev_at).as_secs_f64() * 1_000_000.0;
                let capacity_usec = elapsed_usec * quota_cores;
                if capacity_usec > 1.0 {
                    let delta = (cur_usec - self.prev_cg_usec) as f64;
                    ((delta / capacity_usec) * 100.0).clamp(0.0, 100.0)
                } else {
                    0.0
                }
            }
            _ => 0.0,
        };

        self.prev_cg_usec = cur_usec;
        self.prev_cg_at = Some(now);
        let reported_cores = (quota_cores.ceil() as u32).max(1);
        Some((cg_usage, reported_cores))
    }

    fn read_loadavg(&mut self) -> [f64; 3] {
        let path = self.proc_dir.join("loadavg");
        if !self.read_into_buf(&path) {
            return [0.0, 0.0, 0.0];
        }
        let mut it = self.buf.split_whitespace();
        let l1 = it.next().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
        let l5 = it.next().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
        let l15 = it.next().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
        [l1, l5, l15]
    }

    fn read_uptime(&mut self) -> u64 {
        let path = self.proc_dir.join("uptime");
        if !self.read_into_buf(&path) {
            return 0;
        }
        self.buf
            .split_whitespace()
            .next()
            .and_then(|s| s.parse::<f64>().ok())
            .map(|v| if v.is_finite() && v >= 0.0 { v as u64 } else { 0 })
            .unwrap_or(0)
    }

    fn read_meminfo(&mut self) -> MemMetrics {
        let path = self.proc_dir.join("meminfo");
        if !self.read_into_buf(&path) {
            return MemMetrics {
                total: 0,
                used: 0,
                swap_total: 0,
                swap_used: 0,
            };
        }

        let mut mem_total_kb = 0u64;
        let mut mem_avail_kb: Option<u64> = None;
        let mut mem_free_kb = 0u64;
        let mut buffers_kb = 0u64;
        let mut cached_kb = 0u64;
        let mut swap_total_kb = 0u64;
        let mut swap_free_kb = 0u64;

        for line in self.buf.lines() {
            let Some((key, rest)) = line.split_once(':') else {
                continue;
            };
            let val_kb = rest
                .split_whitespace()
                .next()
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(0);
            match key {
                "MemTotal" => mem_total_kb = val_kb,
                "MemAvailable" => mem_avail_kb = Some(val_kb),
                "MemFree" => mem_free_kb = val_kb,
                "Buffers" => buffers_kb = val_kb,
                "Cached" => cached_kb = val_kb,
                "SwapTotal" => swap_total_kb = val_kb,
                "SwapFree" => swap_free_kb = val_kb,
                _ => {}
            }
        }

        let avail_kb = mem_avail_kb
            .unwrap_or_else(|| mem_free_kb.saturating_add(buffers_kb).saturating_add(cached_kb));
        let used_kb = mem_total_kb.saturating_sub(avail_kb);
        let swap_used_kb = swap_total_kb.saturating_sub(swap_free_kb);

        let mut total = mem_total_kb.saturating_mul(1024);
        let mut used = used_kb.saturating_mul(1024);
        let mut swap_total = swap_total_kb.saturating_mul(1024);
        let mut swap_used = swap_used_kb.saturating_mul(1024);

        // Apply cgroup v2 memory limits when running inside a constrained Podman/container cgroup.
        let cg_max_path = self.cgroup_dir.join("memory.max");
        if let Some(cg_max) = self.read_u64_file(&cg_max_path) {
            if cg_max > 0 && (total == 0 || cg_max < total) {
                let cg_curr_path = self.cgroup_dir.join("memory.current");
                if let Some(cg_curr) = self.read_u64_file(&cg_curr_path) {
                    let inactive_file = self.read_cgroup_inactive_file();
                    total = cg_max;
                    used = cg_curr.saturating_sub(inactive_file).min(cg_max);
                }
            }
        }

        let cg_swap_max_path = self.cgroup_dir.join("memory.swap.max");
        if let Some(cg_swap_max) = self.read_u64_file(&cg_swap_max_path) {
            if swap_total == 0 || cg_swap_max < swap_total {
                let cg_swap_curr_path = self.cgroup_dir.join("memory.swap.current");
                if let Some(cg_swap_curr) = self.read_u64_file(&cg_swap_curr_path) {
                    swap_total = cg_swap_max;
                    swap_used = cg_swap_curr.min(cg_swap_max);
                }
            }
        }

        MemMetrics {
            total,
            used,
            swap_total,
            swap_used,
        }
    }

    fn read_u64_file(&mut self, path: &Path) -> Option<u64> {
        if !self.read_into_buf(path) {
            return None;
        }
        let trimmed = self.buf.trim();
        if trimmed == "max" {
            return None;
        }
        trimmed.parse::<u64>().ok()
    }

    fn read_cgroup_inactive_file(&mut self) -> u64 {
        let stat_path = self.cgroup_dir.join("memory.stat");
        if !self.read_into_buf(&stat_path) {
            return 0;
        }
        for line in self.buf.lines() {
            if let Some(rest) = line.strip_prefix("inactive_file ") {
                return rest.trim().parse::<u64>().unwrap_or(0);
            }
        }
        0
    }

    fn read_disk(&self) -> DiskMetrics {
        let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
        let rc = unsafe { libc::statvfs(self.rootfs_cstr.as_ptr(), &mut stat) };
        if rc != 0 {
            return DiskMetrics { total: 0, used: 0 };
        }

        // Cast all fields explicitly to u64 for 32/64-bit musl portability.
        let frsize = stat.f_frsize as u64;
        let bsize = stat.f_bsize as u64;
        let block_size = if frsize > 0 { frsize } else { bsize };
        let blocks = stat.f_blocks as u64;
        let bfree = stat.f_bfree as u64;

        let total = blocks.saturating_mul(block_size);
        let used = blocks.saturating_sub(bfree).saturating_mul(block_size);
        DiskMetrics { total, used }
    }

    fn read_net(&mut self) -> NetMetrics {
        let path = self.proc_dir.join("net/dev");
        let now = Instant::now();
        if !self.read_into_buf(&path) {
            return NetMetrics {
                rx_rate: 0,
                tx_rate: 0,
                rx_total: 0,
                tx_total: 0,
            };
        }

        let mut rx_total = 0u64;
        let mut tx_total = 0u64;

        for line in self.buf.lines().skip(2) {
            let Some((iface, stats)) = line.split_once(':') else {
                continue;
            };
            let iface = iface.trim();
            if iface.is_empty()
                || self
                    .net_ignore_prefixes
                    .iter()
                    .any(|p| !p.is_empty() && iface.starts_with(p))
            {
                continue;
            }

            let mut cols = stats.split_whitespace();
            let rx_bytes = cols.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
            let tx_bytes = cols.nth(7).and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
            rx_total = rx_total.saturating_add(rx_bytes);
            tx_total = tx_total.saturating_add(tx_bytes);
        }

        let (rx_rate, tx_rate) = match self.prev_net_at {
            Some(prev_at) => {
                let elapsed = now.duration_since(prev_at).as_secs_f64();
                if elapsed > 0.05 {
                    let drx = rx_total.saturating_sub(self.prev_rx) as f64;
                    let dtx = tx_total.saturating_sub(self.prev_tx) as f64;
                    ((drx / elapsed) as u64, (dtx / elapsed) as u64)
                } else {
                    (0, 0)
                }
            }
            None => (0, 0),
        };

        self.prev_rx = rx_total;
        self.prev_tx = tx_total;
        self.prev_net_at = Some(now);

        NetMetrics {
            rx_rate,
            tx_rate,
            rx_total,
            tx_total,
        }
    }

    fn read_tcp(&mut self) -> TcpMetrics {
        let path = self.proc_dir.join("net/sockstat");
        if !self.read_into_buf(&path) {
            return TcpMetrics { inuse: 0 };
        }

        for line in self.buf.lines() {
            if let Some(rest) = line.strip_prefix("TCP:") {
                let mut tokens = rest.split_whitespace();
                while let Some(tok) = tokens.next() {
                    if tok == "inuse" {
                        if let Some(val) = tokens.next().and_then(|s| s.parse::<u64>().ok()) {
                            return TcpMetrics { inuse: val };
                        }
                    }
                }
            }
        }

        TcpMetrics { inuse: 0 }
    }
}

fn open_os_release(rootfs_dir: &Path, override_path: Option<PathBuf>) -> Option<File> {
    if let Some(p) = override_path {
        if let Ok(file) = File::open(p) {
            return Some(file);
        }
    }
    let candidates = [
        rootfs_dir.join("etc/os-release"),
        rootfs_dir.join("usr/lib/os-release"),
        PathBuf::from("/etc/os-release"),
        PathBuf::from("/usr/lib/os-release"),
    ];
    for candidate in candidates {
        if let Ok(file) = File::open(candidate) {
            return Some(file);
        }
    }
    None
}

fn read_os_name(rootfs_dir: &Path, override_path: Option<PathBuf>) -> String {
    let Some(file) = open_os_release(rootfs_dir, override_path) else {
        return "Linux".to_string();
    };
    let mut content = String::new();
    if file.take(MAX_PROC_READ_BYTES).read_to_string(&mut content).is_err() {
        return "Linux".to_string();
    }

    let mut name_fallback: Option<String> = None;
    for line in content.lines() {
        let line = line.trim();
        if let Some(val) = line.strip_prefix("PRETTY_NAME=") {
            let cleaned = val.trim_matches('"').trim_matches('\'').trim();
            if !cleaned.is_empty() {
                return cleaned.to_string();
            }
        } else if let Some(val) = line.strip_prefix("NAME=") {
            let cleaned = val.trim_matches('"').trim_matches('\'').trim();
            if !cleaned.is_empty() {
                name_fallback = Some(cleaned.to_string());
            }
        }
    }

    name_fallback.unwrap_or_else(|| "Linux".to_string())
}
