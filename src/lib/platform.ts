/**
 * True when the app runs on macOS. Derived from the webview user-agent (the
 * macOS WKWebView always reports "Macintosh"), so it's synchronous and needs no
 * extra Tauri OS plugin. Used to defer the window chrome to the native macOS
 * traffic lights (see tauri.macos.conf.json + WindowControls in App).
 */
export const isMacOS =
  typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);
