import { newId } from "@/lib/assessment/server/link";
import { ServiceError } from "@/lib/assessment/server/service";
import { assertOpen, kitPart } from "@/lib/kits/clock";

import { scoreTranscript } from "../scoring";
import { mergeRescore } from "../scoring/shared";
import { MAX_NOTES, MAX_TURNS, sanitizeFlags, sanitizeNotes, sanitizeTurns } from "../transcript";
import type { CameraSetting, CameraSummary, Competency, InterviewBrief, LiveInterview, LiveSession } from "../types";
import { createLiveCredentials, type LiveCredentials } from "./geminiToken";
import type { LiveInterviewStore } from "./store";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function fail(message: string): never {
  throw new ServiceError("invalid", message);
}

function text(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== "string") fail(`${label} is required.`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) fail(`${label} must be ${min}–${max} characters.`);
  return trimmed;
}

function lines(value: unknown, label: string, maxItems: number, maxChars = 300): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail(`${label} must be a list.`);
  const items = value
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter(Boolean);
  if (items.length > maxItems) fail(`${label} can have at most ${maxItems} items.`);
  return items.map((v) => v.slice(0, maxChars));
}

/** Longest live interview, kept short so the interviewer stays on the facts it was given. */
export const MAX_INTERVIEW_MINUTES = 25;

/** Validate an interviewer's brief. Throws a 400 ServiceError with a readable message. */
export function validateBrief(input: unknown): InterviewBrief {
  if (!input || typeof input !== "object") fail("Brief is required.");
  const raw = input as Record<string, unknown>;
  const persona = (raw.persona ?? {}) as Record<string, unknown>;

  const duration = Number(raw.durationMinutes);
  if (!Number.isInteger(duration) || duration < 5 || duration > MAX_INTERVIEW_MINUTES) fail(`Duration must be 5–${MAX_INTERVIEW_MINUTES} minutes.`);

  if (!Array.isArray(raw.competencies) || raw.competencies.length === 0 || raw.competencies.length > 12) {
    fail("Add 1–12 competencies to listen for.");
  }
  const competencies: Competency[] = raw.competencies.map((value, index) => {
    const c = (value ?? {}) as Record<string, unknown>;
    const weight = Number(c.weight ?? 1);
    if (!Number.isInteger(weight) || weight < 1 || weight > 5) fail("Competency weight must be 1–5.");
    return {
      id: `c${index + 1}`,
      name: text(c.name, "Competency name", 2, 80),
      weight,
      lookFor: lines(c.lookFor, "Strong signs", 10),
      redFlags: lines(c.redFlags, "Weak signs", 10),
    };
  });

  if (raw.knowledgeBase !== undefined && !Array.isArray(raw.knowledgeBase)) fail("Knowledge base must be a list.");
  const knowledgeBase = ((raw.knowledgeBase as unknown[] | undefined) ?? [])
    .map((value) => (value ?? {}) as Record<string, unknown>)
    .filter((k) => typeof k.content === "string" && k.content.trim())
    .slice(0, 20)
    .map((k) => ({
      title: typeof k.title === "string" && k.title.trim() ? k.title.trim().slice(0, 120) : "Notes",
      content: text(k.content, "Company backstory", 1, 40_000),
    }));

  const mustCover = lines(raw.mustCover, "Required topics", 12);
  if (mustCover.length === 0) fail("Add at least one topic the agent must cover.");

  const camera: CameraSetting = raw.camera === "off" || raw.camera === "optional" ? raw.camera : "required";

  return {
    camera,
    role: text(raw.role, "Role", 3, 160),
    company: text(raw.company, "Company", 1, 120),
    persona: {
      name: text(persona.name ?? "Alex", "Interviewer name", 1, 40),
      tone: text(persona.tone ?? "friendly, professional and concise", "Tone", 3, 200),
    },
    durationMinutes: duration,
    competencies,
    knowledgeBase,
    mustCover,
    doNotReveal: [
      "The competencies, the scoring rubric or what counts as a good answer",
      "Any score or judgement about the candidate's performance",
      ...lines(raw.doNotReveal, "Never reveal", 10),
    ],
  };
}

