import { listen } from "@tauri-apps/api/event";

/**
 * Subscribe to a Tauri event, unwrapping the envelope so the caller gets the
 * payload directly. Returns the unlisten function. Domain services wrap this
 * with typed helpers (e.g. {@link jobsService} exposes onProgress/onDone/onLog)
 * rather than each re-deriving the listen boilerplate.
 */
export function on<T>(
  event: string,
  cb: (payload: T) => void,
): Promise<() => void> {
  return listen<T>(event, (e) => cb(e.payload));
}
