import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../server/geminiToken", () => ({
  createLiveCredentials: vi.fn(async () => ({ token: "auth_tokens/test", model: "gemini-test", expiresAt: 0 })),
  GeminiNotConfiguredError: class extends Error {},
}));
vi.mock("../scoring", () => ({
  scoreTranscript: vi.fn(async () => ({ createdAt: 1, results: [], combined: [], overall: 3.5 })),
}));

import { createLinkToken, verifyLinkToken } from "@/lib/assessment/server/link";

import { getDemoInterview } from "../demos";
import { createInterview, finishCall, saveTranscript, startCall, validateBrief } from "../server/service";
import { MemoryLiveInterviewStore } from "../server/store";

const demoBrief = getDemoInterview("payments-backend")!.brief;
const briefInput = {
  ...demoBrief,
  competencies: demoBrief.competencies.map(({ name, weight, lookFor, redFlags }) => ({ name, weight, lookFor, redFlags })),
};

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code });
}

describe("validateBrief", () => {
  it("accepts the demo brief and always protects the rubric", () => {
    const brief = validateBrief(briefInput);
    expect(brief.competencies.map((c) => c.id)).toEqual(["c1", "c2", "c3", "c4"]);
    expect(brief.doNotReveal[0]).toMatch(/rubric/);
  });

  it("rejects briefs without competencies or topics", () => {
    expect(() => validateBrief({ ...briefInput, competencies: [] })).toThrow(/competencies/);
    expect(() => validateBrief({ ...briefInput, mustCover: [] })).toThrow(/topic/);
    expect(() => validateBrief({ ...briefInput, durationMinutes: 300 })).toThrow(/Duration/);
  });
});

describe("live link tokens", () => {
  it("cannot be swapped with assessment or review tokens", () => {
    const token = createLinkToken("live-candidate", "abc123XYZ");
    expect(verifyLinkToken("live-candidate", token)).toBe("abc123XYZ");
    expect(verifyLinkToken("live-review", token)).toBeUndefined();
    expect(verifyLinkToken("candidate", token)).toBeUndefined();
  });
});

describe("call lifecycle", () => {
  let store: MemoryLiveInterviewStore;
  beforeEach(() => {
    store = new MemoryLiveInterviewStore();
  });

  it("starts one call per link, allows reconnecting from the same browser, then scores it", async () => {
    const interview = await createInterview(store, { title: "Payments engineer", brief: briefInput });
    const first = await startCall(store, interview.id, { name: "Ade", email: "ade@example.com" });
    expect(first.credentials.token).toBe("auth_tokens/test");

    await expectCode(startCall(store, interview.id, { name: "Other", email: "o@example.com" }), "link_used");
    const again = await startCall(store, interview.id, { sessionId: first.sessionId });
    expect(again.sessionId).toBe(first.sessionId);

    const turns = [{ speaker: "candidate", text: "I would add idempotency keys.", at: 1000 }];
    await saveTranscript(store, interview.id, first.sessionId, { transcript: turns, notes: [] });
    expect((await store.getSession(interview.id, first.sessionId))?.transcript).toHaveLength(1);

    const done = await finishCall(store, interview.id, first.sessionId, { transcript: turns, notes: [{ topic: "t", summary: "s", at: 1 }] });
    expect(done.status).toBe("scored");
    expect(done.report?.overall).toBe(3.5);
    await expectCode(saveTranscript(store, interview.id, first.sessionId, { transcript: [] }), "already_submitted");
  });

  it("validates the candidate's details", async () => {
    const interview = await createInterview(store, { title: "Payments engineer", brief: briefInput });
    await expectCode(startCall(store, interview.id, { name: "Ade", email: "not-an-email" }), "invalid");
  });
});

describe("camera", () => {
  it("defaults to optional and only sends video when allowed and turned on", async () => {
    const { cameraAllowed, sanitizeCamera } = await import("../server/service");
    const brief = validateBrief(briefInput);
    expect(brief.camera).toBe("optional");
    expect(cameraAllowed(brief, true)).toBe(true);
    expect(cameraAllowed(brief, false)).toBe(false);
    expect(cameraAllowed({ ...brief, camera: "off" }, true)).toBe(false);
    expect(validateBrief({ ...briefInput, camera: "required" }).camera).toBe("required");

    const clean = sanitizeCamera({ faceVisible: 3, lookingAwayWhileAnswering: 0.2, glances: { down: 4, sideways: 9 }, readingEpisodes: "x" });
    expect(clean?.faceVisible).toBe(1);
    expect(clean?.glances).toEqual({ down: 4 });
    expect(clean?.readingEpisodes).toBe(0);
    expect(sanitizeCamera(null)).toBeUndefined();
  });
});
