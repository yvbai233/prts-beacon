mod json;
mod metrics;
mod ping;
mod updater;

use std::env;
use std::fs::File;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use metrics::Collector;

static RUNNING: AtomicBool = AtomicBool::new(true);
const WATCHDOG_STALL_SECS: u64 = 120;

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

fn touch_progress(epoch: Instant, last_progress: &AtomicU64) {
    last_progress.store(epoch.elapsed().as_secs(), Ordering::Release);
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

fn sleep_interruptible_with_heartbeat(
    duration: Duration,
    epoch: Instant,
    last_progress: &AtomicU64,
) {
    let start = Instant::now();
    let step = Duration::from_millis(200);
    while RUNNING.load(Ordering::Acquire) {
        touch_progress(epoch, last_progress);
        let elapsed = start.elapsed();
        if elapsed >= duration {
            break;
        }
        let rem = duration - elapsed;
        thread::sleep(rem.min(step));
    }
    touch_progress(epoch, last_progress);
}

fn build_ingest_agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .user_agent(concat!("pulse-probe/", env!("CARGO_PKG_VERSION")))
        // Global timeout is required in ureq 2.x so pooled keep-alive sockets always
        // re-arm SO_RCVTIMEO/SO_SNDTIMEO before reading response headers.
        .timeout(Duration::from_secs(15))
        .timeout_connect(Duration::from_secs(5))
        .timeout_read(Duration::from_secs(10))
        .timeout_write(Duration::from_secs(10))
        .build()
}

fn spawn_watchdog_thread(epoch: Instant, last_progress: Arc<AtomicU64>) {
    if let Err(err) = thread::Builder::new()
        .name("watchdog".to_string())
        .stack_size(256 * 1024)
        .spawn(move || {
            let step = Duration::from_secs(5);
            while RUNNING.load(Ordering::Acquire) {
                thread::sleep(step);
                if !RUNNING.load(Ordering::Acquire) {
                    break;
                }
                let now_s = epoch.elapsed().as_secs();
                let last_s = last_progress.load(Ordering::Acquire);
                let stalled = now_s.saturating_sub(last_s);
                if stalled >= WATCHDOG_STALL_SECS {
                    eprintln!(
                        "pulse-probe: fatal: main reporting loop stalled for {stalled}s, exiting for supervisor restart"
                    );
                    let _ = std::io::stderr().flush();
                    process::exit(1);
                }
            }
        })
    {
        eprintln!("pulse-probe: warning: failed to spawn watchdog worker ({err})");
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

fn parse_bool_env(raw: &str) -> Option<bool> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "1" | "true" | "yes" | "on" => Some(true),
        "0" | "false" | "no" | "off" => Some(false),
        _ => None,
    }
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
    auto_update: Option<bool>,
    update_interval: Option<u64>,
    update_repo: Option<String>,
    update_proxy: Option<String>,
    self_update: bool,
    once: bool,
    print: bool,
}

