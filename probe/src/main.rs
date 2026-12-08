mod json;
mod metrics;
mod ping;

use std::env;
use std::fs::File;
use std::io::Read;
use std::path::PathBuf;
use std::process;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use metrics::Collector;

static RUNNING: AtomicBool = AtomicBool::new(true);

extern "C" fn handle_signal(_sig: libc::c_int) {
    RUNNING.store(false, Ordering::SeqCst);
}

fn install_signal_handlers() {
    unsafe {
        libc::signal(
            libc::SIGTERM,
            handle_signal as *const () as libc::sighandler_t,
        );
        libc::signal(
            libc::SIGINT,
            handle_signal as *const () as libc::sighandler_t,
        );
    }
}

fn sleep_interruptible(duration: Duration) {
    let start = Instant::now();
    let step = Duration::from_millis(200);
    while RUNNING.load(Ordering::Acquire) {
        let elapsed = start.elapsed();
        if elapsed >= duration {
            break;
        }
        let rem = duration - elapsed;
        thread::sleep(rem.min(step));
    }
}

fn sanitize_node_id(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' || ch == '.' {
            out.push(ch);
        } else {
            out.push('-');
        }
    }
    let trimmed = out.trim_matches(|c: char| !c.is_ascii_alphanumeric());
    if trimmed.is_empty() {
        "node".to_string()
    } else {
        trimmed.chars().take(64).collect()
    }
}

