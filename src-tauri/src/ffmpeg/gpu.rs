use serde::{Deserialize, Serialize};
use std::process::Command;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub vendor: String,
    pub name: String,
    pub is_integrated: bool,
    pub is_discrete: bool,
    pub memory_mb: Option<u64>,
    pub is_active_hint: bool,
    pub score: u32,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuPresence {
    pub nvidia: bool,
    pub intel: bool,
    pub amd: bool,
    pub names: Vec<String>,
    pub gpus: Vec<GpuInfo>,
    pub primary: Option<GpuInfo>,
}

impl GpuPresence {
    pub fn primary(&self) -> &Option<GpuInfo> {
        &self.primary
    }

    pub fn has_vendor(&self, vendor: &str) -> bool {
        match vendor.to_ascii_lowercase().as_str() {
            "nvidia" => self.nvidia,
            "intel" => self.intel,
            "amd" => self.amd,
            _ => false,
        }
    }

    pub fn primary_vendor(&self) -> Option<&str> {
        self.primary.as_ref().map(|gpu| gpu.vendor.as_str())
    }

    fn set_primary(&mut self) {
        let mut ranked = self.gpus.clone();
        ranked.sort_by(|a, b| {
            b.score
                .cmp(&a.score)
                .then(b.memory_mb.unwrap_or(0).cmp(&a.memory_mb.unwrap_or(0)))
                .then(b.is_active_hint.cmp(&a.is_active_hint))
                .then(a.name.cmp(&b.name))
        });
        self.primary = ranked.into_iter().next();
    }
}

pub fn detect_gpus() -> GpuPresence {
    let mut g = GpuPresence::default();

    for name in nvidia_smi_gpu_names() {
        classify_gpu(name, None, &mut g);
    }

    #[cfg(windows)]
    {
        if let Some(text) = run_quiet("powershell", &[
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ForEach-Object { $_.Name + '|' + [string]$_.AdapterRAM }",
        ]) {
            for line in text.lines() {
                let entry = line.trim();
                if entry.is_empty() {
                    continue;
                }
                if let Some((name, memory_mb)) = parse_windows_gpu_entry(entry) {
                    classify_gpu(name, memory_mb, &mut g);
                }
            }
        }
        if let Some(active_name) = detect_active_gpu_windows() {
            mark_active_gpu_hint(&mut g, &active_name);
        }
    }

    #[cfg(target_os = "linux")]
    {
        if let Some(text) = run_quiet("lspci", &[]) {
            for line in text.lines() {
                let lower = line.to_lowercase();
                if lower.contains("vga") || lower.contains("3d controller") || lower.contains("display controller") {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        classify_gpu(trimmed, None, &mut g);
                    }
                }
            }
        }
        if let Some(active_name) = detect_active_gpu_linux() {
            mark_active_gpu_hint(&mut g, &active_name);
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Some(text) = run_quiet("system_profiler", &["SPDisplaysDataType"]) {
            for line in text.lines() {
                if let Some(name) = line.trim().strip_prefix("Chipset Model:") {
                    let name = name.trim();
                    if !name.is_empty() {
                        classify_gpu(name, None, &mut g);
                    }
                }
            }
        }
    }

    g.set_primary();
    g
}

pub(crate) fn mark_active_gpu_hint(g: &mut GpuPresence, active_name: &str) {
    for gpu in &mut g.gpus {
        gpu.is_active_hint = gpu.name.eq_ignore_ascii_case(active_name);
    }
    if let Some(primary) = g.primary.as_mut() {
        if primary.name.eq_ignore_ascii_case(active_name) {
            primary.is_active_hint = true;
        }
    }
}

fn parse_windows_gpu_entry(raw: &str) -> Option<(&str, Option<u64>)> {
    let mut parts = raw.split('|');
    let name = parts.next()?.trim();
    let bytes = parts.next().unwrap_or("").trim();
    let bytes = if bytes.is_empty() {
        None
    } else {
        bytes.parse::<u64>().ok().map(|b| b / (1024 * 1024))
    };
    if name.is_empty() {
        None
    } else {
        Some((name, bytes))
    }
}

fn detect_active_gpu_windows() -> Option<String> {
    let text = run_quiet(
        "powershell",
        &[
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "(Get-CimInstance Win32_VideoController | Sort-Object AdapterRAM -Descending | Select-Object -First 1 -ExpandProperty Name) 2>$null",
        ],
    )?;
    let name = text.lines().next()?.trim();
    if name.is_empty() {
        None
    } else {
        Some(name.to_string())
    }
}