fn print_usage() {
    eprintln!(
        "pulse-probe {} — lightweight Linux system telemetry agent

USAGE:
  pulse-probe [OPTIONS]

OPTIONS:
  -u, --url <URL>               Panel base URL (env: PANEL_URL)
  -t, --token <TOKEN>           Ingest bearer token (env: INGEST_TOKEN)
      --token-file <PATH>       Read ingest token from file (env: INGEST_TOKEN_FILE)
      --id <ID>                 Unique node ID (env: NODE_ID, default: hostname)
  -n, --name <NAME>             Display name (env: NODE_NAME, default: node ID)
  -g, --group <GROUP>           Group tag (env: NODE_GROUP, default: default)
  -i, --interval <SECS>         Report interval 1..=60s (env: REPORT_INTERVAL_SECS, default: 5)
  -p, --ping <TARGETS>          ICMP ping targets LABEL=HOST,... or 'none' (env: PING_TARGETS)
      --ping-timeout <MS>       Ping timeout 200..=5000ms (env: PING_TIMEOUT_MS, default: 2000)
      --auto-update             Enable background self-update (env: AUTO_UPDATE, default: true)
      --no-auto-update          Disable background self-update
      --update-interval <SECS>  Auto-update check interval 300..=604800s (env: AUTO_UPDATE_INTERVAL_SECS, default: 21600)
      --update-repo <REPO>      GitHub OWNER/REPO for releases (env: UPDATE_REPO, default: yvbai233/prts-beacon)
      --update-proxy <PROXY>    GitHub proxy URL, 'auto', or 'none' (env: UPDATE_PROXY / GH_PROXY, default: auto)
      --self-update             Check and apply update once immediately, then exit
      --once                    Send one sample and exit (for debugging)
      --print                   Collect and print one JSON payload to stdout without sending
  -V, --version                 Print version and exit
  -h, --help                    Print help and exit",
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
            "--auto-update" => {
                if inline_val.is_some() {
                    eprintln!("pulse-probe: {flag} does not take a value");
                    process::exit(2);
                }
                cli.auto_update = Some(true);
            }
            "--no-auto-update" => {
                if inline_val.is_some() {
                    eprintln!("pulse-probe: {flag} does not take a value");
                    process::exit(2);
                }
                cli.auto_update = Some(false);
            }
            "--update-interval" => {
                let raw = inline_val.unwrap_or_else(|| next_val(&mut args, flag));
                match raw.parse::<u64>() {
                    Ok(secs) => cli.update_interval = Some(secs),
                    Err(_) => {
                        eprintln!("pulse-probe: invalid update interval '{raw}'");
                        process::exit(2);
                    }
                }
            }
            "--update-repo" => {
                cli.update_repo = Some(inline_val.unwrap_or_else(|| next_val(&mut args, flag)));
            }
            "--update-proxy" => {
                cli.update_proxy = Some(inline_val.unwrap_or_else(|| next_val(&mut args, flag)));
            }
            "--self-update" => {
                if inline_val.is_some() {
                    eprintln!("pulse-probe: {flag} does not take a value");
                    process::exit(2);
                }
                cli.self_update = true;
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

fn read_response_text(resp: ureq::Response, max_bytes: usize) -> String {
    let mut buf = Vec::with_capacity(max_bytes.min(1024));
    let _ = resp
        .into_reader()
        .take(max_bytes as u64)
        .read_to_end(&mut buf);
    String::from_utf8_lossy(&buf).into_owned()
}

fn read_body_snippet(resp: ureq::Response) -> String {
    let text = read_response_text(resp, 256);
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn spawn_updater_thread(
    repo: String,
    proxy_policy: updater::ProxyPolicy,
    node_id: &str,
    interval_secs: u64,
    force_check: Arc<AtomicBool>,
    restart_exe: Arc<Mutex<Option<PathBuf>>>,
) -> Option<thread::JoinHandle<()>> {
    let jitter = node_id
        .bytes()
        .fold(0u64, |acc, b| acc.wrapping_mul(31).wrapping_add(b as u64))
        % 60;
    let initial_delay = Duration::from_secs(60 + jitter);
    let cadence = Duration::from_secs(interval_secs);

    match thread::Builder::new()
        .name("updater".to_string())
        .stack_size(512 * 1024)
        .spawn(move || {
            let step = Duration::from_millis(500);
            let mut first = true;
            let mut cached_cn: Option<bool> = None;

            while RUNNING.load(Ordering::Acquire) {
                let wait_dur = if first { initial_delay } else { cadence };
                first = false;

                let wait_start = Instant::now();
                let mut forced = false;
                while RUNNING.load(Ordering::Acquire) {
                    if force_check.swap(false, Ordering::AcqRel) {
                        forced = true;
                        break;
                    }
                    let elapsed = wait_start.elapsed();
                    if elapsed >= wait_dur {
                        break;
                    }
                    thread::sleep((wait_dur - elapsed).min(step));
                }

                if !RUNNING.load(Ordering::Acquire) {
                    break;
                }
                if !forced && force_check.swap(false, Ordering::AcqRel) {
                    // Consume any edge flag set right as timer elapsed.
                }

                match updater::check_and_install(
                    &repo,
                    env!("CARGO_PKG_VERSION"),
                    &proxy_policy,
                    &mut cached_cn,
                ) {
                    Ok(updater::UpdateOutcome::UpToDate(_)) => {}
                    Ok(updater::UpdateOutcome::Updated { version, exe_path }) => {
                        eprintln!(
                            "pulse-probe: downloaded & verified v{version}, scheduling seamless restart"
                        );
                        if let Ok(mut guard) = restart_exe.lock() {
                            *guard = Some(exe_path);
                        }
                        break;
                    }
                    Err(err) => {
                        eprintln!("pulse-probe: auto-update check error: {err}");
                    }
                }
            }
        })
    {
        Ok(handle) => Some(handle),
        Err(err) => {
            eprintln!("pulse-probe: warning: failed to spawn updater worker ({err})");
            None
        }
    }
}

fn main() {
    install_signal_handlers();
    let cli = parse_cli();

    let update_repo = match cli.update_repo.or_else(|| env_non_empty("UPDATE_REPO")) {
        Some(r) => {
            if !updater::is_valid_repo(&r) {
                eprintln!("pulse-probe: invalid UPDATE_REPO '{r}' (expected OWNER/REPO)");
                process::exit(2);
            }
            r
        }
        None => updater::DEFAULT_UPDATE_REPO.to_string(),
    };

    let update_proxy_raw = cli
        .update_proxy
        .or_else(|| env_non_empty("UPDATE_PROXY"))
        .or_else(|| env_non_empty("GH_PROXY"));
    let cn_env_raw = env_non_empty("CN");
    let update_proxy_policy = match updater::parse_proxy_policy(
        update_proxy_raw.as_deref(),
        cn_env_raw.as_deref(),
    ) {
        Ok(policy) => policy,
        Err(err) => {
            eprintln!("pulse-probe: {err}");
            process::exit(2);
        }
    };

    if cli.self_update {
        let mut cached_cn = None;
        match updater::check_and_install(
            &update_repo,
            env!("CARGO_PKG_VERSION"),
            &update_proxy_policy,
            &mut cached_cn,
        ) {
            Ok(updater::UpdateOutcome::UpToDate(ver)) => {
                println!(
                    "pulse-probe {} is already up to date (latest: v{ver}).",
                    env!("CARGO_PKG_VERSION")
                );
                return;
            }
            Ok(updater::UpdateOutcome::Updated { version, exe_path }) => {
                println!(
                    "pulse-probe updated to v{version} at {}.",
                    exe_path.display()
                );
                return;
            }
            Err(err) => {
                eprintln!("pulse-probe: self-update failed: {err}");
                process::exit(1);
            }
        }
    }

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

    let auto_update = cli
        .auto_update
        .or_else(|| env_non_empty("AUTO_UPDATE").and_then(|s| parse_bool_env(&s)))
        .unwrap_or(true);
    let update_interval_secs = cli
        .update_interval
        .or_else(|| {
            env_non_empty("AUTO_UPDATE_INTERVAL_SECS").and_then(|s| s.parse::<u64>().ok())
        })
        .unwrap_or(updater::DEFAULT_UPDATE_INTERVAL_SECS)
        .clamp(300, 604_800);

    let ingest_url = format!("{panel_url}/api/ingest");
    let auth_header = format!("Bearer {ingest_token}");

    let ping_runner = ping::PingRunner::new(&ping_spec, ping_timeout_ms);
    let ping_summary = ping_runner.summary();

    let mut agent = build_ingest_agent();

    let force_update_check = Arc::new(AtomicBool::new(false));
    let restart_exe: Arc<Mutex<Option<PathBuf>>> = Arc::new(Mutex::new(None));
    let updater_enabled = auto_update && !cli.once;

    let mut updater_handle = if updater_enabled {
        spawn_updater_thread(
            update_repo.clone(),
            update_proxy_policy.clone(),
            &node_id,
            update_interval_secs,
            Arc::clone(&force_update_check),
            Arc::clone(&restart_exe),
        )
    } else {
        None
    };

    eprintln!(
        "pulse-probe started: version={} id={node_id} name={node_name} group={node_group} interval={interval_secs}s auto_update={updater_enabled} ping={ping_summary} target={ingest_url}",
        env!("CARGO_PKG_VERSION")
    );

    collector.warmup();
    let warmup_start = Instant::now();
    let (mut ping_monitor, once_pings) = if cli.once {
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

    let loop_epoch = Instant::now();
    let last_progress = Arc::new(AtomicU64::new(0));
    if !cli.once {
        spawn_watchdog_thread(loop_epoch, Arc::clone(&last_progress));
    }

    let mut payload_buf = String::with_capacity(1024);
    let mut backoff_secs = 0u64;
    let mut consecutive_transport_errors = 0u32;
    let mut seen_update_epoch: Option<u64> = None;
    let base_interval = Duration::from_secs(interval_secs);

    while RUNNING.load(Ordering::Acquire) {
        touch_progress(loop_epoch, &last_progress);

        if let Some(exe_path) = restart_exe.lock().ok().and_then(|mut g| g.take()) {
            eprintln!("pulse-probe: execv restarting into updated binary...");
            RUNNING.store(false, Ordering::SeqCst);
            if let Some(ref mut monitor) = ping_monitor {
                monitor.join_timeout(Duration::from_secs(3));
            }
            if let Some(handle) = updater_handle.take() {
                let deadline = Instant::now() + Duration::from_secs(1);
                while !handle.is_finished() && Instant::now() < deadline {
                    thread::sleep(Duration::from_millis(20));
                }
                if handle.is_finished() {
                    let _ = handle.join();
                }
            }
            let _ = std::io::stdout().flush();
            let _ = std::io::stderr().flush();
            if let Err(err) = updater::exec_self(&exe_path) {
                eprintln!("pulse-probe: {err}, retrying execv in 250ms...");
                let _ = std::io::stderr().flush();
                thread::sleep(Duration::from_millis(250));
                if let Err(err2) = updater::exec_self(&exe_path) {
                    eprintln!(
                        "pulse-probe: execv retry failed ({err2}), exiting with status 1 for supervisor restart"
                    );
                    let _ = std::io::stderr().flush();
                    process::exit(1);
                }
            }
            break;
        }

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
                consecutive_transport_errors = 0;
                if cli.once {
                    let code = resp.status();
                    let body = read_body_snippet(resp);
                    eprintln!("pulse-probe: ok (HTTP {code}) {body}");
                    return;
                }
                let resp_text = read_response_text(resp, 4096);
                let ep = updater::parse_update_epoch(&resp_text).unwrap_or(0);
                match seen_update_epoch {
                    None => seen_update_epoch = Some(ep),
                    Some(prev) if ep > prev => {
                        seen_update_epoch = Some(ep);
                        if updater_enabled {
                            eprintln!("pulse-probe: update check requested by panel (epoch={ep})");
                            force_update_check.store(true, Ordering::Release);
                        }
                    }
                    _ => {}
                }
                if backoff_secs > 0 {
                    eprintln!("pulse-probe: reconnected to {ingest_url}");
                    backoff_secs = 0;
                }
                let elapsed = tick_start.elapsed();
                if elapsed < base_interval {
                    sleep_interruptible_with_heartbeat(
                        base_interval - elapsed,
                        loop_epoch,
                        &last_progress,
                    );
                }
            }
            Err(ureq::Error::Status(code, resp)) => {
                consecutive_transport_errors = 0;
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
                sleep_interruptible_with_heartbeat(
                    Duration::from_secs(backoff_secs),
                    loop_epoch,
                    &last_progress,
                );
            }
            Err(ureq::Error::Transport(err)) => {
                if cli.once {
                    eprintln!("pulse-probe: ingest transport error ({err})");
                    process::exit(1);
                }
                consecutive_transport_errors = consecutive_transport_errors.saturating_add(1);
                if consecutive_transport_errors >= 2 {
                    agent = build_ingest_agent();
                    consecutive_transport_errors = 0;
                }
                backoff_secs = if backoff_secs == 0 {
                    2
                } else {
                    (backoff_secs * 2).min(30)
                };
                eprintln!("pulse-probe: ingest transport error ({err}), retrying in {backoff_secs}s");
                sleep_interruptible_with_heartbeat(
                    Duration::from_secs(backoff_secs),
                    loop_epoch,
                    &last_progress,
                );
            }
        }
    }

    eprintln!("pulse-probe: shutting down cleanly");
}
