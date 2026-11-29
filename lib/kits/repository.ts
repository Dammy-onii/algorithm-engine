import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { CandidateSummary, InterviewKit, KitAttempt, QuestionResult, SimulationResult } from "@/lib/live-interview/setup/kitTypes";
import { supabaseConfigured } from "@/lib/supabase/config";
import { supabaseAdmin } from "@/lib/supabase/server";

/**
 * Where interview kits and candidate attempts live: Supabase when configured,
 * JSON files under .data/kits in local development otherwise.
 */
export interface KitRepository {
  createKit(kit: InterviewKit): Promise<void>;
  /** Save a kit's edited title and stages. */
  updateKit(kit: InterviewKit): Promise<void>;
  getKit(id: string): Promise<InterviewKit | undefined>;
  listKitsForOwner(ownerId: string): Promise<InterviewKit[]>;
  createAttempt(attempt: KitAttempt): Promise<void>;
  getAttempt(id: string): Promise<KitAttempt | undefined>;
  listAttempts(kitId: string): Promise<KitAttempt[]>;
  finishAttempt(id: string, at: number): Promise<void>;
  addSimulationResult(id: string, result: SimulationResult): Promise<void>;
  addQuestionResult(id: string, result: QuestionResult): Promise<void>;
  /** Keep the hiring team's generated summary of a candidate. */
  saveSummary(id: string, summary: CandidateSummary): Promise<void>;
}

const SAFE_ID = /^[A-Za-z0-9_-]{6,64}$/;
function assertId(id: string) {
  if (!SAFE_ID.test(id)) throw new Error("Invalid id.");
  return id;
}

/** Keep the best result per challenge (candidates can resubmit). */
export function mergeSimulationResult(results: SimulationResult[], next: SimulationResult): SimulationResult[] {
  const existing = results.find((r) => r.challengeId === next.challengeId);
  if (!existing) return [...results, next];
  if (existing.overallScore >= next.overallScore) return results;
  return results.map((r) => (r.challengeId === next.challengeId ? next : r));
}

/** A multiple-choice test counts once: later submissions for the same test are ignored. */
export function mergeQuestionResult(results: QuestionResult[], next: QuestionResult): QuestionResult[] {
  return results.some((r) => r.stageRefId === next.stageRefId) ? results : [...results, next];
}

export class FileKitRepository implements KitRepository {
  constructor(private readonly root: string) {}