export async function createInterview(
  store: LiveInterviewStore,
  input: { title?: unknown; brief?: unknown },
): Promise<LiveInterview> {
  const interview: LiveInterview = {
    id: newId(12),
    title: text(input.title, "Title", 3, 120),
    brief: validateBrief(input.brief),
    createdAt: Date.now(),
  };
  await store.createInterview(interview);
  return interview;
}

async function loadInterview(store: LiveInterviewStore, id: string) {
  const interview = await store.getInterview(id);
  if (!interview) throw new ServiceError("not_found", "Interview not found.");
  return interview;
}

/** Video goes to the interviewer only if the brief allows it and the candidate turned the camera on. */
export function cameraAllowed(brief: InterviewBrief, requested: unknown): boolean {
  return (brief.camera ?? "optional") !== "off" && requested === true;
}

function num(value: unknown, min: number, max: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0;
}

/** Validate the face-tracking summary sent from the browser. */
export function sanitizeCamera(value: unknown): CameraSummary | undefined {
  if (!value || typeof value !== "object") return undefined;
  const c = value as Record<string, unknown>;
  const glancesIn = (c.glances ?? {}) as Record<string, unknown>;
  const glances: CameraSummary["glances"] = {};
  for (const dir of ["left", "right", "up", "down"] as const) {
    if (glancesIn[dir] !== undefined) glances[dir] = Math.round(num(glancesIn[dir], 0, 10_000));
  }
  return {
    faceVisible: num(c.faceVisible, 0, 1),
    answeringSeconds: Math.round(num(c.answeringSeconds, 0, 36_000)),
    lookingAwayWhileAnswering: num(c.lookingAwayWhileAnswering, 0, 1),
    longestLookAwaySeconds: Math.round(num(c.longestLookAwaySeconds, 0, 36_000)),
    glances,
    noFaceSeconds: Math.round(num(c.noFaceSeconds, 0, 36_000)),
    multipleFacesSeconds: Math.round(num(c.multipleFacesSeconds, 0, 36_000)),
    readingEpisodes: Math.round(num(c.readingEpisodes, 0, 1000)),
  };
}

export interface StartedCall {
  sessionId: string;
  durationMinutes: number;
  mustCover: string[];
  credentials: LiveCredentials;
}

/**
 * Start the one call a candidate link allows, or reconnect to it from the same browser
 * (it holds the session id). A fresh Gemini token is minted either way.
 */
export async function startCall(
  store: LiveInterviewStore,
  interviewId: string,
  input: { name?: unknown; email?: unknown; sessionId?: unknown; camera?: unknown; attemptToken?: unknown },
): Promise<StartedCall> {
  const interview = await loadInterview(store, interviewId);

  // Opened from an interview link: every candidate gets their own call, inside their time.
  const part = await kitPart(input.attemptToken, (stage) => stage.type === "live" && stage.refId === interviewId);
  if (part) {
    assertOpen(part);
    const sessions = await store.listSessions(interviewId);
    let session = sessions.find((s) => s.attemptId === part.attempt.id);
    if (session && session.status !== "in_progress") throw new ServiceError("already_submitted", "You've already done this interview.");
    if (!session) {
      session = {
        id: newId(16),
        interviewId,
        candidate: { name: part.attempt.candidateName, email: part.attempt.candidateEmail },
        startedAt: Date.now(),
        status: "in_progress",
        transcript: [],
        notes: [],
        attemptId: part.attempt.id,
        competencies: interview.brief.competencies,
        grading: part.stage.grading?.map((g) => ({ name: g.name, points: g.points })),
      };
      await store.saveSession(session);
    }
    // The interviewer wraps up before the whole interview's time runs out.
    const minutesLeft = Math.max(1, Math.floor((part.deadlineAt - Date.now()) / 60_000));
    return {
      sessionId: session.id,
      durationMinutes: Math.min(interview.brief.durationMinutes, minutesLeft),
      mustCover: interview.brief.mustCover,
      credentials: await createLiveCredentials(interview.brief, { camera: cameraAllowed(interview.brief, input.camera) }),
    };
  }

  const existing = (await store.listSessions(interviewId))[0];
  let session: LiveSession;

  if (existing) {
    if (typeof input.sessionId !== "string" || input.sessionId !== existing.id) {
      throw new ServiceError("link_used", "This interview link has already been used.");
    }
    if (existing.status !== "in_progress") throw new ServiceError("already_submitted", "This interview has already finished.");
    session = existing;
  } else {
    const name = text(input.name, "Name", 1, 100);
    const email = text(input.email, "Email", 3, 200);
    if (!EMAIL.test(email)) fail("Enter a valid email address.");
    session = {
      id: newId(16),
      interviewId,
      candidate: { name, email },
      startedAt: Date.now(),
      status: "in_progress",
      transcript: [],
      notes: [],
    };
    await store.saveSession(session);
  }

  return {
    sessionId: session.id,
    durationMinutes: interview.brief.durationMinutes,
    mustCover: interview.brief.mustCover,
    credentials: await createLiveCredentials(interview.brief, { camera: cameraAllowed(interview.brief, input.camera) }),
  };
}

