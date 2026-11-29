import { SupabaseRecordStore } from "@/lib/supabase/recordStore";

import type { Assessment, Session } from "../types";
import type { AssessmentStore } from "./types";

/** Supabase (production): see supabase/migrations/…_interview_records.sql. */
export class SupabaseAssessmentStore implements AssessmentStore {
  private records = new SupabaseRecordStore<Assessment, Session>("assessment", (s) => s.assessmentId);
  createAssessment(assessment: Assessment) {
    return this.records.createRecord(assessment);
  }
  getAssessment(id: string) {
    return this.records.getRecord(id);
  }
  saveSession(session: Session) {
    return this.records.saveSession(session);
  }
  getSession(assessmentId: string, sessionId: string) {
    return this.records.getSession(assessmentId, sessionId);
  }
  listSessions(assessmentId: string) {
    return this.records.listSessions(assessmentId);
  }
}
