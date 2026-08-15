use serde::{Deserialize, Serialize};
use std::process::Command;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub vendor: String,
    pub name: String,
    pub is_integrated: bool,
    pub is_discrete: bool,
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
        let Some(best) = self.gpus.iter().max_by_key(|gpu| gpu.score) else {
            self.primary = None;
            return;
        };
        self.primary = Some(best.clone());
    }
}

pub fn detect_gpus() -> GpuPresence {
    let mut g = GpuPresence::default();

    for name in nvidia_smi_gpu_names() {
        classify_gpu_name(&name, &mut g);
    }

    #[cfg(windows)]
    {
        if let Some(text) = run_quiet("powershell", &[
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name",
        ]) {
            classify_vendor_text(&text, &mut g);
        }
    }

    #[cfg(target_os = "linux")]
    {
        if let Some(text) = run_quiet("lspci", &[]) {
            for line in text.lines() {
                let lower = line.to_lowercase();
                if lower.contains("vga") || lower.contains("3d controller") || lower.contains("display controller") {
                    classify_vendor_text(line, &mut g);
                }
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        // `system_profiler SPDisplaysDataType` lists each GPU as
        // "Chipset Model: <name>" (e.g. "Apple M1 Pro", "AMD Radeon Pro 5500M").
        if let Some(text) = run_quiet("system_profiler", &["SPDisplaysDataType"]) {
            for line in text.lines() {
                if let Some(name) = line.trim().strip_prefix("Chipset Model:") {
                    let name = name.trim();
                    if !name.is_empty() {
                        classify_vendor_text(name, &mut g);
                    }
                }
            }
        }
    }

    g.set_primary();
    g
}

fn classify_vendor_text(text: &str, g: &mut GpuPresence) {
    for line in text.lines() {
        let trimmed = line.trim();
        if !trimmed.is_empty() {
            classify_gpu_name(trimmed, g);
        }
    }
}

fn classify_gpu_name(name: &str, g: &mut GpuPresence) {
    let name = name.trim();
    if name.is_empty() {
        return;
    }
    if g.gpus.iter().any(|gpu| gpu.name == name) {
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
    let is_discrete = !is_integrated && (vendor == "nvidia" || vendor == "amd");

    let info = GpuInfo {
        vendor: vendor.to_string(),
        name: name.to_string(),
        is_integrated,
        is_discrete,
        score: gpu_score(vendor, &lower, is_integrated, is_discrete),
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

fn gpu_score(vendor: &str, lower: &str, is_integrated: bool, is_discrete: bool) -> u32 {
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
        classify_gpu_name("Intel(R) UHD Graphics 770", &mut g);
        classify_gpu_name("NVIDIA GeForce RTX 4060", &mut g);
        classify_gpu_name("NVIDIA GeForce RTX 3060", &mut g);

        let primary = g.primary().clone();
        assert!(primary.is_some());
        assert!(primary.as_ref().unwrap().is_discrete);
        assert_eq!(primary.as_ref().unwrap().vendor, "nvidia");
        assert_eq!(primary.as_ref().unwrap().name, "NVIDIA GeForce RTX 4060");
    }
}