  private async read<T>(file: string): Promise<T | undefined> {
    try {
      return JSON.parse(await readFile(file, "utf8")) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }
  private async write(dir: string, name: string, value: unknown) {
    await mkdir(path.join(this.root, dir), { recursive: true });
    await writeFile(path.join(this.root, dir, `${assertId(name)}.json`), JSON.stringify(value));
  }
  private async readAll<T>(dir: string): Promise<T[]> {
    let names: string[];
    try {
      names = await readdir(path.join(this.root, dir));
    } catch {
      return [];
    }
    const items = await Promise.all(names.filter((n) => n.endsWith(".json")).map((n) => this.read<T>(path.join(this.root, dir, n))));
    return items.filter((item): item is Awaited<T> & T => !!item);
  }

  async updateKit(kit: InterviewKit) {
    await this.write("kits", kit.id, kit);
  }
  async createKit(kit: InterviewKit) {
    await this.write("kits", kit.id, kit);
  }
  async getKit(id: string) {
    return this.read<InterviewKit>(path.join(this.root, "kits", `${assertId(id)}.json`));
  }
  async listKitsForOwner(ownerId: string) {
    return (await this.readAll<InterviewKit>("kits")).filter((k) => k.ownerId === ownerId).sort((a, b) => b.createdAt - a.createdAt);
  }
  async createAttempt(attempt: KitAttempt) {
    await this.write("attempts", attempt.id, attempt);
  }
  async getAttempt(id: string) {
    return this.read<KitAttempt>(path.join(this.root, "attempts", `${assertId(id)}.json`));
  }
  async listAttempts(kitId: string) {
    return (await this.readAll<KitAttempt>("attempts")).filter((a) => a.kitId === kitId).sort((a, b) => b.startedAt - a.startedAt);
  }
  async finishAttempt(id: string, at: number) {
    const attempt = await this.getAttempt(id);
    if (attempt && !attempt.finishedAt) await this.createAttempt({ ...attempt, finishedAt: at });
  }
  async addSimulationResult(id: string, result: SimulationResult) {
    const attempt = await this.getAttempt(id);
    if (attempt) await this.createAttempt({ ...attempt, simulationResults: mergeSimulationResult(attempt.simulationResults, result) });
  }
  async addQuestionResult(id: string, result: QuestionResult) {
    const attempt = await this.getAttempt(id);
    if (attempt) await this.createAttempt({ ...attempt, questionResults: mergeQuestionResult(attempt.questionResults ?? [], result) });
  }
  async saveSummary(id: string, summary: CandidateSummary) {
    const attempt = await this.getAttempt(id);
    if (attempt) await this.createAttempt({ ...attempt, summary });
  }
}

/** In-memory, for tests. */
export class MemoryKitRepository implements KitRepository {
  kits = new Map<string, InterviewKit>();
  attempts = new Map<string, KitAttempt>();
  async createKit(kit: InterviewKit) {
    this.kits.set(kit.id, structuredClone(kit));
  }
  async updateKit(kit: InterviewKit) {
    this.kits.set(kit.id, structuredClone(kit));
  }
  async getKit(id: string) {
    const kit = this.kits.get(id);
    return kit && structuredClone(kit);
  }
  async listKitsForOwner(ownerId: string) {
    return [...this.kits.values()].filter((k) => k.ownerId === ownerId).map((k) => structuredClone(k));
  }
  async createAttempt(attempt: KitAttempt) {
    this.attempts.set(attempt.id, structuredClone(attempt));
  }
  async getAttempt(id: string) {
    const attempt = this.attempts.get(id);
    return attempt && structuredClone(attempt);
  }
  async listAttempts(kitId: string) {
    return [...this.attempts.values()].filter((a) => a.kitId === kitId).map((a) => structuredClone(a));
  }
  async finishAttempt(id: string, at: number) {
    const attempt = this.attempts.get(id);
    if (attempt && !attempt.finishedAt) attempt.finishedAt = at;
  }
  async addSimulationResult(id: string, result: SimulationResult) {
    const attempt = this.attempts.get(id);
    if (attempt) attempt.simulationResults = mergeSimulationResult(attempt.simulationResults, result);
  }
  async addQuestionResult(id: string, result: QuestionResult) {
    const attempt = this.attempts.get(id);
    if (attempt) attempt.questionResults = mergeQuestionResult(attempt.questionResults ?? [], result);
  }
  async saveSummary(id: string, summary: CandidateSummary) {
    const attempt = this.attempts.get(id);
    if (attempt) attempt.summary = structuredClone(summary);
  }
}

interface KitRow {
  id: string;
  owner_id: string;
  company_profile_id: string | null;
  title: string;
  company: string;
  stages: InterviewKit["stages"];
  created_at: string;
}
interface AttemptRow {
  id: string;
  kit_id: string;
  candidate_name: string;
  candidate_email: string;
  started_at: string;
  finished_at: string | null;
  deadline_at: string | null;
  simulation_results: SimulationResult[];
  question_results: QuestionResult[] | null;
  summary: CandidateSummary | null;
}

const kitFromRow = (r: KitRow): InterviewKit => ({
  id: r.id,
  ownerId: r.owner_id,
  companyProfileId: r.company_profile_id,
  title: r.title,
  company: r.company,
  stages: r.stages,
  createdAt: Date.parse(r.created_at),
});
const attemptFromRow = (r: AttemptRow): KitAttempt => ({
  id: r.id,
  kitId: r.kit_id,
  candidateName: r.candidate_name,
  candidateEmail: r.candidate_email,
  startedAt: Date.parse(r.started_at),
  finishedAt: r.finished_at ? Date.parse(r.finished_at) : undefined,
  deadlineAt: r.deadline_at ? Date.parse(r.deadline_at) : undefined,
  summary: r.summary ?? undefined,
  simulationResults: r.simulation_results ?? [],
  questionResults: r.question_results ?? [],
});

function check<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(`Supabase: ${error.message}`);
  return data;
}

