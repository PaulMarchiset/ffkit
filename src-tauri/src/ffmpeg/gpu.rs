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

    for (name, memory_mb) in nvidia_smi_gpus() {
        classify_gpu(name, memory_mb, &mut g);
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
                    // Extract the device name; feeding the raw line (bus
                    // address included) would defeat cross-source dedupe
                    // against the nvidia-smi entry for the same card.
                    if let Some(name) = parse_lspci_gpu_name(line) {
                        classify_gpu(name, None, &mut g);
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
        // macOS's GPU vendor space is closed: anything that didn't match the
        // nvidia/intel/amd substrings below — chiefly Apple Silicon, reported
        // as e.g. "Apple M3 Pro" — is Apple's own GPU. There's no other
        // possibility on this platform, so promote it from the generic
        // "unknown" classification instead of leaving it unattributed.
        for gpu in &mut g.gpus {
            if gpu.vendor == "unknown" {
                gpu.vendor = "apple".to_string();
                let lower = gpu.name.to_ascii_lowercase();
                gpu.score = gpu_score("apple", &lower, gpu.is_integrated, gpu.is_discrete, gpu.memory_mb);
            }
        }
    }

    g.set_primary();
    g
}

/// Canonical form for comparing GPU names *across probe sources*. The same
/// physical card self-reports differently everywhere — nvidia-smi says
/// "NVIDIA GeForce RTX 3060", lspci "GeForce RTX 3060" (after
/// [`parse_lspci_gpu_name`]), glxinfo "NVIDIA GeForce RTX 3060/PCIe/SSE2" —
/// so raw string equality can never dedupe them. Lowercases, strips ®/™ marks
/// and vendor/legal noise tokens, and collapses whitespace, leaving just the
/// model identity ("geforce rtx 3060"). Kept deliberately token-based so
/// distinct models stay distinct ("… 3060" ≠ "… 3060 ti").
pub(crate) fn normalize_gpu_name(name: &str) -> String {
    const NOISE_TOKENS: &[&str] = &[
        "nvidia", "corporation", "corp", "intel", "amd", "ati", "apple",
        "advanced", "micro", "devices", "inc", "ltd", "technologies",
    ];
    name.to_ascii_lowercase()
        .replace("(r)", " ")
        .replace("(tm)", " ")
        .replace("(c)", " ")
        .split(|c: char| c.is_whitespace() || c == ',')
        .map(|token| token.trim_matches(|c: char| c == '.' || c == ','))
        .filter(|token| !token.is_empty() && !NOISE_TOKENS.contains(token))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Comparison key for a GPU: its normalized name, falling back to the raw
/// lowercased name when normalization eats everything (a name made only of
/// noise tokens must not collide with a different all-noise name).
fn gpu_name_key(name: &str) -> String {
    let key = normalize_gpu_name(name);
    if key.is_empty() {
        name.trim().to_ascii_lowercase()
    } else {
        key
    }
}

/// Extract the device name from a full `lspci` line, e.g.
/// `01:00.0 VGA compatible controller: NVIDIA Corporation GA106 [GeForce RTX 3060] (rev a1)`
/// → `GeForce RTX 3060`. lspci puts the marketing name in the *last* bracket
/// group; without brackets, the whole post-class description is used (minus
/// the trailing "(rev …)"), and [`normalize_gpu_name`] absorbs the vendor
/// prefix at comparison time.
pub(crate) fn parse_lspci_gpu_name(line: &str) -> Option<&str> {
    let desc = line.splitn(2, ": ").nth(1).unwrap_or(line).trim();
    let bracket = desc.rfind('[').and_then(|start| {
        desc[start + 1..]
            .find(']')
            .map(|end| desc[start + 1..start + 1 + end].trim())
    });
    let name = bracket.filter(|b| !b.is_empty()).unwrap_or(desc);
    let name = match name.find(" (rev") {
        Some(i) => name[..i].trim_end(),
        None => name,
    };
    if name.is_empty() {
        None
    } else {
        Some(name)
    }
}

pub(crate) fn mark_active_gpu_hint(g: &mut GpuPresence, active_name: &str) {
    let active_key = gpu_name_key(active_name);
    if active_key.is_empty() {
        return;
    }

    // Exact normalized match first. Failing that, containment either way —
    // glxinfo appends "/PCIe/SSE2" to the model name, and an lspci-derived
    // name may lack the vendor prefix the compositor's string carries. When
    // containment matches several cards, keep the most specific (longest key)
    // so an "RTX 3060" sitting next to an "RTX 3060 Ti" doesn't light up both.
    let chosen = g
        .gpus
        .iter()
        .position(|gpu| gpu_name_key(&gpu.name) == active_key)
        .or_else(|| {
            g.gpus
                .iter()
                .enumerate()
                .filter_map(|(i, gpu)| {
                    let key = gpu_name_key(&gpu.name);
                    (active_key.contains(&key) || key.contains(&active_key))
                        .then_some((i, key.len()))
                })
                .max_by_key(|&(_, len)| len)
                .map(|(i, _)| i)
        });

    for (i, gpu) in g.gpus.iter_mut().enumerate() {
        gpu.is_active_hint = Some(i) == chosen;
    }
    // Re-rank: the hint is a ranking tiebreak, and the cached `primary` clone
    // must reflect the flags just written.
    g.set_primary();
}

#[cfg(windows)]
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

#[cfg(windows)]
fn detect_active_gpu_windows() -> Option<String> {
    // Prefer the adapter currently driving a display: WMI only populates the
    // Current*Resolution fields for adapter(s) actually in use, which is a
    // much stronger "is this the active GPU" signal on hybrid/Optimus laptops
    // than VRAM size — a dGPU can easily outrank an idle iGPU on paper while
    // the desktop is being rendered entirely by the iGPU.
    if let Some(text) = run_quiet(
        "powershell",
        &[
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "(Get-CimInstance Win32_VideoController | Where-Object { $_.CurrentHorizontalResolution } | Select-Object -First 1 -ExpandProperty Name) 2>$null",
        ],
    ) {
        if let Some(name) = text.lines().next().map(str::trim).filter(|n| !n.is_empty()) {
            return Some(name.to_string());
        }
    }

    // Nothing reports as actively driving a display (e.g. a headless
    // GPU-compute box) — fall back to the old "most VRAM" heuristic.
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

#[cfg(target_os = "linux")]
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
        // `--summary` prints one `deviceName = <name>` block per GPU, GPU0
        // (the default device) first — take that value, not the whole line.
        for line in text.lines() {
            if let Some((k, v)) = line.split_once('=') {
                if k.trim().eq_ignore_ascii_case("devicename") {
                    let name = v.trim();
                    if !name.is_empty() {
                        return Some(name.to_string());
                    }
                }
            }
        }
    }
    None
}