fn detect_active_gpu_linux() -> Option<String> {
    if let Some(text) = run_quiet("glxinfo", &["-B"]) {
        for line in text.lines() {
            let lower = line.to_ascii_lowercase();
            if lower.contains("opengl renderer string") {
                if let Some(value) = line.split(':').nth(1) {
                    let name = value.trim();
                    if !name.is_empty() {
                        return Some(name.to_string());
                    }
                }
            }
        }
    }
    if let Some(text) = run_quiet("vulkaninfo", &["--summary"]) {
        for line in text.lines() {
            if line.to_ascii_lowercase().contains("gpu0") || line.to_ascii_lowercase().contains("device: ") {
                let trimmed = line.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
        }
    }
    None
}

pub(crate) fn classify_gpu(name: impl AsRef<str>, memory_mb: Option<u64>, g: &mut GpuPresence) {
    let name = name.as_ref().trim();
    if name.is_empty() || g.gpus.iter().any(|gpu| gpu.name == name) {
        return;
    }

    let lower = name.to_ascii_lowercase();
    let vendor = if lower.contains("nvidia")
        || lower.contains("geforce")
        || lower.contains("quadro")
        || lower.contains("tesla")
    {
        "nvidia"
    } else if lower.contains("intel")
        || lower.contains("uhd")
        || lower.contains("iris")
        || lower.contains("xe")
        || lower.contains("hd graphics")
    {
        "intel"
    } else if lower.contains("amd") || lower.contains("radeon") || lower.contains("ati") {
        "amd"
    } else {
        return;
    };

    let is_integrated = lower.contains("integrated")
        || lower.contains("uhd graphics")
        || lower.contains("iris")
        || lower.contains("hd graphics")
        || lower.contains("onboard")
        || lower.contains("i gpu")
        || lower.contains("radeon graphics");
    let is_discrete = !is_integrated && matches!(vendor, "nvidia" | "amd");
    let memory_mb = memory_mb.or_else(|| infer_memory_mb(&lower));

    let info = GpuInfo {
        vendor: vendor.to_string(),
        name: name.to_string(),
        is_integrated,
        is_discrete,
        memory_mb,
        is_active_hint: false,
        score: gpu_score(vendor, &lower, is_integrated, is_discrete, memory_mb),
    };

    match vendor {
        "nvidia" => g.nvidia = true,
        "intel" => g.intel = true,
        "amd" => g.amd = true,
        _ => {}
    }

    if !g.names.iter().any(|existing| existing == name) {
        g.names.push(name.to_string());
    }

    g.gpus.push(info);
    g.set_primary();
}

fn infer_memory_mb(lower: &str) -> Option<u64> {
    let candidates = [
        ("24gb", 24576),
        ("16gb", 16384),
        ("12gb", 12288),
        ("8gb", 8192),
        ("6gb", 6144),
        ("4gb", 4096),
        ("2gb", 2048),
        ("1gb", 1024),
    ];
    for (token, mb) in candidates {
        if lower.contains(token) {
            return Some(mb);
        }
    }
    None
}

fn gpu_score(vendor: &str, lower: &str, is_integrated: bool, is_discrete: bool, memory_mb: Option<u64>) -> u32 {
    let mut score = match vendor {
        "nvidia" => 400,
        "amd" => 350,
        "intel" => 300,
        _ => 0,
    };

    if is_discrete {
        score += 150;
    } else if is_integrated {
        score += 50;
    }

    let ram_score = memory_mb.unwrap_or(0) / 512;
    score += ram_score.min(200) as u32;

    if lower.contains("rtx 40") || lower.contains("rx 7") || lower.contains("rtx 50") {
        score += 120;
    } else if lower.contains("rtx 30") || lower.contains("rx 6") {
        score += 90;
    } else if lower.contains("rtx 20") || lower.contains("rx 5") {
        score += 60;
    } else if lower.contains("uhd") || lower.contains("iris") || lower.contains("xe") {
        score += 30;
    }

    if lower.contains("mobile") {
        score += 10;
    }

    score
}

fn nvidia_smi_gpu_names() -> Vec<String> {
    let Some(out) = run_quiet(
        "nvidia-smi",
        &["--query-gpu=name", "--format=csv,noheader"],
    ) else {
        return Vec::new();
    };

    out.lines()
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(str::to_string)
        .collect()
}

fn run_quiet(program: &str, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new(program);
    cmd.args(args);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).to_string();
    if s.trim().is_empty() {
        None
    } else {
        Some(s)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn primary_gpu_prefers_discrete_over_integrated() {
        let mut g = GpuPresence::default();
        classify_gpu("Intel(R) UHD Graphics 770", None, &mut g);
        classify_gpu("NVIDIA GeForce RTX 4060", Some(8192), &mut g);
        classify_gpu("NVIDIA GeForce RTX 3060", Some(12288), &mut g);

        let primary = g.primary().clone();
        assert!(primary.is_some());
        assert!(primary.as_ref().unwrap().is_discrete);
        assert_eq!(primary.as_ref().unwrap().vendor, "nvidia");
        assert_eq!(primary.as_ref().unwrap().name, "NVIDIA GeForce RTX 4060");
    }

    #[test]
    fn active_hint_prefers_current_display_adapter() {
        let mut g = GpuPresence::default();
        classify_gpu("Intel(R) UHD Graphics 770", None, &mut g);
        classify_gpu("NVIDIA GeForce RTX 3060", Some(12288), &mut g);
        mark_active_gpu_hint(&mut g, "NVIDIA GeForce RTX 3060");

        let primary = g.primary().clone();
        assert!(primary.is_some());
        assert!(primary.as_ref().unwrap().is_active_hint);
        assert_eq!(primary.as_ref().unwrap().vendor, "nvidia");
    }

}
