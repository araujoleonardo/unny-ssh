use crate::{
    adapters::remote,
    commands::AppState,
    ipc::{AppError, Result},
};
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

const SNAPSHOT_SCRIPT: &str = r#"LC_ALL=C; export LC_ALL
printf '===HOST===\n'
hostname 2>/dev/null || uname -n 2>/dev/null || true
printf '===OS===\n'
uname -srm 2>/dev/null || true
printf '===UPTIME===\n'
cat /proc/uptime 2>/dev/null || true
printf '===LOADAVG===\n'
cat /proc/loadavg 2>/dev/null || uptime 2>/dev/null || true
printf '===CORES===\n'
nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || true
printf '===CPU_MODEL===\n'
awk -F: '/model name|Hardware|Processor/{gsub(/^[ \t]+/, "", $2); print $2; exit}' /proc/cpuinfo 2>/dev/null || sysctl -n machdep.cpu.brand_string 2>/dev/null || true
printf '===CPU_STAT_1===\n'
head -n 1 /proc/stat 2>/dev/null || true
if [ -r /proc/stat ]; then
  sleep 0.25 2>/dev/null || sleep 1
  printf '===CPU_STAT_2===\n'
  head -n 1 /proc/stat 2>/dev/null || true
else
  printf '===CPU_FALLBACK===\n'
  top -l 1 -n 0 2>/dev/null | grep -i "CPU usage" || true
fi
printf '===MEMINFO===\n'
cat /proc/meminfo 2>/dev/null || true
if [ ! -r /proc/meminfo ]; then
  printf '===MEM_FALLBACK===\n'
  sysctl -n hw.memsize 2>/dev/null || true
  vm_stat 2>/dev/null || true
