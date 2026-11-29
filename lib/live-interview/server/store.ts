import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { SupabaseRecordStore, supabaseStorageAvailable } from "@/lib/supabase/recordStore";

import type { LiveInterview, LiveSession } from "../types";

export interface LiveInterviewStore {
  createInterview(interview: LiveInterview): Promise<void>;
  getInterview(id: string): Promise<LiveInterview | undefined>;
  saveSession(session: LiveSession): Promise<void>;
  getSession(interviewId: string, sessionId: string): Promise<LiveSession | undefined>;
  listSessions(interviewId: string): Promise<LiveSession[]>;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const SAFE_ID = /^[A-Za-z0-9_-]{6,64}$/;

function assertId(id: string) {
  if (!SAFE_ID.test(id)) throw new Error("Invalid id.");
  return id;
}

export class MemoryLiveInterviewStore implements LiveInterviewStore {
  private interviews = new Map<string, LiveInterview>();
  private sessions = new Map<string, LiveSession>();

  async createInterview(interview: LiveInterview) {
    this.interviews.set(interview.id, clone(interview));
  }
  async getInterview(id: string) {
    const found = this.interviews.get(id);
    return found ? clone(found) : undefined;
  }
  async saveSession(session: LiveSession) {
    this.sessions.set(`${session.interviewId}/${session.id}`, clone(session));
  }
  async getSession(interviewId: string, sessionId: string) {
    const found = this.sessions.get(`${interviewId}/${sessionId}`);
    return found ? clone(found) : undefined;
  }
  async listSessions(interviewId: string) {
    return [...this.sessions.values()]
      .filter((s) => s.interviewId === interviewId)
      .map(clone)
      .sort((a, b) => a.startedAt - b.startedAt);
  }
}

/** JSON on disk, for local development and single-machine pilots (same caveats as assessments). */
export class FileLiveInterviewStore implements LiveInterviewStore {
  constructor(private readonly root: string) {}

  private async readJson<T>(file: string): Promise<T | undefined> {
    try {
      return JSON.parse(await readFile(file, "utf8")) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  private dir(id: string) {
    return path.join(this.root, assertId(id));
  }

  async createInterview(interview: LiveInterview) {
    const dir = this.dir(interview.id);
    await mkdir(path.join(dir, "sessions"), { recursive: true });
    await writeFile(path.join(dir, "interview.json"), JSON.stringify(interview));
  }
  async getInterview(id: string) {
    return this.readJson<LiveInterview>(path.join(this.dir(id), "interview.json"));
  }
  async saveSession(session: LiveSession) {
    const dir = path.join(this.dir(session.interviewId), "sessions");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${assertId(session.id)}.json`), JSON.stringify(session));
  }
  async getSession(interviewId: string, sessionId: string) {
    return this.readJson<LiveSession>(path.join(this.dir(interviewId), "sessions", `${assertId(sessionId)}.json`));
  }
  async listSessions(interviewId: string) {
    const dir = path.join(this.dir(interviewId), "sessions");
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return [];
    }
    const sessions = await Promise.all(
      names.filter((n) => n.endsWith(".json")).map((n) => this.readJson<LiveSession>(path.join(dir, n))),
    );
    return sessions.filter((s): s is LiveSession => !!s).sort((a, b) => a.startedAt - b.startedAt);
  }
}

/** Supabase (production): see supabase/migrations/…_interview_records.sql. */
export class SupabaseLiveInterviewStore implements LiveInterviewStore {
  private records = new SupabaseRecordStore<LiveInterview, LiveSession>("live", (s) => s.interviewId);
  createInterview(interview: LiveInterview) {
    return this.records.createRecord(interview);
  }
  getInterview(id: string) {
    return this.records.getRecord(id);
  }
  saveSession(session: LiveSession) {
    return this.records.saveSession(session);
  }
  getSession(interviewId: string, sessionId: string) {
    return this.records.getSession(interviewId, sessionId);
  }
  listSessions(interviewId: string) {
    return this.records.listSessions(interviewId);
  }
}

const globalForStore = globalThis as unknown as { __ctrlLiveInterviewStore?: LiveInterviewStore };

/**
 * Same ASSESSMENT_STORE switch as codebase assessments: "supabase" (the default when
 * Supabase is configured), "file" (local development default) or "memory".
 */
export function getLiveInterviewStore(): LiveInterviewStore {
  const cached = globalForStore.__ctrlLiveInterviewStore;
  // After a code reload in development the cached object may be from the old classes: rebuild it.
  if (cached && (cached instanceof SupabaseLiveInterviewStore || cached instanceof MemoryLiveInterviewStore || cached instanceof FileLiveInterviewStore)) return cached;
  const choice = process.env.ASSESSMENT_STORE || (supabaseStorageAvailable() ? "supabase" : process.env.NODE_ENV === "production" ? "" : "file");
  let store: LiveInterviewStore;
  if (choice === "supabase") store = new SupabaseLiveInterviewStore();
  else if (choice === "memory") store = new MemoryLiveInterviewStore();
  else if (choice === "file") {
    store = new FileLiveInterviewStore(process.env.LIVE_INTERVIEW_DATA_DIR ?? path.join(process.cwd(), ".data", "live-interviews"));
  } else {
    throw new Error("Interview storage is not configured. Set the Supabase keys (see docs/SUPABASE.md).");
  }
  globalForStore.__ctrlLiveInterviewStore = store;
  return store;
}

/** Test hook. */
export function setLiveInterviewStore(store: LiveInterviewStore | undefined) {
  globalForStore.__ctrlLiveInterviewStore = store;
}