pub(crate) fn classify_gpu(name: impl AsRef<str>, memory_mb: Option<u64>, g: &mut GpuPresence) {
    let name = name.as_ref().trim();
    if name.is_empty() {
        return;
    }

    // Same physical GPU reported by a second source (nvidia-smi, then WMI or
    // lspci): merge what the new report adds instead of discarding it. Only
    // *missing* fields are backfilled — the first source wins otherwise, which
    // matters on Windows where nvidia-smi's real VRAM figure must not be
    // overwritten by WMI's 4 GB-capped AdapterRAM.
    let key = gpu_name_key(name);
    if let Some(existing) = g.gpus.iter_mut().find(|gpu| gpu_name_key(&gpu.name) == key) {
        if existing.memory_mb.is_none() && memory_mb.is_some() {
            existing.memory_mb = memory_mb;
            let lower = existing.name.to_ascii_lowercase();
            existing.score = gpu_score(
                &existing.vendor,
                &lower,
                existing.is_integrated,
                existing.is_discrete,
                existing.memory_mb,
            );
            g.set_primary();
        }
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
        // Previously dropped entirely — which silently erased anything that
        // doesn't self-report as nvidia/intel/amd (Apple Silicon, less common
        // vendors like Moore Threads/Loongson on Linux, etc.). Keep it: an
        // unrecognized adapter still deserves to show up as *a* GPU, still
        // count toward "is there more than one GPU" logic, and still be
        // eligible as primary when it's the only one detected.
        "unknown"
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
        "apple" => 350,
        "intel" => 300,
        // Unrecognized vendor: not zero — an unfamiliar brand string isn't
        // evidence of weak hardware, just of a name this heuristic doesn't
        // know yet. VRAM/generation bonuses below still apply on top.
        _ => 150,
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

/// A hardware-aware ceiling for concurrent *software* (libx264/libx265) jobs.
/// Each job is itself multi-threaded, so concurrency should grow slower than
/// raw core count — running as many jobs as cores would have every job
/// fighting the others for the same threads. This is a default ceiling for
/// the Settings UI, not a hard technical limit; the user can still pick any
/// value up to it.
pub fn recommended_concurrency_software(cpu_cores: usize) -> u32 {
    (cpu_cores / 2).max(1).min(8) as u32
}

/// A hardware-aware ceiling for concurrent *hardware-encoded* jobs, from the
/// primary GPU's detected capability. Deliberately conservative: real NVENC/
/// QSV/AMF concurrent-session behavior depends on the exact chip and driver,
/// which isn't reliably inferrable from a name string — this is a starting
/// point the user can raise or lower, not a guarantee the hardware enforces.
pub fn recommended_concurrency_hardware(primary: Option<&GpuInfo>) -> u32 {
    let Some(gpu) = primary else { return 2 };

    if gpu.is_integrated {
        // Shares memory bandwidth/power budget with the whole system.
        return 2;
    }

    let vram_mb = gpu.memory_mb.unwrap_or(0);
    if gpu.score >= 500 && vram_mb >= 6144 {
        6
    } else if vram_mb >= 4096 {
        3
    } else {
        2
    }
}

/// One `(name, vram_mb)` per NVIDIA GPU, straight from the driver. This is the
/// only reliable VRAM source for NVIDIA on Windows: WMI's `AdapterRAM` is a
/// uint32 capped at 4 GB, so any ≥6 GB card would under-report there.
fn nvidia_smi_gpus() -> Vec<(String, Option<u64>)> {
    let Some(out) = run_quiet(
        "nvidia-smi",
        &["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
    ) else {
        return Vec::new();
    };

    out.lines()
        .filter_map(|line| {
            let mut parts = line.splitn(2, ',');
            let name = parts.next()?.trim();
            if name.is_empty() {
                return None;
            }
            // `nounits` leaves a bare MiB integer; tolerate a missing/garbled
            // column rather than dropping the GPU (the name alone is useful).
            let memory_mb = parts.next().and_then(|m| m.trim().parse::<u64>().ok());
            Some((name.to_string(), memory_mb))
        })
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

    #[test]
    fn unrecognized_vendor_is_kept_not_dropped() {
        // Regression: this used to vanish entirely (early `return` in
        // classify_gpu) — invisible on e.g. Apple Silicon before the macOS
        // "unknown" → "apple" promotion runs, and on any less-common vendor
        // on other platforms.
        let mut g = GpuPresence::default();
        classify_gpu("Moore Threads MTT S80", None, &mut g);

        assert_eq!(g.gpus.len(), 1);
        assert_eq!(g.gpus[0].vendor, "unknown");
        assert!(g.primary().is_some(), "an unknown-vendor GPU should still be eligible as primary");
    }

    #[test]
    fn concurrency_ceiling_is_lower_for_integrated_than_discrete() {
        let integrated = GpuInfo {
            vendor: "intel".to_string(),
            name: "Intel(R) Iris Xe Graphics".to_string(),
            is_integrated: true,
            is_discrete: false,
            memory_mb: None,
            is_active_hint: false,
            score: 380,
        };
        let discrete = GpuInfo {
            vendor: "nvidia".to_string(),
            name: "NVIDIA GeForce RTX 4070".to_string(),
            is_integrated: false,
            is_discrete: true,
            memory_mb: Some(12288),
            is_active_hint: false,
            score: 700,
        };

        assert_eq!(recommended_concurrency_hardware(Some(&integrated)), 2);
        assert!(recommended_concurrency_hardware(Some(&discrete)) > 2);
        assert_eq!(recommended_concurrency_hardware(None), 2);
    }

    #[test]
    fn software_concurrency_scales_with_cores_but_stays_bounded() {
        assert_eq!(recommended_concurrency_software(1), 1);
        assert_eq!(recommended_concurrency_software(4), 2);
        assert_eq!(recommended_concurrency_software(32), 8);
    }

    #[test]
    fn duplicate_report_backfills_missing_memory() {
        // Regression: the WMI pass used to be discarded entirely when
        // nvidia-smi had already registered the same name, leaving
        // memory_mb = None and capping a high-end card at 2 concurrent jobs.
        let mut g = GpuPresence::default();
        classify_gpu("NVIDIA GeForce RTX 4090", None, &mut g);
        classify_gpu("NVIDIA GeForce RTX 4090", Some(24564), &mut g);

        assert_eq!(g.gpus.len(), 1);
        assert_eq!(g.gpus[0].memory_mb, Some(24564));
        assert_eq!(
            recommended_concurrency_hardware(g.primary().as_ref()),
            6,
            "a 24 GB discrete card should get the top concurrency tier"
        );
    }

    #[test]
    fn first_source_memory_is_not_overwritten() {
        // nvidia-smi runs first with the real figure; WMI's AdapterRAM is a
        // uint32 capped at 4 GB and must not clobber it.
        let mut g = GpuPresence::default();
        classify_gpu("NVIDIA GeForce RTX 4090", Some(24564), &mut g);
        classify_gpu("NVIDIA GeForce RTX 4090", Some(4095), &mut g);

        assert_eq!(g.gpus.len(), 1);
        assert_eq!(g.gpus[0].memory_mb, Some(24564));
    }

    #[test]
    fn lspci_name_extraction() {
        assert_eq!(
            parse_lspci_gpu_name(
                "01:00.0 VGA compatible controller: NVIDIA Corporation GA106 [GeForce RTX 3060] (rev a1)"
            ),
            Some("GeForce RTX 3060")
        );
        // No bracket group: the post-class description minus "(rev …)".
        assert_eq!(
            parse_lspci_gpu_name(
                "00:02.0 VGA compatible controller: Intel Corporation UHD Graphics 620 (rev 07)"
            ),
            Some("Intel Corporation UHD Graphics 620")
        );
    }

    #[test]
    fn same_gpu_from_nvidia_smi_and_lspci_is_merged() {
        // Regression: exact-name dedupe saw "NVIDIA GeForce RTX 3060" and the
        // lspci-derived "GeForce RTX 3060" as two different cards on Linux.
        let mut g = GpuPresence::default();
        classify_gpu("NVIDIA GeForce RTX 3060", Some(12288), &mut g);
        let lspci_name = parse_lspci_gpu_name(
            "01:00.0 VGA compatible controller: NVIDIA Corporation GA106 [GeForce RTX 3060] (rev a1)",
        )
        .unwrap();
        classify_gpu(lspci_name, None, &mut g);

        assert_eq!(g.gpus.len(), 1);
        assert_eq!(g.names.len(), 1);
    }

    #[test]
    fn glxinfo_renderer_string_matches_active_hint() {
        // Regression: the hint compared raw names, and glxinfo's
        // "…/PCIe/SSE2" suffix meant it never matched on Linux.
        let mut g = GpuPresence::default();
        classify_gpu("Intel(R) UHD Graphics 770", None, &mut g);
        classify_gpu("NVIDIA GeForce RTX 3060", Some(12288), &mut g);
        mark_active_gpu_hint(&mut g, "NVIDIA GeForce RTX 3060/PCIe/SSE2");

        let nvidia = g.gpus.iter().find(|gpu| gpu.vendor == "nvidia").unwrap();
        let intel = g.gpus.iter().find(|gpu| gpu.vendor == "intel").unwrap();
        assert!(nvidia.is_active_hint);
        assert!(!intel.is_active_hint);
    }

    #[test]
    fn similar_models_stay_distinct_and_hint_picks_the_specific_one() {
        // "RTX 3060" and "RTX 3060 Ti" must neither merge nor both receive
        // the active hint when the renderer string names the Ti.
        let mut g = GpuPresence::default();
        classify_gpu("NVIDIA GeForce RTX 3060", Some(12288), &mut g);
        classify_gpu("NVIDIA GeForce RTX 3060 Ti", Some(8192), &mut g);
        assert_eq!(g.gpus.len(), 2);

        mark_active_gpu_hint(&mut g, "NVIDIA GeForce RTX 3060 Ti/PCIe/SSE2");
        let hinted: Vec<_> = g.gpus.iter().filter(|gpu| gpu.is_active_hint).collect();
        assert_eq!(hinted.len(), 1);
        assert_eq!(hinted[0].name, "NVIDIA GeForce RTX 3060 Ti");
    }
}