/**
 * Supabase-backed. Uses the secret key on the server: callers check ownership
 * (kits are only listed for the signed-in owner) before using it.
 */
export class SupabaseKitRepository implements KitRepository {
  private get db() {
    return supabaseAdmin();
  }
  async createKit(kit: InterviewKit) {
    check(
      await this.db.from("interview_kits").insert({
        id: kit.id,
        owner_id: kit.ownerId,
        company_profile_id: kit.companyProfileId ?? null,
        title: kit.title,
        company: kit.company,
        stages: kit.stages,
        created_at: new Date(kit.createdAt).toISOString(),
      }),
    );
  }
  async updateKit(kit: InterviewKit) {
    check(await this.db.from("interview_kits").update({ title: kit.title, stages: kit.stages }).eq("id", kit.id));
  }
  async getKit(id: string) {
    const row = check(await this.db.from("interview_kits").select("*").eq("id", id).maybeSingle<KitRow>());
    return row ? kitFromRow(row) : undefined;
  }
  async listKitsForOwner(ownerId: string) {
    const rows = check(await this.db.from("interview_kits").select("*").eq("owner_id", ownerId).order("created_at", { ascending: false }).returns<KitRow[]>());
    return (rows ?? []).map(kitFromRow);
  }
  async createAttempt(a: KitAttempt) {
    check(
      await this.db.from("kit_attempts").insert({
        id: a.id,
        kit_id: a.kitId,
        candidate_name: a.candidateName,
        candidate_email: a.candidateEmail,
        started_at: new Date(a.startedAt).toISOString(),
        deadline_at: a.deadlineAt ? new Date(a.deadlineAt).toISOString() : null,
        simulation_results: a.simulationResults,
        question_results: a.questionResults,
      }),
    );
  }
  async getAttempt(id: string) {
    const row = check(await this.db.from("kit_attempts").select("*").eq("id", id).maybeSingle<AttemptRow>());
    return row ? attemptFromRow(row) : undefined;
  }
  async listAttempts(kitId: string) {
    const rows = check(await this.db.from("kit_attempts").select("*").eq("kit_id", kitId).order("started_at", { ascending: false }).returns<AttemptRow[]>());
    return (rows ?? []).map(attemptFromRow);
  }
  async finishAttempt(id: string, at: number) {
    check(await this.db.from("kit_attempts").update({ finished_at: new Date(at).toISOString() }).eq("id", id).is("finished_at", null));
  }
  async addSimulationResult(id: string, result: SimulationResult) {
    const attempt = await this.getAttempt(id);
    if (!attempt) return;
    check(await this.db.from("kit_attempts").update({ simulation_results: mergeSimulationResult(attempt.simulationResults, result) }).eq("id", id));
  }
  async addQuestionResult(id: string, result: QuestionResult) {
    const attempt = await this.getAttempt(id);
    if (!attempt) return;
    check(await this.db.from("kit_attempts").update({ question_results: mergeQuestionResult(attempt.questionResults, result) }).eq("id", id));
  }
  async saveSummary(id: string, summary: CandidateSummary) {
    check(await this.db.from("kit_attempts").update({ summary }).eq("id", id));
  }
}

const globalForKits = globalThis as unknown as { __ctrlKitRepository?: KitRepository };

export function getKitRepository(): KitRepository {
  const cached = globalForKits.__ctrlKitRepository;
  // After a code reload in development the cached object may be from the old class: rebuild it.
  if (cached && (cached instanceof SupabaseKitRepository || cached instanceof FileKitRepository || cached instanceof MemoryKitRepository)) return cached;
  let repo: KitRepository;
  if (supabaseConfigured()) repo = new SupabaseKitRepository();
  else if (process.env.NODE_ENV !== "production") repo = new FileKitRepository(path.join(process.cwd(), ".data", "kits"));
  else throw new Error("Interview kits need Supabase in production (see docs/SUPABASE.md).");
  globalForKits.__ctrlKitRepository = repo;
  return repo;
}

/** Test hook. */
export function setKitRepository(repo: KitRepository | undefined) {
  globalForKits.__ctrlKitRepository = repo;
}
