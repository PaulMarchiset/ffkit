import { invoke } from "@tauri-apps/api/core";
import { on } from "@/lib/events";
import type {
  EncoderList,
  JobDoneEvent,
  JobLogEvent,
  JobProgressEvent,
  JobSpec,
  JobStatus,
} from "@/lib/types";

/**
 * The IPC seam for everything job-related: starting/cancelling/clearing jobs,
 * listing them, probing encoder support, and subscribing to live job events.
 * Components and hooks go through this service so the actual Tauri calls live
 * in exactly one place (see also {@link settingsService}, {@link filesService}).
 */
export const jobsService = {
  start: (spec: JobSpec): Promise<string> => invoke("start_job", { spec }),
  startBatch: (specs: JobSpec[]): Promise<string[]> =>
    invoke("start_jobs", { specs }),
  cancel: (id: string): Promise<void> => invoke("cancel_job", { id }),
  clear: (id: string): Promise<void> => invoke("clear_job", { id }),
  list: (): Promise<JobStatus[]> => invoke("list_jobs"),
  detectEncoders: (): Promise<EncoderList> => invoke("detect_encoders"),

  onProgress: (cb: (e: JobProgressEvent) => void): Promise<() => void> =>
    on<JobProgressEvent>("job-progress", cb),
  onDone: (cb: (e: JobDoneEvent) => void): Promise<() => void> =>
    on<JobDoneEvent>("job-done", cb),
  onLog: (cb: (e: JobLogEvent) => void): Promise<() => void> =>
    on<JobLogEvent>("job-log", cb),
};