fi
printf '===DISK===\n'
df -P -k 2>/dev/null || df -k 2>/dev/null || true
"#;

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SystemSnapshot {
    pub collected_at_ms: u64,
    pub hostname: String,
    pub os: String,
    pub uptime_seconds: Option<u64>,
    pub cpu: CpuMetrics,
    pub memory: MemoryMetrics,
    pub storage: StorageMetrics,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CpuMetrics {
    pub model: Option<String>,
    pub cores: Option<u32>,
    pub usage_percent: Option<f64>,
    pub user_percent: Option<f64>,
    pub system_percent: Option<f64>,
    pub iowait_percent: Option<f64>,
    pub load_average: Option<[f64; 3]>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryMetrics {
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub available_bytes: u64,
    pub free_bytes: u64,
    pub cached_bytes: u64,
    pub usage_percent: f64,
    pub swap_total_bytes: u64,
    pub swap_used_bytes: u64,
    pub swap_usage_percent: f64,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StorageMetrics {
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub available_bytes: u64,
    pub usage_percent: f64,
    pub disks: Vec<DiskEntry>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DiskEntry {
    pub filesystem: String,
    pub mount_point: String,
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub available_bytes: u64,
    pub usage_percent: f64,
}

pub async fn snapshot(
    state: Arc<AppState>,
    session: Uuid,
    generation: u64,
) -> Result<SystemSnapshot> {
    let cancel = remote::owner(&state, session, generation)?;
    let command = remote::command(&["sh", "-c", SNAPSHOT_SCRIPT], None)?;
    let mut channel = remote::open(&state, session, generation, command, &cancel).await?;

    let output = tokio::select! {
        biased;
        _ = cancel.cancelled() => Err(remote::interrupted()),
        result = tokio::time::timeout(Duration::from_secs(15), async {
            let (mut out, mut err, mut exit) = (Vec::new(), Vec::new(), None);
            while let Some(message) = channel.wait().await {
                match message {
                    russh::ChannelMsg::Data { data } => {
                        if out.len() + err.len() + data.len() > 512 * 1024 {
                            return Err(AppError::new(
                                "LIMIT_REACHED",
                                "A coleta de métricas excedeu o limite de 512 KiB.",
                            ));
                        }
                        out.extend_from_slice(&data);
                    }
                    russh::ChannelMsg::ExtendedData { data, .. } => {
                        if out.len() + err.len() + data.len() > 512 * 1024 {
                            return Err(AppError::new(
                                "LIMIT_REACHED",
                                "A coleta de métricas excedeu o limite de 512 KiB.",
                            ));
                        }
                        err.extend_from_slice(&data);
                    }
                    russh::ChannelMsg::ExitStatus { exit_status } => exit = Some(exit_status),
                    russh::ChannelMsg::Close => break,
                    _ => {}
                }
            }
            Ok(remote::Output {
                stdout: String::from_utf8_lossy(&out).into_owned(),
                stderr: String::from_utf8_lossy(&err).into_owned(),
                exit_code: exit.unwrap_or(0),
            })
        }) => result
            .map_err(|_| AppError::new("TIMEOUT", "A coleta de métricas excedeu 15 segundos."))
            .and_then(|r| r),
    };

    if output.is_err() {
        let _ =
            tokio::time::timeout(Duration::from_secs(1), channel.signal(russh::Sig::TERM)).await;
    }
    let _ = tokio::time::timeout(Duration::from_secs(1), channel.close()).await;
    remote::owner(&state, session, generation)?;

    let output = output?;
    if output.stdout.trim().is_empty() {
        return Err(AppError::new(
            "REMOTE_COMMAND_FAILED",
            "Não foi possível coletar métricas do sistema neste servidor.",
        ));
    }

    let collected_at_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    Ok(parse_snapshot(&output.stdout, collected_at_ms))
}

fn split_sections(raw: &str) -> HashMap<&str, String> {
    let mut sections: HashMap<&str, String> = HashMap::new();
    let mut current: Option<&str> = None;

    for line in raw.lines() {
        let trimmed = line.trim();
        if let Some(name) = trimmed
            .strip_prefix("===")
            .and_then(|s| s.strip_suffix("==="))
            .filter(|s| {
                !s.is_empty()
                    && s.bytes()
                        .all(|b| b.is_ascii_uppercase() || b == b'_' || b.is_ascii_digit())
            })
        {
            current = Some(name);
            sections.entry(name).or_default();
        } else if let Some(key) = current {
            let entry = sections.entry(key).or_default();
            if !entry.is_empty() {
                entry.push('\n');
            }
            entry.push_str(line);
        }
    }

    sections
}

fn round1(value: f64) -> f64 {
    (value.clamp(0.0, 100.0) * 10.0).round() / 10.0
}

fn parse_proc_stat_line(raw: &str) -> Option<[u64; 8]> {
    let line = raw.lines().find(|l| l.starts_with("cpu"))?;
    let mut parts = line.split_whitespace();
    let label = parts.next()?;
    if label != "cpu" {
        return None;
    }
    let mut values = [0u64; 8];
    let mut count = 0;
    for (slot, part) in values.iter_mut().zip(parts) {
        *slot = part.parse::<u64>().ok()?;
        count += 1;
    }
    if count >= 4 { Some(values) } else { None }
}

fn parse_cpu_from_proc_stat(stat1: &str, stat2: &str) -> Option<(f64, f64, f64, f64)> {
    let a = parse_proc_stat_line(stat1)?;
    let b = parse_proc_stat_line(stat2)?;
    let total_a: u64 = a.iter().sum();
    let total_b: u64 = b.iter().sum();
    let total_delta = total_b.saturating_sub(total_a);
    if total_delta == 0 {
        return None;
    }
    let user_delta = b[0].saturating_sub(a[0]) + b[1].saturating_sub(a[1]);
    let sys_delta = b[2].saturating_sub(a[2])
        + b[5].saturating_sub(a[5])
        + b[6].saturating_sub(a[6])
        + b[7].saturating_sub(a[7]);
    let idle_delta = b[3].saturating_sub(a[3]);
    let iowait_delta = b[4].saturating_sub(a[4]);
    let busy_delta = total_delta.saturating_sub(idle_delta + iowait_delta);

    let total = total_delta as f64;
    Some((
        round1((busy_delta as f64 / total) * 100.0),
        round1((user_delta as f64 / total) * 100.0),
        round1((sys_delta as f64 / total) * 100.0),
        round1((iowait_delta as f64 / total) * 100.0),
    ))
}

fn parse_cpu_fallback(raw: &str) -> Option<(f64, f64, f64, f64)> {
    // macOS: "CPU usage: 12.34% user, 5.67% sys, 81.99% idle"
    let line = raw
        .lines()
        .find(|l| l.to_ascii_lowercase().contains("cpu usage"))?;
    let mut user = None;
    let mut sys = None;
    let mut idle = None;
    for chunk in line.split(',') {
        let lower = chunk.to_ascii_lowercase();
        let num = chunk
            .split_whitespace()
            .find_map(|tok| tok.trim_end_matches('%').parse::<f64>().ok());
        if let Some(val) = num {
            if lower.contains("user") {
                user = Some(val);
            } else if lower.contains("sys") {
                sys = Some(val);
            } else if lower.contains("idle") {
                idle = Some(val);
            }
        }
    }
    let u = user?;
    let s = sys?;
    let usage = idle.map(|i| 100.0 - i).unwrap_or(u + s);
    Some((round1(usage), round1(u), round1(s), 0.0))
}

fn parse_loadavg(raw: &str) -> Option<[f64; 3]> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    // Linux /proc/loadavg: "0.42 0.35 0.28 1/234 5678"
    let direct: Vec<f64> = trimmed
        .split_whitespace()
        .take(3)
        .filter_map(|p| p.trim_end_matches(',').parse::<f64>().ok())
        .collect();
    if direct.len() == 3 {
        return Some([direct[0], direct[1], direct[2]]);
    }
    // Fallback `uptime` output: "... load averages: 1.50 1.25 1.10" or "load average: 0.10, 0.20, 0.30"
    let lower = trimmed.to_ascii_lowercase();
    let idx = lower.find("load average")?;
    let after = &trimmed[idx..];
    let colon = after.find(':')?;
    let nums: Vec<f64> = after[colon + 1..]
        .split(|c: char| c.is_whitespace() || c == ',')
        .filter(|s| !s.is_empty())
        .take(3)
        .filter_map(|p| p.parse::<f64>().ok())
        .collect();
    if nums.len() == 3 {
        Some([nums[0], nums[1], nums[2]])
    } else {
        None
    }
}

fn parse_meminfo(raw: &str) -> Option<MemoryMetrics> {
    let mut map: HashMap<&str, u64> = HashMap::new();
    for line in raw.lines() {
        let Some((key, rest)) = line.split_once(':') else {
            continue;
        };
        if let Some(val) = rest
            .split_whitespace()
            .next()
            .and_then(|v| v.parse::<u64>().ok())
        {
            map.insert(key.trim(), val.saturating_mul(1024));
        }
    }
    let total = *map.get("MemTotal")?;
    if total == 0 {
        return None;
    }
    let free = map.get("MemFree").copied().unwrap_or(0);
    let buffers = map.get("Buffers").copied().unwrap_or(0);
    let cached = map.get("Cached").copied().unwrap_or(0);
    let sreclaimable = map.get("SReclaimable").copied().unwrap_or(0);
    let cached_total = buffers.saturating_add(cached).saturating_add(sreclaimable);
    let available = map
        .get("MemAvailable")
        .copied()
        .unwrap_or_else(|| free.saturating_add(cached_total).min(total));
    let used = total.saturating_sub(available);
    let usage_percent = round1((used as f64 / total as f64) * 100.0);

    let swap_total = map.get("SwapTotal").copied().unwrap_or(0);
    let swap_free = map.get("SwapFree").copied().unwrap_or(0);
    let swap_used = swap_total.saturating_sub(swap_free);
    let swap_usage_percent = if swap_total > 0 {
        round1((swap_used as f64 / swap_total as f64) * 100.0)
    } else {
        0.0
    };

    Some(MemoryMetrics {
        total_bytes: total,
        used_bytes: used,
        available_bytes: available,
        free_bytes: free,
        cached_bytes: cached_total,
        usage_percent,
        swap_total_bytes: swap_total,
        swap_used_bytes: swap_used,
        swap_usage_percent,
    })
}

fn parse_mem_fallback(raw: &str) -> Option<MemoryMetrics> {
    // macOS fallback: first line is hw.memsize (bytes), followed by vm_stat
    let mut lines = raw.lines();
    let total = lines.next()?.trim().parse::<u64>().ok()?;
    if total == 0 {
        return None;
    }
    let mut page_size: u64 = 4096;
    let mut free_pages: u64 = 0;
    let mut inactive_pages: u64 = 0;
    let mut speculative_pages: u64 = 0;
    let mut purgeable_pages: u64 = 0;

    for line in lines {
        if line.contains("page size of") {
            if let Some(size) = line
                .split_whitespace()
                .find_map(|tok| tok.parse::<u64>().ok())
            {
                page_size = size;
            }
            continue;
        }
        let Some((key, val)) = line.split_once(':') else {
            continue;
        };
        let pages = val.trim().trim_end_matches('.').parse::<u64>().unwrap_or(0);
        match key.trim() {
            "Pages free" => free_pages = pages,
            "Pages inactive" => inactive_pages = pages,
            "Pages speculative" => speculative_pages = pages,
            "Pages purgeable" => purgeable_pages = pages,
            _ => {}
        }
    }

    let free_bytes = free_pages.saturating_mul(page_size);
    let cached_bytes = inactive_pages
        .saturating_add(speculative_pages)
        .saturating_add(purgeable_pages)
        .saturating_mul(page_size);
    let available_bytes = free_bytes.saturating_add(cached_bytes).min(total);
    let used_bytes = total.saturating_sub(available_bytes);
    let usage_percent = round1((used_bytes as f64 / total as f64) * 100.0);

    Some(MemoryMetrics {
        total_bytes: total,
        used_bytes,
        available_bytes,
        free_bytes,
        cached_bytes,
        usage_percent,
        swap_total_bytes: 0,
        swap_used_bytes: 0,
        swap_usage_percent: 0.0,
    })
}

fn is_pseudo_filesystem(fs: &str, mount: &str) -> bool {
    let fs_lower = fs.to_ascii_lowercase();
    if matches!(
        fs_lower.as_str(),
        "tmpfs"
            | "devtmpfs"
            | "udev"
            | "none"
            | "proc"
            | "sysfs"
            | "cgroup"
            | "cgroup2"
            | "efivarfs"
            | "autofs"
            | "devfs"
            | "squashfs"
            | "overlay"
            | "shm"
            | "nsfs"
            | "mqueue"
            | "debugfs"
            | "tracefs"
            | "fusectl"
            | "configfs"
            | "pstore"
            | "hugetlbfs"
    ) {
        return true;
    }
    if fs_lower.starts_with("map ")
        || fs_lower.starts_with("/dev/loop")
        || mount.starts_with("/snap/")
        || mount.starts_with("/run/")
        || mount.starts_with("/sys/")
        || mount.starts_with("/proc/")
        || mount == "/dev"
        || mount == "/dev/shm"
        || mount == "/run"
    {
        return true;
    }
    false
}

fn parse_disks(raw: &str) -> StorageMetrics {
    let mut disks = Vec::new();
    let mut seen_devices = HashSet::new();
    let mut total_bytes: u64 = 0;
    let mut used_bytes: u64 = 0;
    let mut available_bytes: u64 = 0;

    for line in raw.lines().skip(1) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        // POSIX `df -P -k`: Filesystem 1024-blocks Used Available Capacity Mounted on
        let tokens: Vec<&str> = trimmed.split_whitespace().collect();
        if tokens.len() < 6 {
            continue;
        }
        let filesystem = tokens[0];
        let Ok(blocks_k) = tokens[1].parse::<u64>() else {
            continue;
        };
        let Ok(used_k) = tokens[2].parse::<u64>() else {
            continue;
        };
        let Ok(avail_k) = tokens[3].parse::<u64>() else {
            continue;
        };
        let mount_point = tokens[5..].join(" ");
        if blocks_k == 0 || is_pseudo_filesystem(filesystem, &mount_point) {
            continue;
        }

        let disk_total = blocks_k.saturating_mul(1024);
        let disk_used = used_k.saturating_mul(1024);
        let disk_avail = avail_k.saturating_mul(1024);
        let pct_from_df = tokens[4].trim_end_matches('%').parse::<f64>().ok();
        let usage_percent = pct_from_df.unwrap_or_else(|| {
            if disk_total > 0 {
                round1((disk_used as f64 / disk_total as f64) * 100.0)
            } else {
                0.0
            }
        });

        // Deduplicate bind mounts pointing to the same underlying block device for total aggregation.
        if seen_devices.insert(filesystem.to_string()) {
            total_bytes = total_bytes.saturating_add(disk_total);
            used_bytes = used_bytes.saturating_add(disk_used);
            available_bytes = available_bytes.saturating_add(disk_avail);
        }

        disks.push(DiskEntry {
            filesystem: filesystem.to_string(),
            mount_point,
            total_bytes: disk_total,
            used_bytes: disk_used,
            available_bytes: disk_avail,
            usage_percent: round1(usage_percent),
        });
    }

    // Sort root mount first, then by mount point alphabetically.
    disks.sort_by(|a, b| {
        let a_root = a.mount_point == "/";
        let b_root = b.mount_point == "/";
        b_root
            .cmp(&a_root)
            .then_with(|| a.mount_point.cmp(&b.mount_point))
    });

    let usage_percent = if total_bytes > 0 {
        round1((used_bytes as f64 / total_bytes as f64) * 100.0)
    } else {
        0.0
    };

    StorageMetrics {
        total_bytes,
        used_bytes,
        available_bytes,
        usage_percent,
        disks,
    }
}

pub fn parse_snapshot(raw: &str, collected_at_ms: u64) -> SystemSnapshot {
    let sections = split_sections(raw);
    let get = |name: &str| sections.get(name).map(String::as_str).unwrap_or("");

    let hostname = get("HOST")
        .lines()
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Servidor remoto")
        .to_string();

    let os = get("OS")
        .lines()
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Desconhecido")
        .to_string();

    let uptime_seconds = get("UPTIME")
        .split_whitespace()
        .next()
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|v| v.is_finite() && *v >= 0.0)
        .map(|v| v.floor() as u64);

    let cores = get("CORES")
        .lines()
        .next()
        .and_then(|s| s.trim().parse::<u32>().ok())
        .filter(|c| *c > 0);

    let model = get("CPU_MODEL")
        .lines()
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);

    let load_average = parse_loadavg(get("LOADAVG"));

    let cpu_stats = parse_cpu_from_proc_stat(get("CPU_STAT_1"), get("CPU_STAT_2"))
        .or_else(|| parse_cpu_fallback(get("CPU_FALLBACK")));

    let cpu = CpuMetrics {
        model,
        cores,
        usage_percent: cpu_stats.map(|(u, _, _, _)| u),
        user_percent: cpu_stats.map(|(_, u, _, _)| u),
        system_percent: cpu_stats.map(|(_, _, s, _)| s),
        iowait_percent: cpu_stats.map(|(_, _, _, w)| w),
        load_average,
    };

    let memory = parse_meminfo(get("MEMINFO"))
        .or_else(|| parse_mem_fallback(get("MEM_FALLBACK")))
        .unwrap_or(MemoryMetrics {
            total_bytes: 0,
            used_bytes: 0,
            available_bytes: 0,
            free_bytes: 0,
            cached_bytes: 0,
            usage_percent: 0.0,
            swap_total_bytes: 0,
            swap_used_bytes: 0,
            swap_usage_percent: 0.0,
        });

    let storage = parse_disks(get("DISK"));

    SystemSnapshot {
        collected_at_ms,
        hostname,
        os,
        uptime_seconds,
        cpu,
        memory,
        storage,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_linux_snapshot() {
        let sample = "\
===HOST===
prod-api-01
===OS===
Linux 6.8.0-45-generic x86_64
===UPTIME===
123456.78 490000.12
===LOADAVG===
0.85 0.62 0.44 2/312 9812
===CORES===
4
===CPU_MODEL===
Intel(R) Xeon(R) CPU E5-2680 v4 @ 2.40GHz
===CPU_STAT_1===
cpu  1000 100 500 8000 200 50 50 100 0 0
===CPU_STAT_2===
cpu  1200 100 600 8500 250 50 50 150 0 0
===MEMINFO===
MemTotal:       16384000 kB
MemFree:         2048000 kB
MemAvailable:    8192000 kB
Buffers:          512000 kB
Cached:          5120000 kB
SReclaimable:     512000 kB
SwapTotal:       2097152 kB
SwapFree:        1048576 kB
===DISK===
Filesystem     1024-blocks      Used Available Capacity Mounted on
udev               8150000         0   8150000       0% /dev
tmpfs              1638400      1200   1637200       1% /run
/dev/sda1        104857600  52428800  52428800      50% /
/dev/sda1        104857600  52428800  52428800      50% /var/lib/docker/bind
/dev/sdb1        209715200 104857600 104857600      50% /mnt/data volume
/dev/loop0          102400    102400         0     100% /snap/core/123
";
        let snap = parse_snapshot(sample, 1700000000000);
        assert_eq!(snap.hostname, "prod-api-01");
        assert_eq!(snap.os, "Linux 6.8.0-45-generic x86_64");
        assert_eq!(snap.uptime_seconds, Some(123456));
        assert_eq!(snap.cpu.cores, Some(4));
        assert_eq!(
            snap.cpu.model.as_deref(),
            Some("Intel(R) Xeon(R) CPU E5-2680 v4 @ 2.40GHz")
        );
        assert_eq!(snap.cpu.load_average, Some([0.85, 0.62, 0.44]));
        // Delta total = 200 + 0 + 100 + 500 + 50 + 0 + 0 + 50 = 900
        // Idle + iowait = 550 => busy = 350 => 38.9%
        assert_eq!(snap.cpu.usage_percent, Some(38.9));
        assert_eq!(snap.cpu.user_percent, Some(22.2));
        assert_eq!(snap.cpu.system_percent, Some(16.7));
        assert_eq!(snap.cpu.iowait_percent, Some(5.6));

        assert_eq!(snap.memory.total_bytes, 16_384_000 * 1024);
        assert_eq!(snap.memory.used_bytes, 8_192_000 * 1024);
        assert_eq!(snap.memory.usage_percent, 50.0);
        assert_eq!(snap.memory.swap_total_bytes, 2_097_152 * 1024);
        assert_eq!(snap.memory.swap_used_bytes, 1_048_576 * 1024);
        assert_eq!(snap.memory.swap_usage_percent, 50.0);

        // Pseudo filesystems (/dev, /run, /snap) are filtered out; bind mount is listed but deduplicated in total.
        assert_eq!(snap.storage.disks.len(), 3);
        assert_eq!(snap.storage.disks[0].mount_point, "/");
        assert_eq!(snap.storage.disks[1].mount_point, "/mnt/data volume");
        assert_eq!(snap.storage.total_bytes, (104_857_600 + 209_715_200) * 1024);
        assert_eq!(snap.storage.usage_percent, 50.0);
    }

    #[test]
    fn parses_macos_fallback_snapshot() {
        let sample = "\
===HOST===
mac-mini
===OS===
Darwin 23.5.0 arm64
===LOADAVG===
19:30  up 5 days,  2:10, 2 users, load averages: 1.42 1.25 1.08
===CORES===
8
===CPU_MODEL===
Apple M2
===CPU_FALLBACK===
CPU usage: 15.5% user, 4.5% sys, 80.0% idle
===MEM_FALLBACK===
17179869184
Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               100000.
Pages inactive:                           200000.
Pages speculative:                         10000.
Pages purgeable:                           10000.
===DISK===
Filesystem     1024-blocks      Used Available Capacity Mounted on
/dev/disk3s1s1   482797652 241398826 241398826      50% /
devfs                  200       200         0     100% /dev
";
        let snap = parse_snapshot(sample, 1700000000000);
        assert_eq!(snap.hostname, "mac-mini");
        assert_eq!(snap.cpu.cores, Some(8));
        assert_eq!(snap.cpu.usage_percent, Some(20.0));
        assert_eq!(snap.cpu.load_average, Some([1.42, 1.25, 1.08]));
        assert_eq!(snap.memory.total_bytes, 17_179_869_184);
        assert!(snap.memory.used_bytes > 0);
        assert_eq!(snap.storage.disks.len(), 1);
        assert_eq!(snap.storage.disks[0].mount_point, "/");
    }
}
