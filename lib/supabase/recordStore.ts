import { supabaseAdmin } from "./server";

/**
 * A record with candidate sessions under it, kept as JSON in Supabase. Backs both live
 * interviews and codebase assessments (see supabase/migrations/…_interview_records.sql).
 * Server-only: uses the secret key, so callers check access (signed links) first.
 */
export class SupabaseRecordStore<TRecord extends { id: string }, TSession extends { id: string; startedAt: number }> {
  constructor(
    private readonly kind: "live" | "assessment",
    private readonly parentOf: (session: TSession) => string,
  ) {}

  private get db() {
    return supabaseAdmin();
  }

  private check<T>({ data, error }: { data: T; error: { message: string } | null }): T {
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data;
  }

  async createRecord(record: TRecord) {
    this.check(await this.db.from("interview_records").upsert({ kind: this.kind, id: record.id, data: record }));
  }

  async getRecord(id: string): Promise<TRecord | undefined> {
    const row = this.check(
      await this.db.from("interview_records").select("data").eq("kind", this.kind).eq("id", id).maybeSingle<{ data: TRecord }>(),
    );
    return row?.data;
  }

  async saveSession(session: TSession) {
    this.check(
      await this.db.from("interview_record_sessions").upsert({
        kind: this.kind,
        parent_id: this.parentOf(session),
        id: session.id,
        data: session,
        started_at: new Date(session.startedAt).toISOString(),
        updated_at: new Date().toISOString(),
      }),
    );
  }

  async getSession(parentId: string, sessionId: string): Promise<TSession | undefined> {
    const row = this.check(
      await this.db
        .from("interview_record_sessions")
        .select("data")
        .eq("kind", this.kind)
        .eq("parent_id", parentId)
        .eq("id", sessionId)
        .maybeSingle<{ data: TSession }>(),
    );
    return row?.data;
  }

  async listSessions(parentId: string): Promise<TSession[]> {
    const rows = this.check(
      await this.db
        .from("interview_record_sessions")
        .select("data")
        .eq("kind", this.kind)
        .eq("parent_id", parentId)
        .order("started_at", { ascending: true })
        .returns<{ data: TSession }[]>(),
    );
    return (rows ?? []).map((r) => r.data);
  }
}

/** True when the server can use Supabase for storage (URL, publishable and secret keys set). */
export function supabaseStorageAvailable(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) &&
      (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY),
  );
}
