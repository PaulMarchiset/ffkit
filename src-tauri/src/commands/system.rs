use tauri_plugin_opener::OpenerExt;
use tauri_plugin_shell::ShellExt;

/// Reduce ffmpeg's full version token to something short and readable:
///   "8.1.2-essentials_build-www.gyan.dev"                  → "8.1.2"
///   "2026-05-18-git-b4d11dffbf-essentials_build-www.gyan.dev" → "2026-05-18-git-b4d11dffbf"
/// A clean semantic-version prefix wins for release builds; otherwise (git
/// snapshot builds, which have no dotted version) we just strip the trailing
/// distributor / build-flavor tags, keeping the informative date+hash.
fn short_version(raw: &str) -> String {
    let semver: String = raw
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();
    if semver.contains('.') && semver.starts_with(|c: char| c.is_ascii_digit()) {
        return semver.trim_end_matches('.').to_string();
    }

    // No semver → strip build tags at the earliest one that appears.
    const TAGS: [&str; 5] = [
        "-essentials_build",
        "-full_build",
        "-static",
        "-shared",
        "-www.",
    ];
    match TAGS.iter().filter_map(|t| raw.find(t)).min() {
        Some(idx) => raw[..idx].to_string(),
        None => raw.to_string(),
    }
}

/// Version of the bundled ffmpeg sidecar, parsed from `ffmpeg -version`'s first
/// line ("ffmpeg version <VERSION> Copyright …") and shortened to the semantic
/// number (e.g. "8.1.2"). Shown in Settings to credit the ffmpeg build.
#[tauri::command]
pub async fn ffmpeg_version(app: tauri::AppHandle) -> Result<String, String> {
    let out = app
        .shell()
        .sidecar("ffmpeg")
        .map_err(|e| e.to_string())?
        .args(["-version"])
        .output()
        .await
        .map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&out.stdout);
    text.lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(2))
        .filter(|v| !v.is_empty())
        .map(short_version)
        .ok_or_else(|| "could not parse ffmpeg version".to_string())
}

#[cfg(test)]
mod tests {
    use super::short_version;

    #[test]
    fn shortens_a_release_build_to_the_semantic_version() {
        assert_eq!(short_version("8.1.2-essentials_build-www.gyan.dev"), "8.1.2");
        assert_eq!(short_version("7.1-full_build-www.gyan.dev"), "7.1");
        assert_eq!(short_version("6.0"), "6.0");
    }

    #[test]
    fn strips_build_tags_from_git_snapshot_builds() {
        assert_eq!(
            short_version("2026-05-18-git-b4d11dffbf-essentials_build-www.gyan.dev"),
            "2026-05-18-git-b4d11dffbf",
        );
        assert_eq!(
            short_version("2026-05-06-git-f2e5eff3ff-full_build-www.gyan.dev"),
            "2026-05-06-git-f2e5eff3ff",
        );
    }
}

#[tauri::command]
pub fn open_path(path: String, app: tauri::AppHandle) -> Result<(), String> {
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_url(url: String, app: tauri::AppHandle) -> Result<(), String> {
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}