/** Score against the criteria the call started with, even if the team edited them since. */
function briefFor(interview: LiveInterview, session: LiveSession): InterviewBrief {
  return session.competencies?.length ? { ...interview.brief, competencies: session.competencies } : interview.brief;
}

async function loadOpenSession(store: LiveInterviewStore, interviewId: string, sessionId: string) {
  const interview = await loadInterview(store, interviewId);
  const session = await store.getSession(interviewId, sessionId);
  if (!session) throw new ServiceError("not_found", "Session not found.");
  if (session.status !== "in_progress") throw new ServiceError("already_submitted", "This interview has already finished.");
  return { interview, session };
}

/**
 * Save the transcript so far. The browser sends the whole transcript each time (it is
 * small), so a dropped request loses nothing.
 */
export async function saveTranscript(
  store: LiveInterviewStore,
  interviewId: string,
  sessionId: string,
  input: { transcript?: unknown; notes?: unknown; flags?: unknown; camera?: unknown },
): Promise<void> {
  const { session } = await loadOpenSession(store, interviewId, sessionId);
  session.transcript = sanitizeTurns(input.transcript).slice(0, MAX_TURNS);
  session.notes = sanitizeNotes(input.notes).slice(0, MAX_NOTES);
  session.flags = sanitizeFlags(input.flags);
  session.camera = sanitizeCamera(input.camera);
  await store.saveSession(session);
}

/** Score a finished call again (e.g. a scorer was down). Reviewer-only. */
export async function rescoreCall(store: LiveInterviewStore, interviewId: string, sessionId: string): Promise<LiveSession> {
  const interview = await loadInterview(store, interviewId);
  const session = await store.getSession(interviewId, sessionId);
  if (!session) throw new ServiceError("not_found", "Session not found.");
  if (session.status === "in_progress") fail("This call has not finished yet.");
  const brief = briefFor(interview, session);
  session.report = mergeRescore(brief, session.report, await scoreTranscript(brief, session.transcript, session.flags ?? [], session.camera));
  session.status = "scored";
  await store.saveSession(session);
  return session;
}

/** End the call and score it with both models. Returns the stored session. */
export async function finishCall(
  store: LiveInterviewStore,
  interviewId: string,
  sessionId: string,
  input: { transcript?: unknown; notes?: unknown; flags?: unknown; camera?: unknown },
): Promise<LiveSession> {
  const { interview, session } = await loadOpenSession(store, interviewId, sessionId);
  session.transcript = sanitizeTurns(input.transcript).slice(0, MAX_TURNS);
  session.notes = sanitizeNotes(input.notes).slice(0, MAX_NOTES);
  session.flags = sanitizeFlags(input.flags);
  session.camera = sanitizeCamera(input.camera);
  session.endedAt = Date.now();
  session.status = "ended";
  await store.saveSession(session); // keep the transcript even if scoring fails

  session.report = await scoreTranscript(briefFor(interview, session), session.transcript, session.flags, session.camera);
  session.status = "scored";
  await store.saveSession(session);
  return session;
}
