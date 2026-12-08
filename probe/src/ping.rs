use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use crate::json::PingMetric;

pub const DEFAULT_PING_TARGETS: &str = "CF=1.1.1.1:443,AliDNS=223.5.5.5:443,Google=8.8.8.8:443";
pub const DEFAULT_PING_TIMEOUT_MS: u64 = 1500;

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

    if trimmed.starts_with('[') {
        let end = trimmed.find(']')?;
        let host = &trimmed[1..end];
        if host.is_empty() {
            return None;
        }
        let rest = &trimmed[end + 1..];
        if rest.is_empty() {
            Some(format!("[{host}]:443"))
        } else if let Some(port_str) = rest.strip_prefix(':') {
            let port: u16 = port_str.parse().ok()?;
            if port == 0 {
                return None;
            }
            Some(trimmed.to_string())
        } else {
            None
        }
    } else if let Some((host, port_str)) = trimmed.split_once(':') {
        if port_str.contains(':') || host.is_empty() {
            return None;
        }
        let port: u16 = port_str.parse().ok()?;
        if port == 0 {
            return None;
        }
        Some(trimmed.to_string())
    } else {
        Some(format!("{trimmed}:443"))
    }
}

fn derive_label(normalized: &str) -> String {
    if let Some(rest) = normalized.strip_prefix('[') {
        if let Some(end) = rest.find(']') {
            return rest[..end].to_string();
        }
    }
    normalized
        .split(':')
        .next()
        .unwrap_or(normalized)
        .to_string()
}

/// Parse comma-separated TCPing targets (`LABEL=HOST:PORT` or `HOST:PORT`, or `none`/`off`).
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
            Some(l) if !l.is_empty() => l.to_string(),
            _ => derive_label(&normalized),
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

fn probe_target(target: &str, timeout: Duration) -> Option<f64> {
    let addrs: Vec<SocketAddr> = if let Ok(addr) = target.parse::<SocketAddr>() {
        vec![addr]
    } else if let Ok(resolved) = target.to_socket_addrs() {
        resolved.take(4).collect()
    } else {
        return None;
    };

    if addrs.is_empty() {
        return None;
    }

    let deadline_start = Instant::now();
    for addr in addrs {
        let elapsed = deadline_start.elapsed();
        if elapsed >= timeout {
            break;
        }
        let rem = timeout - elapsed;
        let attempt_start = Instant::now();
        if let Ok(stream) = TcpStream::connect_timeout(&addr, rem) {
            let ms = attempt_start.elapsed().as_secs_f64() * 1000.0;
            drop(stream);
            let clamped = if ms.is_finite() {
                ms.clamp(0.0, 30000.0)
            } else {
                0.0
            };
            return Some((clamped * 100.0).round() / 100.0);
        }
    }

    None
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

    /// Probe all configured TCP endpoints concurrently using scoped OS threads.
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
}

impl PingMonitor {
    /// Run an initial synchronous probe and spawn a background thread so 5s reports never stall.
    pub fn start(
        mut runner: PingRunner,
        interval_secs: u64,
        running: &'static AtomicBool,
    ) -> (Self, Vec<PingMetric>) {
        if runner.is_empty() {
            return (Self { latest: None }, Vec::new());
        }

        let initial = runner.probe_once();
        let latest = Arc::new(Mutex::new(initial.clone()));
        let shared = Arc::clone(&latest);
        let cadence = Duration::from_secs(interval_secs.max(5));

        if let Err(err) = thread::Builder::new()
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
            })
        {
            eprintln!("pulse-probe: warning: failed to spawn ping worker ({err})");
        }

        (
            Self {
                latest: Some(latest),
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
}
