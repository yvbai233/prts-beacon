use std::fmt::Write;

pub struct CpuMetrics {
    pub usage: f64,
    pub cores: u32,
    pub load: [f64; 3],
}

pub struct MemMetrics {
    pub total: u64,
    pub used: u64,
    pub swap_total: u64,
    pub swap_used: u64,
}

pub struct DiskMetrics {
    pub total: u64,
    pub used: u64,
}

pub struct NetMetrics {
    pub rx_rate: u64,
    pub tx_rate: u64,
    pub rx_total: u64,
    pub tx_total: u64,
}

pub struct TcpMetrics {
    pub inuse: u64,
}

#[derive(Clone)]
pub struct PingMetric {
    pub name: String,
    pub target: String,
    pub rtt_ms: Option<f64>,
    pub loss: f64,
}

pub struct MetricsPayload<'a> {
    pub id: &'a str,
    pub name: &'a str,
    pub group: &'a str,
    pub ts: u64,
    pub uptime: u64,
    pub os: &'a str,
    pub arch: &'a str,
    pub version: &'a str,
    pub cpu: CpuMetrics,
    pub mem: MemMetrics,
    pub disk: DiskMetrics,
    pub net: NetMetrics,
    pub tcp: TcpMetrics,
    pub pings: &'a [PingMetric],
}

fn push_escaped_str(buf: &mut String, s: &str) {
    buf.push('"');
    for ch in s.chars() {
        match ch {
            '"' => buf.push_str("\\\""),
            '\\' => buf.push_str("\\\\"),
            '\n' => buf.push_str("\\n"),
            '\r' => buf.push_str("\\r"),
            '\t' => buf.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                let _ = write!(buf, "\\u{:04x}", c as u32);
            }
            c => buf.push(c),
        }
    }
    buf.push('"');
}

#[inline]
fn push_f64_2(buf: &mut String, val: f64) {
    let v = if val.is_finite() { val } else { 0.0 };
    let _ = write!(buf, "{v:.2}");
}

/// Serialize a `MetricsPayload` into a reusable `String` buffer without intermediate allocations.
pub fn serialize_payload(p: &MetricsPayload<'_>, buf: &mut String) {
    buf.clear();
    buf.push_str("{\"id\":");
    push_escaped_str(buf, p.id);
    buf.push_str(",\"name\":");
    push_escaped_str(buf, p.name);
    buf.push_str(",\"group\":");
    push_escaped_str(buf, p.group);
    let _ = write!(buf, ",\"ts\":{},\"uptime\":{}", p.ts, p.uptime);
    buf.push_str(",\"os\":");
    push_escaped_str(buf, p.os);
    buf.push_str(",\"arch\":");
    push_escaped_str(buf, p.arch);
    buf.push_str(",\"version\":");
    push_escaped_str(buf, p.version);

    buf.push_str(",\"cpu\":{\"usage\":");
    push_f64_2(buf, p.cpu.usage);
    let _ = write!(buf, ",\"cores\":{},\"load\":[", p.cpu.cores);
    push_f64_2(buf, p.cpu.load[0]);
    buf.push(',');
    push_f64_2(buf, p.cpu.load[1]);
    buf.push(',');
    push_f64_2(buf, p.cpu.load[2]);
    buf.push_str("]}");

    let _ = write!(
        buf,
        ",\"mem\":{{\"total\":{},\"used\":{},\"swap_total\":{},\"swap_used\":{}}}",
        p.mem.total, p.mem.used, p.mem.swap_total, p.mem.swap_used
    );

    let _ = write!(
        buf,
        ",\"disk\":{{\"total\":{},\"used\":{}}}",
        p.disk.total, p.disk.used
    );

    let _ = write!(
        buf,
        ",\"net\":{{\"rx_rate\":{},\"tx_rate\":{},\"rx_total\":{},\"tx_total\":{}}}",
        p.net.rx_rate, p.net.tx_rate, p.net.rx_total, p.net.tx_total
    );

    let _ = write!(buf, ",\"tcp\":{{\"inuse\":{}}}", p.tcp.inuse);

    if !p.pings.is_empty() {
        buf.push_str(",\"pings\":[");
        for (idx, item) in p.pings.iter().enumerate() {
            if idx > 0 {
                buf.push(',');
            }
            buf.push_str("{\"name\":");
            push_escaped_str(buf, &item.name);
            buf.push_str(",\"target\":");
            push_escaped_str(buf, &item.target);
            buf.push_str(",\"rtt_ms\":");
            match item.rtt_ms {
                Some(ms) if ms.is_finite() && ms >= 0.0 => push_f64_2(buf, ms),
                _ => buf.push_str("null"),
            }
            let loss = if item.loss.is_finite() {
                item.loss.clamp(0.0, 100.0)
            } else {
                0.0
            };
            let _ = write!(buf, ",\"loss\":{loss:.1}}}");
        }
        buf.push(']');
    }

    buf.push('}');
}
