use std::io::Read;
use std::net::Ipv6Addr;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use crate::json::PingMetric;

pub const DEFAULT_PING_TARGETS: &str =
    "中国=101.6.15.130,香港=45.125.0.6,日本=150.65.7.130,美国=64.50.233.100,欧洲=145.220.21.40";
pub const DEFAULT_PING_TIMEOUT_MS: u64 = 2000;

const MAX_PING_TARGETS: usize = 6;
const PING_WINDOW: usize = 20;

pub struct PingTarget {
    name: String,
    target: String,
    history: [bool; PING_WINDOW],
    count: usize,
    cursor: usize,
}

impl PingTarget {
    fn new(name: String, target: String) -> Self {
        Self {
            name,
            target,
            history: [false; PING_WINDOW],
            count: 0,
            cursor: 0,
        }
    }

    fn record(&mut self, ok: bool) -> f64 {
        self.history[self.cursor] = ok;
        self.cursor = (self.cursor + 1) % PING_WINDOW;
        if self.count < PING_WINDOW {
            self.count += 1;
        }
        let fails = self.history[..self.count].iter().filter(|&&hit| !hit).count();
        let pct = (fails as f64) * 100.0 / (self.count as f64);
        (pct * 10.0).round() / 10.0
    }
}

fn normalize_target(addr: &str) -> Option<String> {
    let trimmed = addr.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_whitespace()) {
        return None;
    }

    let host = if let Some(after_open) = trimmed.strip_prefix('[') {
        let end = after_open.find(']')?;
        let inner = &after_open[..end];
        let rest = &after_open[end + 1..];
        if !rest.is_empty() {
            let port_str = rest.strip_prefix(':')?;
            let port: u16 = port_str.parse().ok()?;
            if port == 0 {
                return None;
            }
        }
        inner
    } else if let Some((h, port_str)) = trimmed.split_once(':') {
        if port_str.contains(':') {
            trimmed
        } else {
            let port: u16 = port_str.parse().ok()?;
            if port == 0 {
                return None;
            }
            h
        }
    } else {
        trimmed
    };

    if host.is_empty() || host.starts_with('-') {
        return None;
    }
    if !host
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == ':')
    {
        return None;
    }
    if host.contains(':') && host.parse::<Ipv6Addr>().is_err() {
        return None;
    }

    Some(host.to_string())
}

/// Parse comma-separated ping targets (`LABEL=HOST` or `HOST`, or `none`/`off`).
pub fn parse_targets(raw: &str) -> Vec<PingTarget> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("none")
        || trimmed.eq_ignore_ascii_case("off")
    {
        return Vec::new();
    }

    let mut targets = Vec::new();
    for item in trimmed.split(',') {
        if targets.len() >= MAX_PING_TARGETS {
            break;
        }
        let entry = item.trim();
        if entry.is_empty() {
            continue;
        }

        let (raw_label, raw_addr) = match entry.split_once('=') {
            Some((label, addr)) => (Some(label.trim()), addr.trim()),
            None => (None, entry),
        };

        let Some(normalized) = normalize_target(raw_addr) else {
            continue;
        };

        let label_src = match raw_label {
            Some(l) if !l.is_empty() => l,
            _ => normalized.as_str(),
        };

        let name: String = label_src.chars().take(24).collect();
        let target: String = normalized.chars().take(64).collect();

        if name.is_empty() || targets.iter().any(|t: &PingTarget| t.name == name) {
            continue;
        }

        targets.push(PingTarget::new(name, target));
    }

    targets
}

fn extract_leading_f64(s: &str) -> Option<f64> {
    let trimmed = s.trim_start();
    let end = trimmed
        .find(|c: char| !(c.is_ascii_digit() || c == '.'))
        .unwrap_or(trimmed.len());
    if end == 0 {
        return None;
    }
    let val: f64 = trimmed[..end].parse().ok()?;
    if val.is_finite() && val >= 0.0 {
        Some((val.clamp(0.0, 30000.0) * 100.0).round() / 100.0)
    } else {
        None
    }
}

fn parse_ping_rtt_ms(output: &str) -> Option<f64> {
    for line in output.lines() {
        let lower = line.to_ascii_lowercase();
        if lower.contains("ping statistics") {
            break;
        }
        if let Some(idx) = lower.find("time=").or_else(|| lower.find("time<")) {
            let after = &lower[idx + 5..];
            if let Some(ms) = extract_leading_f64(after) {
                return Some(ms);
            }
        }
    }

    for line in output.lines() {
        if line.contains("min/avg/max") {
            if let Some((_, rhs)) = line.split_once('=') {
                if let Some(stats_tok) = rhs.split_whitespace().next() {
                    if let Some(avg_str) = stats_tok.split('/').nth(1) {
                        if let Some(ms) = extract_leading_f64(avg_str) {
                            return Some(ms);
                        }
                    }
                }
            }
        }
    }

    None
}

