import path from "node:path";

import { FileAssessmentStore } from "./fileStore";
import { supabaseStorageAvailable } from "@/lib/supabase/recordStore";

import { MemoryAssessmentStore } from "./memoryStore";
import { SupabaseAssessmentStore } from "./supabaseStore";
import type { AssessmentStore } from "./types";

export type { AssessmentStore } from "./types";

const globalForStore = globalThis as unknown as { __ctrlAssessmentStore?: AssessmentStore };

/**
 * ASSESSMENT_STORE selects the backend: "supabase" (default when Supabase is configured),
 * "file" (JSON in ./.data/assessments) or "memory".
 * In development the default is "file". In production there is no safe default (serverless
 * disks and memory are ephemeral), so an explicit value is required until a real database
 * implementation is added.
 */
export function getAssessmentStore(): AssessmentStore {
  const cached = globalForStore.__ctrlAssessmentStore;
  // After a code reload in development the cached object may be from the old classes: rebuild it.
  if (cached && (cached instanceof SupabaseAssessmentStore || cached instanceof MemoryAssessmentStore || cached instanceof FileAssessmentStore)) return cached;
  const choice = process.env.ASSESSMENT_STORE || (supabaseStorageAvailable() ? "supabase" : process.env.NODE_ENV === "production" ? "" : "file");
  let store: AssessmentStore;
  if (choice === "supabase") store = new SupabaseAssessmentStore();
  else if (choice === "memory") store = new MemoryAssessmentStore();
  else if (choice === "file") {
    store = new FileAssessmentStore(process.env.ASSESSMENT_DATA_DIR ?? path.join(process.cwd(), ".data", "assessments"));
  } else {
    throw new Error(
      "Assessment storage is not configured. Set the Supabase keys (see docs/SUPABASE.md).",
    );
  }
  globalForStore.__ctrlAssessmentStore = store;
  return store;
}

/** Test hook: replace the active store. */
export function setAssessmentStore(store: AssessmentStore | undefined) {
  globalForStore.__ctrlAssessmentStore = store;
}
