use tauri_plugin_opener::OpenerExt;
use tauri_plugin_shell::ShellExt;

/// Reduce ffmpeg's full version token to something short and readable:
///   "8.1.2-essentials_build-www.gyan.dev"                     → "8.1.2"
///   "2026-05-18-git-b4d11dffbf-essentials_build-www.gyan.dev" → "git 2026-05-18"
/// A clean semantic-version prefix wins for release builds. Git snapshot
/// builds have no dotted version — for those, keep the informative snapshot
/// date and label it "git", dropping the commit hash and distributor /
/// build-flavor tags: the UI shows this to a human ("FFmpeg git 2026-05-18"),
/// and the hash is noise there.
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
    let stripped = match TAGS.iter().filter_map(|t| raw.find(t)).min() {
        Some(idx) => &raw[..idx],
        None => raw,
    };

    // Snapshot form "YYYY-MM-DD-git-<hash>" → "git YYYY-MM-DD".
    if let Some((date, rest)) = stripped.split_at_checked(10) {
        if rest.starts_with("-git")
            && date.len() == 10
            && date.chars().enumerate().all(|(i, c)| {
                if i == 4 || i == 7 { c == '-' } else { c.is_ascii_digit() }
            })
        {
            return format!("git {date}");
        }
    }

    stripped.to_string()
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
    fn git_snapshot_builds_read_as_git_plus_date() {
        assert_eq!(
            short_version("2026-05-18-git-b4d11dffbf-essentials_build-www.gyan.dev"),
            "git 2026-05-18",
        );
        assert_eq!(
            short_version("2026-05-06-git-f2e5eff3ff-full_build-www.gyan.dev"),
            "git 2026-05-06",
        );
    }

    #[test]
    fn unrecognized_forms_only_lose_their_build_tags() {
        assert_eq!(short_version("N-113049-gf2e5eff3ff-static"), "N-113049-gf2e5eff3ff");
        assert_eq!(short_version("weird-version"), "weird-version");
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
