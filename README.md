<div align="center">

# FFkit

### FFmpeg, finally clickable.

A clean desktop app for compressing and converting video on **Windows, macOS, and Linux** — running real FFmpeg locally, with no cloud, no upload, and no waiting.

**[→ Download & learn more at ffkit.paulmarchiset.me](https://ffkit.paulmarchiset.me)**

</div>

---

## Why FFkit exists

FFmpeg is one of the best pieces of software ever written. It can convert, compress, and repair almost any video or audio file in existence, and it powers a huge share of the media you watch every day.

There's just one catch: it's a command-line tool. To make a video smaller, you're expected to know — and remember — something like:

```
ffmpeg -i input.mov -c:v libx264 -crf 23 -preset slow -c:a aac -b:a 128k output.mp4
```

For most people, that's a wall. So instead they upload their files to a random "free online converter," wait for a slow upload, hand a stranger's server a personal video, and hope there's no watermark or file-size cap at the end.

That trade-off never made sense. Your computer already has everything it needs to do this instantly, offline, and for free.

**FFkit is FFmpeg with a front door.** It bundles a real FFmpeg engine inside a small, native desktop app so that:

- **Anyone** can drop in a file, pick a quality, and click Convert — no flags to memorize.
- **Power users** still get full, raw command-line control when they want it.
- **Everything stays on your machine.** No uploads, no accounts, no tracking, no size limits.

## How to use it

FFkit has two modes, and you can switch between them at any time.

### Simple mode — for everyone

1. **Drop your video in** (or click to browse).
2. **Pick a quality** — Low, Medium, or Lossless.
3. **Click Convert.**

That's it. FFkit picks sensible settings, uses your GPU when it can (NVENC, Apple VideoToolbox, QSV, AMF, VAAPI), and writes the result next to your original file.

### Advanced mode — for everyone else

Need precise control? Advanced mode gives you preset templates for common tasks plus a raw FFmpeg command editor, so you can tune exactly what happens. It even generates the finished command as copy-pasteable text — handy for scripts, CI pipelines, or just learning FFmpeg one click at a time.

### Good to know

- **FFmpeg is built in.** You don't need to install anything else.
- **200+ formats.** If FFmpeg can read it, FFkit can read it — MP4, MKV, MOV, WebM, AVI, and far more.
- **It's completely free.** No premium tier, no trial, no catch.

**Most people should just [download FFkit from the official site](https://ffkit.paulmarchiset.me).** Everything below is for people who want to run it from source or contribute.

---

# Running FFkit from source

FFkit is a [Tauri 2](https://v2.tauri.app/) app: a Rust backend with a React 19 + TypeScript + Tailwind v4 frontend. FFmpeg ships as a *sidecar* — a binary bundled inside the app — so it never touches, needs, or interferes with any FFmpeg already on your system.

Four steps. The only unusual one is step 3: we don't commit ~100 MB executables to git, so you bring your own FFmpeg.

```
1. Install the toolchain     Node + Rust + your platform's build tools
2. Clone and npm install     the frontend
3. Drop in FFmpeg            2 files into src-tauri/binaries/
4. npm run tauri dev         the app opens
```

---

## Step 1 — Install the toolchain

Everyone needs these two:

- **Node.js 20 or newer** and npm — [nodejs.org](https://nodejs.org) (CI builds on Node 24)
- **Rust, stable** — [rustup.rs](https://rustup.rs)

Then the native build tools for your platform:

**Windows** — the [MSVC build tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/), i.e. the "Desktop development with C++" workload. Already there if you have Visual Studio 2019+.

**macOS** — the Xcode Command Line Tools:

```bash
xcode-select --install
```

**Linux** — WebKitGTK and friends (Debian/Ubuntu — the same list CI installs):

```bash
sudo apt-get update
sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf
```

Sanity check — all three should print a version:

```bash
node -v && npm -v && cargo -V
```

## Step 2 — Clone and install the frontend

```bash
git clone https://github.com/PaulMarchiset/ffkit.git
cd ffkit
npm install
```

> **Use `npm install`, not `npm ci`.** The `@tailwindcss/oxide` WASM build pulls in `@emnapi` optional dependencies that npm prunes from the lockfile on Windows, which makes `npm ci`'s strict check fail. `npm install` handles it gracefully — CI does exactly the same thing.

## Step 3 — Drop in FFmpeg

`src-tauri/binaries/` is gitignored and starts empty. Tauri looks for **exact filenames** built from your target triple — one `ffmpeg`, one `ffprobe`:

| Platform | The two files it expects |
|---|---|
| Windows x86-64 | `ffmpeg-x86_64-pc-windows-msvc.exe` · `ffprobe-x86_64-pc-windows-msvc.exe` |
| macOS Apple Silicon | `ffmpeg-aarch64-apple-darwin` · `ffprobe-aarch64-apple-darwin` |
| macOS Intel | `ffmpeg-x86_64-apple-darwin` · `ffprobe-x86_64-apple-darwin` |
| Linux x86-64 | `ffmpeg-x86_64-unknown-linux-gnu` · `ffprobe-x86_64-unknown-linux-gnu` |

Get a name wrong and the build still succeeds — it's the first conversion that fails. Copy-paste rather than type.

Run the block for your platform from the repo root and you're done:

<details open>
<summary><strong>Windows</strong> — PowerShell</summary>

```powershell
New-Item -ItemType Directory -Force src-tauri\binaries | Out-Null
curl.exe -L https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip -o ffmpeg.zip
Expand-Archive -Force ffmpeg.zip -DestinationPath ffmpeg-tmp
$bin = (Get-ChildItem -Directory ffmpeg-tmp\ffmpeg-*-essentials_build).FullName + "\bin"
Copy-Item "$bin\ffmpeg.exe"  src-tauri\binaries\ffmpeg-x86_64-pc-windows-msvc.exe
Copy-Item "$bin\ffprobe.exe" src-tauri\binaries\ffprobe-x86_64-pc-windows-msvc.exe
Remove-Item -Recurse -Force ffmpeg.zip, ffmpeg-tmp
```

`essentials` covers the codecs most people use — x264, x265, VP8/9, AAC, Opus. Swap it for `ffmpeg-release-full.zip` if you want everything.

</details>

<details>
<summary><strong>macOS</strong> — Apple Silicon or Intel</summary>

```bash
mkdir -p src-tauri/binaries

# Pick the triple that matches your Mac:
TRIPLE=aarch64-apple-darwin      # Apple Silicon
# TRIPLE=x86_64-apple-darwin     # Intel

curl -L https://evermeet.cx/ffmpeg/getrelease/ffmpeg/zip  -o ffmpeg.zip
curl -L https://evermeet.cx/ffmpeg/getrelease/ffprobe/zip -o ffprobe.zip
unzip -o ffmpeg.zip && unzip -o ffprobe.zip
mv ffmpeg  "src-tauri/binaries/ffmpeg-$TRIPLE"
mv ffprobe "src-tauri/binaries/ffprobe-$TRIPLE"
chmod +x src-tauri/binaries/ff*
rm ffmpeg.zip ffprobe.zip
```

[evermeet.cx](https://evermeet.cx/ffmpeg/) and [osxexperts.net](https://www.osxexperts.net/) both serve static GPL builds — take the one matching your architecture. Since they're unsigned, Gatekeeper may need one `xattr -d com.apple.quarantine src-tauri/binaries/*` before the first run.

</details>

<details>
<summary><strong>Linux</strong> — x86-64</summary>

```bash
mkdir -p src-tauri/binaries
curl -L https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz -o ffmpeg.tar.xz
tar -xf ffmpeg.tar.xz
mv ffmpeg-master-latest-linux64-gpl/bin/ffmpeg  src-tauri/binaries/ffmpeg-x86_64-unknown-linux-gnu
mv ffmpeg-master-latest-linux64-gpl/bin/ffprobe src-tauri/binaries/ffprobe-x86_64-unknown-linux-gnu
chmod +x src-tauri/binaries/ff*
rm -rf ffmpeg.tar.xz ffmpeg-master-latest-linux64-gpl
```

</details>

Check your work — two files, both carrying your triple:

```bash
ls src-tauri/binaries
```

Any static GPL FFmpeg build works, as long as it has the usual encoders. The sources above are simply the ones CI pulls from, so matching them means matching the shipped app. More detail in [docs/bundled-binaries.md](docs/bundled-binaries.md).

## Step 4 — Run it

```bash
npm run tauri dev
```

The first run compiles the entire Rust dependency tree — **expect 5–10 minutes and a warm laptop.** Every run after that is incremental and takes about a minute. Once the window is open, frontend edits hot-reload instantly; Rust edits trigger a quick recompile and relaunch.

Working on UI only, no Rust needed?

```bash
npm run dev     # Vite alone, in your browser, on http://localhost:5173
```

Much faster, but anything crossing into Tauri — file dialogs, conversions, GPU probing — won't work. That's the trade.

## Building installers

```bash
npm run tauri build
```

Output lands in `src-tauri/target/release/bundle/`: `.exe`/`.msi` on Windows, `.dmg` on macOS, `.deb`/`.rpm`/`.AppImage` on Linux. It's a release Rust build, so give it time. Tauri only builds for the machine you're on — the three-platform matrix lives in CI.

## Running the tests

| Command | What it does |
|---|---|
| `npm run build` | `tsc --noEmit` + `vite build`. The authoritative TypeScript check. |
| `npm run test:unit` | Vitest — component and hook tests against a mocked Tauri IPC layer. |
| `npm run test:e2e` | Playwright — screenshot suite across 6 browser × viewport projects. |

Playwright serves a production build on port `4173`. If a stale preview server is still sitting there, it will happily reuse it and test yesterday's `dist/` — kill it before re-running.

## When something goes wrong

| Symptom | What's actually happening |
|---|---|
| `npm ci` fails on optional deps | Expected. Use `npm install` (see step 2). |
| App opens, but every conversion fails instantly | The sidecar filenames don't match your triple. Re-check step 3. |
| `error: linker 'cc' not found` (Linux) | Missing compiler — `sudo apt-get install build-essential`. |
| Cryptic WebKit errors on Linux | Missing `libwebkit2gtk-4.1-dev`. Re-run the step 1 install. |
| First build looks frozen | It isn't. Cold Rust builds are just slow — let it finish once. |
| Playwright diffs make no sense | Stale server on `:4173`. Kill it, rebuild, re-run. |

## Project structure

```
ffkit/
├── src/                     React frontend
│   ├── components/          UI components
│   ├── lib/                 Tauri wrappers, presets, utilities
│   ├── App.tsx
│   └── main.tsx
├── src-tauri/
│   ├── binaries/            ffmpeg/ffprobe sidecars (gitignored — bring your own)
│   ├── src/
│   │   ├── commands/        Tauri IPC commands
│   │   ├── ffmpeg/          Process management, progress parsing, presets
│   │   ├── state.rs         Shared app state
│   │   └── lib.rs
│   └── tauri.conf.json
├── tests/                   Vitest + Playwright suites
└── .github/workflows/       ci.yml + release.yml
```

CI, releases, code signing, and the auto-updater are wired up in [`.github/workflows/`](.github/workflows/): `ci.yml` builds and verifies across all three platforms, `release.yml` builds, signs, and publishes on a `v*` tag. Both are commented for anyone forking the project.

---

## License

FFkit is licensed under the **[GNU General Public License v3.0](LICENSE)** (GPL-3.0-or-later).

This is a deliberate choice, not a formality. The GPL is a *copyleft* license: you are free to use FFkit for anything, study how it works, change it, and share your changes — but if you distribute a modified version, **you must release your source code under the same license too.**

That single rule is what keeps FFkit open **forever**. Nobody — no company, no fork, not even a future version of this project — can take the code, close it off, and sell a locked-down proprietary version built on your freedoms. Every improvement anyone ships has to stay available to everyone. The software, and any software descended from it, remains free for all its future users.

FFkit also inherits the GPL for a practical reason: it bundles GPL-licensed FFmpeg builds, and a combined work that includes GPL code must itself be GPL. The two align perfectly — which is exactly the point of the license.

---

## Author

Made by **[Paul Marchiset](https://paulmarchiset.me)**.

Official site: **[ffkit.paulmarchiset.me](https://ffkit.paulmarchiset.me)** · Source: **[github.com/PaulMarchiset/ffkit](https://github.com/PaulMarchiset/ffkit)**
