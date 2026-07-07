import type { Quality } from "./types";

function pathSeparator(path: string): string {
  return path.includes("\\") ? "\\" : "/";
}

export function parentDir(path: string): string {
  const sep = pathSeparator(path);
  const idx = path.lastIndexOf(sep);
  return idx >= 0 ? path.slice(0, idx) : path;
}

export function basename(path: string): string {
  const sep = pathSeparator(path);
  const idx = path.lastIndexOf(sep);
  return idx >= 0 ? path.slice(idx + 1) : path;
}

function stripExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot >= 0 ? filename.slice(0, dot) : filename;
}

/** Source file extension without the dot, lowercased (empty when none). */
function extension(filename: string): string {
  const base = basename(filename);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

/** Local calendar date as YYYY-MM-DD. */
function formatDate(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Swap a path's file extension for `ext` (given without a leading dot),
 * preserving the directory and base name. Handles names with multiple dots and
 * names with no extension. Used to make an output path match the container a
 * command actually encodes (e.g. turn `clip_ffkit.mp4` into `clip_ffkit.webm`).
 */
export function replaceExtension(path: string, ext: string): string {
  const sep = pathSeparator(path);
  const base = basename(path);
  const name = stripExtension(base);
  // basename === path means there was no separator; don't re-prefix the dir.
  const prefix = base === path ? "" : `${parentDir(path)}${sep}`;
  return `${prefix}${name}.${ext}`;
}

function isWindowsPath(path: string): boolean {
  return path.includes("\\") || /^[A-Za-z]:/.test(path);
}

/**
 * Pre-flight check on a computed output path: ffmpeg rejects an output whose
 * file name has no extension (it can't pick a muxer) or, on Windows, contains a
 * reserved character (`< > : " | ? *`) — both surface as the cryptic "Error
 * opening output files: Invalid argument". Returns a describable issue (an i18n
 * key + the offending name/char) so the UI can explain it before spawning, or
 * null when the path is fine. Only the file name is inspected, not the folder.
 */
export function outputPathIssue(
  path: string,
): { key: "noExtension" | "illegalChar"; name: string; char?: string } | null {
  const name = basename(path);
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).trim() : "";
  if (!ext) return { key: "noExtension", name };
  // Reserved characters are a Windows constraint; POSIX names allow them, so
  // don't flag them on non-Windows paths (the app's cross-platform targets).
  if (isWindowsPath(path)) {
    const match = name.match(/[<>:"|?*]/);
    if (match) return { key: "illegalChar", name, char: match[0] };
  }
  return null;
}

/**
 * Substitute a `{token}` in a naming pattern. When `value` is empty (e.g. an
 * absent {quality} in a preset run, or a source with no extension), the token
 * *and* one adjacent `_` separator are removed too — so `{name}_{quality}_ffkit`
 * collapses to `{name}_ffkit` instead of leaving a stray `__`. Non-empty values
 * are substituted literally, leaving the rest of the name (incl. any real double
 * underscores in {name}) untouched.
 */
function fillPlaceholder(pattern: string, token: string, value: string): string {
  if (value === "") {
    return pattern
      .split(`_${token}`).join("")
      .split(`${token}_`).join("")
      .split(token).join("");
  }
  return pattern.split(token).join(value);
}

export function defaultOutputPath(
  inputPath: string,
  namingPattern: string,
  folderOverride?: string,
  quality?: Quality,
): string {
  const sep = pathSeparator(inputPath);
  const dir = folderOverride ?? parentDir(inputPath);
  const name = stripExtension(basename(inputPath));
  // {ext} is the source extension — the output container is always .mp4.
  const parts: [string, string][] = [
    ["{name}", name],
    ["{date}", formatDate(new Date())],
    ["{quality}", quality ?? ""],
    ["{ext}", extension(inputPath)],
  ];
  const outName = parts.reduce(
    (acc, [token, value]) => fillPlaceholder(acc, token, value),
    namingPattern,
  );
  return `${dir}${sep}${outName}.mp4`;
}
