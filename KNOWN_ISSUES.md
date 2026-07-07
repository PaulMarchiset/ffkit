# Known issues / open items

Tracking cross-platform items that are **addressed in code but not verified on
real hardware**, plus known gaps to resolve before the 1.6.0 (cross-platform)
release. Windows is the tested baseline; macOS and Linux need a real build + a
manual pass.

## Needs verification on real macOS / Linux

- **macOS traffic lights** — enabled via `tauri.macos.conf.json`
  (`titleBarStyle: Overlay`); `WindowControls` is hidden and the header gets
  `pl-20` to clear the native controls. Verify the config merges, the lights
  render top-left, and the header padding lines up.
- **macOS GPU name** — parsed from `system_profiler SPDisplaysDataType`
  (`gpu.rs`). Verify the name shows in the encoder badge.
- **Linux VAAPI (Intel/AMD hardware encode)** — the riskiest one. Device
  detection (`/dev/dri/renderD128`), `-vaapi_device` before `-i`, and the
  `format=nv12,hwupload` filter are wired into the probe (`encoders.rs`), the job
  (`jobs.rs`), and the size estimate (`estimate.rs`). Verify on an Intel/AMD
  Linux box that `h264_vaapi` is picked and encodes without error. NVENC on Linux
  already works (same path as Windows).
- The `#[cfg(target_os = "macos")]` / `#[cfg(target_os = "linux")]` blocks are
  **not** compiled by `cargo check` on Windows. The CI matrix (real macOS/Linux
  runners) is the compile safety net.

## Known gaps (decide before release)

- **macOS not signed / notarized** — Apple secrets are commented out in
  `release.yml`, so the macOS build ships unsigned → Gatekeeper "unidentified
  developer" warning on first launch.
- **Linux ffmpeg is a nightly `master` build** — `release.yml` pulls BtbN
  `ffmpeg-master-latest`, so the version reads as a git snapshot
  (`YYYY-MM-DD-git-…`) and isn't reproducible. Pin a tagged release URL for a
  clean version and reproducible builds.
- **`theme: "Dark"` hardcoded** in `tauri.conf.json` window config → a brief dark
  flash at launch regardless of the user's theme setting.
- **Linux QSV (Intel Quick Sync) not handled** — it needs `-init_hw_device qsv`;
  its probe fails cleanly today, so it just falls back to software (no crash).
- **Linux runtime deps** — `libwebkit2gtk-4.1` etc. are declared by the `.deb`;
  document them for the AppImage / other distros.

## Possible future features (not blockers)

- **Cut a middle section** (remove a range from within a clip) — feasible with
  ffmpeg via `trim`/`atrim` + `concat` (re-encode), or two segments + the concat
  demuxer (stream-copy, keyframe-bound). Candidate for 1.7.