fn probe_target(target: &str, timeout: Duration) -> Option<f64> {
    // BusyBox ping -W requires an integer number of seconds.
    let timeout_secs = ((timeout.as_millis() as u64).saturating_add(999) / 1000).clamp(1, 5);
    let timeout_arg = timeout_secs.to_string();

    let mut cmd = Command::new("ping");
    if target.parse::<Ipv6Addr>().is_ok() {
        cmd.arg("-6");
    }
    cmd.args(["-c", "1", "-W", &timeout_arg, target])
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());

    let mut child = cmd.spawn().ok()?;
    let hard_deadline = Duration::from_secs(timeout_secs) + Duration::from_millis(800);
    let start = Instant::now();

    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => {
                if start.elapsed() >= hard_deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return None;
                }
                thread::sleep(Duration::from_millis(25));
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    };

    if !status.success() {
        return None;
    }

    let mut stdout = child.stdout.take()?;
    let mut output = String::new();
    let _ = stdout.take(4096).read_to_string(&mut output);
    parse_ping_rtt_ms(&output)
}

pub struct PingRunner {
    targets: Vec<PingTarget>,
    timeout: Duration,
}

impl PingRunner {
    pub fn new(raw_spec: &str, timeout_ms: u64) -> Self {
        Self {
            targets: parse_targets(raw_spec),
            timeout: Duration::from_millis(timeout_ms.clamp(200, 5000)),
        }
    }

    pub fn is_empty(&self) -> bool {
        self.targets.is_empty()
    }

    pub fn summary(&self) -> String {
        if self.targets.is_empty() {
            return "disabled".to_string();
        }
        self.targets
            .iter()
            .map(|t| format!("{}({})", t.name, t.target))
            .collect::<Vec<_>>()
            .join(",")
    }

    /// Ping all configured hosts concurrently using scoped OS threads.
    pub fn probe_once(&mut self) -> Vec<PingMetric> {
        if self.targets.is_empty() {
            return Vec::new();
        }

        let timeout = self.timeout;
        let rtts: Vec<Option<f64>> = thread::scope(|s| {
            let handles: Vec<_> = self
                .targets
                .iter()
                .map(|t| {
                    let target_addr = t.target.as_str();
                    s.spawn(move || probe_target(target_addr, timeout))
                })
                .collect();

            handles
                .into_iter()
                .map(|h| h.join().ok().flatten())
                .collect()
        });

        let mut out = Vec::with_capacity(self.targets.len());
        for (target, rtt_ms) in self.targets.iter_mut().zip(rtts.into_iter()) {
            let loss = target.record(rtt_ms.is_some());
            out.push(PingMetric {
                name: target.name.clone(),
                target: target.target.clone(),
                rtt_ms,
                loss,
            });
        }
        out
    }
}

pub struct PingMonitor {
    latest: Option<Arc<Mutex<Vec<PingMetric>>>>,
    handle: Option<thread::JoinHandle<()>>,
}

impl PingMonitor {
    /// Run an initial synchronous ping pass and spawn a background thread so 5s reports never stall.
    pub fn start(
        mut runner: PingRunner,
        interval_secs: u64,
        running: &'static AtomicBool,
    ) -> (Self, Vec<PingMetric>) {
        if runner.is_empty() {
            return (
                Self {
                    latest: None,
                    handle: None,
                },
                Vec::new(),
            );
        }

        let initial = runner.probe_once();
        let latest = Arc::new(Mutex::new(initial.clone()));
        let shared = Arc::clone(&latest);
        let cadence = Duration::from_secs(interval_secs.max(5));

        let handle = match thread::Builder::new()
            .name("ping".to_string())
            .stack_size(512 * 1024)
            .spawn(move || {
                let step = Duration::from_millis(200);
                while running.load(Ordering::Acquire) {
                    let sleep_start = Instant::now();
                    while running.load(Ordering::Acquire) {
                        let elapsed = sleep_start.elapsed();
                        if elapsed >= cadence {
                            break;
                        }
                        thread::sleep((cadence - elapsed).min(step));
                    }
                    if !running.load(Ordering::Acquire) {
                        break;
                    }
                    let sample = runner.probe_once();
                    if let Ok(mut guard) = shared.lock() {
                        *guard = sample;
                    }
                }
            }) {
            Ok(h) => Some(h),
            Err(err) => {
                eprintln!("pulse-probe: warning: failed to spawn ping worker ({err})");
                None
            }
        };

        (
            Self {
                latest: Some(latest),
                handle,
            },
            initial,
        )
    }

    pub fn snapshot(&self) -> Vec<PingMetric> {
        match &self.latest {
            Some(lock) => lock.lock().map(|g| g.clone()).unwrap_or_default(),
            None => Vec::new(),
        }
    }

    /// Wait up to `max_wait` for the background ping worker to exit after `RUNNING` is cleared.
    pub fn join_timeout(&mut self, max_wait: Duration) {
        let Some(handle) = self.handle.take() else {
            return;
        };
        let deadline = Instant::now() + max_wait;
        while !handle.is_finished() && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(25));
        }
        if handle.is_finished() {
            let _ = handle.join();
        }
    }
}