fn env_non_empty(key: &str) -> Option<String> {
    env::var(key)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

#[derive(Default)]
struct CliArgs {
    url: Option<String>,
    token: Option<String>,
    token_file: Option<String>,
    id: Option<String>,
    name: Option<String>,
    group: Option<String>,
    interval: Option<u64>,
    pings: Vec<String>,
    ping_timeout_ms: Option<u64>,
    once: bool,
    print: bool,
}

fn print_usage() {
    eprintln!(
        "pulse-probe {} — lightweight Linux system telemetry agent

USAGE:
  pulse-probe [OPTIONS]

OPTIONS:
  -u, --url <URL>          Panel base URL (env: PANEL_URL)
  -t, --token <TOKEN>      Ingest bearer token (env: INGEST_TOKEN)
      --token-file <PATH>  Read ingest token from file (env: INGEST_TOKEN_FILE)
      --id <ID>            Unique node ID (env: NODE_ID, default: hostname)
  -n, --name <NAME>        Display name (env: NODE_NAME, default: node ID)
  -g, --group <GROUP>      Group tag (env: NODE_GROUP, default: default)
  -i, --interval <SECS>    Report interval 1..=60s (env: REPORT_INTERVAL_SECS, default: 5)
  -p, --ping <TARGETS>     ICMP ping targets LABEL=HOST,... or 'none' (env: PING_TARGETS)
      --ping-timeout <MS>  Ping timeout 200..=5000ms, rounded up to seconds (env: PING_TIMEOUT_MS, default: 2000)
      --once               Send one sample and exit (for debugging)
      --print              Collect and print one JSON payload to stdout without sending
  -V, --version            Print version and exit
  -h, --help               Print help and exit",
        env!("CARGO_PKG_VERSION")
    );
}

fn next_val(args: &mut std::iter::Skip<env::Args>, flag: &str) -> String {
    match args.next() {
        Some(v) if !v.trim().is_empty() => v.trim().to_string(),
        _ => {
            eprintln!("pulse-probe: missing value for {flag}");
            process::exit(2);
        }
    }
}

fn parse_cli() -> CliArgs {
    let mut cli = CliArgs::default();
    let mut args = env::args().skip(1);

    while let Some(arg) = args.next() {
        let (flag, inline_val) = match arg.split_once('=') {
            Some((k, v)) if k.starts_with("--") => {
                let trimmed = v.trim();
                if trimmed.is_empty() {
                    eprintln!("pulse-probe: missing value for {k}");
                    process::exit(2);
                }
                (k, Some(trimmed.to_string()))
            }
            _ => (arg.as_str(), None),
        };

        match flag {
            "-h" | "--help" => {
                print_usage();
                process::exit(0);
            }
            "-V" | "--version" => {
                println!("pulse-probe {}", env!("CARGO_PKG_VERSION"));
                process::exit(0);
            }
            "-u" | "--url" => {
                cli.url = Some(inline_val.unwrap_or_else(|| next_val(&mut args, flag)));
            }
            "-t" | "--token" => {
                cli.token = Some(inline_val.unwrap_or_else(|| next_val(&mut args, flag)));
            }
            "--token-file" => {
                cli.token_file = Some(inline_val.unwrap_or_else(|| next_val(&mut args, flag)));
            }
            "--id" => {
                cli.id = Some(inline_val.unwrap_or_else(|| next_val(&mut args, flag)));
            }
            "-n" | "--name" => {
                cli.name = Some(inline_val.unwrap_or_else(|| next_val(&mut args, flag)));
            }
            "-g" | "--group" => {
                cli.group = Some(inline_val.unwrap_or_else(|| next_val(&mut args, flag)));
            }
            "-i" | "--interval" => {
                let raw = inline_val.unwrap_or_else(|| next_val(&mut args, flag));
                match raw.parse::<u64>() {
                    Ok(secs) => cli.interval = Some(secs),
                    Err(_) => {
                        eprintln!("pulse-probe: invalid interval '{raw}'");
                        process::exit(2);
                    }
                }
            }
            "-p" | "--ping" => {
                cli.pings
                    .push(inline_val.unwrap_or_else(|| next_val(&mut args, flag)));
            }
            "--ping-timeout" => {
                let raw = inline_val.unwrap_or_else(|| next_val(&mut args, flag));
                match raw.parse::<u64>() {
                    Ok(ms) => cli.ping_timeout_ms = Some(ms),
                    Err(_) => {
                        eprintln!("pulse-probe: invalid ping timeout '{raw}'");
                        process::exit(2);
                    }
                }
            }
            "--once" => {
                if inline_val.is_some() {
                    eprintln!("pulse-probe: {flag} does not take a value");
                    process::exit(2);
                }
                cli.once = true;
            }
            "--print" => {
                if inline_val.is_some() {
                    eprintln!("pulse-probe: {flag} does not take a value");
                    process::exit(2);
                }
                cli.print = true;
            }
            other => {
                eprintln!("pulse-probe: unknown argument '{other}' (try --help)");
                process::exit(2);
            }
        }
    }

    cli
}

fn load_ingest_token(
    cli_token: Option<String>,
    cli_token_file: Option<String>,
) -> Result<String, &'static str> {
    let token = if let Some(t) = cli_token.or_else(|| env_non_empty("INGEST_TOKEN")) {
        t
    } else if let Some(path) = cli_token_file.or_else(|| env_non_empty("INGEST_TOKEN_FILE")) {
        let mut file = File::open(&path).map_err(|_| "cannot open INGEST_TOKEN_FILE")?;
        let mut content = String::new();
        file.take(1024)
            .read_to_string(&mut content)
            .map_err(|_| "cannot read INGEST_TOKEN_FILE")?;
        let trimmed = content.trim().to_string();
        if trimmed.is_empty() {
            return Err("INGEST_TOKEN_FILE is empty");
        }
        trimmed
    } else {
        return Err("missing ingest token (pass --token or set INGEST_TOKEN / INGEST_TOKEN_FILE)");
    };

    if token.bytes().any(|b| b < 0x20 || b == 0x7f) {
        return Err("INGEST_TOKEN contains invalid control characters");
    }

    Ok(token)
}

fn read_body_snippet(resp: ureq::Response) -> String {
    let mut buf = Vec::with_capacity(256);
    let _ = resp.into_reader().take(256).read_to_end(&mut buf);
    let text = String::from_utf8_lossy(&buf);
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn main() {
    install_signal_handlers();
    let cli = parse_cli();

    let proc_dir = PathBuf::from(env_non_empty("HOST_PROC").unwrap_or_else(|| "/proc".to_string()));
    let rootfs_dir =
        PathBuf::from(env_non_empty("HOST_ROOTFS").unwrap_or_else(|| "/".to_string()));
    let os_release_override = env_non_empty("HOST_OS_RELEASE").map(PathBuf::from);

    let net_ignore_raw = env_non_empty("NET_IGNORE")
        .unwrap_or_else(|| "lo,docker,veth,br-,cni,podman,flannel,cali,tunl".to_string());
    let net_ignore_prefixes: Vec<String> = net_ignore_raw
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    let mut collector = Collector::new(proc_dir, rootfs_dir, os_release_override, net_ignore_prefixes);
    let hostname = collector.read_hostname();

    let node_id = cli
        .id
        .or_else(|| env_non_empty("NODE_ID"))
        .map(|s| sanitize_node_id(&s))
        .unwrap_or_else(|| sanitize_node_id(&hostname));
    let node_name = cli
        .name
        .or_else(|| env_non_empty("NODE_NAME"))
        .unwrap_or_else(|| node_id.clone());
    let node_group = cli
        .group
        .or_else(|| env_non_empty("NODE_GROUP"))
        .unwrap_or_else(|| "default".to_string());

    let ping_spec = if !cli.pings.is_empty() {
        cli.pings.join(",")
    } else {
        env_non_empty("PING_TARGETS").unwrap_or_else(|| ping::DEFAULT_PING_TARGETS.to_string())
    };
    let ping_timeout_ms = cli
        .ping_timeout_ms
        .or_else(|| {
            env_non_empty("PING_TIMEOUT_MS").and_then(|s| s.parse::<u64>().ok())
        })
        .unwrap_or(ping::DEFAULT_PING_TIMEOUT_MS)
        .clamp(200, 5000);

    if cli.print {
        let mut ping_runner = ping::PingRunner::new(&ping_spec, ping_timeout_ms);
        collector.warmup();
        let warmup_start = Instant::now();
        let pings = ping_runner.probe_once();
        let remaining = Duration::from_secs(1).saturating_sub(warmup_start.elapsed());
        if !remaining.is_zero() {
            sleep_interruptible(remaining);
        }
        let mut payload_buf = String::with_capacity(1024);
        let payload = collector.collect(&node_id, &node_name, &node_group, &pings);
        json::serialize_payload(&payload, &mut payload_buf);
        println!("{payload_buf}");
        return;
    }

    let panel_url = match cli.url.or_else(|| env_non_empty("PANEL_URL")) {
        Some(u) if u.starts_with("https://") || u.starts_with("http://") => {
            u.trim_end_matches('/').to_string()
        }
        Some(_) => {
            eprintln!("pulse-probe: PANEL_URL / --url must start with https:// or http://");
            process::exit(2);
        }
        None => {
            eprintln!("pulse-probe: missing panel URL (pass --url or set PANEL_URL)");
            process::exit(2);
        }
    };

    let ingest_token = match load_ingest_token(cli.token, cli.token_file) {
        Ok(t) => t,
        Err(msg) => {
            eprintln!("pulse-probe: {msg}");
            process::exit(2);
        }
    };

    let interval_secs = cli
        .interval
        .or_else(|| {
            env_non_empty("REPORT_INTERVAL_SECS").and_then(|s| s.parse::<u64>().ok())
        })
        .unwrap_or(5)
        .clamp(1, 60);

    let ingest_url = format!("{panel_url}/api/ingest");
    let auth_header = format!("Bearer {ingest_token}");

    let ping_runner = ping::PingRunner::new(&ping_spec, ping_timeout_ms);
    let ping_summary = ping_runner.summary();

    let agent = ureq::AgentBuilder::new()
        .user_agent(concat!("pulse-probe/", env!("CARGO_PKG_VERSION")))
        .timeout_connect(Duration::from_secs(5))
        .timeout_read(Duration::from_secs(10))
        .timeout_write(Duration::from_secs(10))
        .build();

    eprintln!(
        "pulse-probe started: id={node_id} name={node_name} group={node_group} interval={interval_secs}s ping={ping_summary} target={ingest_url}"
    );

    collector.warmup();
    let warmup_start = Instant::now();
    let (ping_monitor, once_pings) = if cli.once {
        let mut runner = ping_runner;
        (None, runner.probe_once())
    } else {
        let (monitor, _) = ping::PingMonitor::start(ping_runner, interval_secs, &RUNNING);
        (Some(monitor), Vec::new())
    };
    let remaining = Duration::from_secs(1).saturating_sub(warmup_start.elapsed());
    if !remaining.is_zero() {
        sleep_interruptible(remaining);
    }

    let mut payload_buf = String::with_capacity(1024);
    let mut backoff_secs = 0u64;
    let base_interval = Duration::from_secs(interval_secs);

    while RUNNING.load(Ordering::Acquire) {
        let tick_start = Instant::now();
        {
            let ping_vec = match &ping_monitor {
                Some(monitor) => monitor.snapshot(),
                None => once_pings.clone(),
            };
            let payload = collector.collect(&node_id, &node_name, &node_group, &ping_vec);
            json::serialize_payload(&payload, &mut payload_buf);
        }

        let res = agent
            .post(&ingest_url)
            .set("Authorization", &auth_header)
            .set("Content-Type", "application/json")
            .send_string(&payload_buf);

        match res {
            Ok(resp) => {
                if cli.once {
                    let code = resp.status();
                    let body = read_body_snippet(resp);
                    eprintln!("pulse-probe: ok (HTTP {code}) {body}");
                    return;
                }
                // Drain body so ureq returns the TLS socket to the Keep-Alive pool.
                let _ = std::io::copy(&mut resp.into_reader().take(4096), &mut std::io::sink());
                if backoff_secs > 0 {
                    eprintln!("pulse-probe: reconnected to {ingest_url}");
                    backoff_secs = 0;
                }
                let elapsed = tick_start.elapsed();
                if elapsed < base_interval {
                    sleep_interruptible(base_interval - elapsed);
                }
            }
            Err(ureq::Error::Status(code, resp)) => {
                let body = read_body_snippet(resp);
                if code == 401 {
                    if body.is_empty() {
                        eprintln!("pulse-probe: unauthorized (HTTP 401 — verify INGEST_TOKEN)");
                    } else {
                        eprintln!(
                            "pulse-probe: unauthorized (HTTP 401 — verify INGEST_TOKEN): {body}"
                        );
                    }
                } else if body.is_empty() {
                    eprintln!("pulse-probe: ingest failed (HTTP {code})");
                } else {
                    eprintln!("pulse-probe: ingest failed (HTTP {code}): {body}");
                }
                if cli.once {
                    process::exit(1);
                }
                backoff_secs = if backoff_secs == 0 {
                    2
                } else {
                    (backoff_secs * 2).min(30)
                };
                eprintln!("pulse-probe: retrying in {backoff_secs}s");
                sleep_interruptible(Duration::from_secs(backoff_secs));
            }
            Err(ureq::Error::Transport(err)) => {
                if cli.once {
                    eprintln!("pulse-probe: ingest transport error ({err})");
                    process::exit(1);
                }
                backoff_secs = if backoff_secs == 0 {
                    2
                } else {
                    (backoff_secs * 2).min(30)
                };
                eprintln!("pulse-probe: ingest transport error ({err}), retrying in {backoff_secs}s");
                sleep_interruptible(Duration::from_secs(backoff_secs));
            }
        }
    }

    eprintln!("pulse-probe: shutting down cleanly");
}
