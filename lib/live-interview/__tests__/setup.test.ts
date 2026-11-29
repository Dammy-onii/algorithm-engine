import { beforeEach, describe, expect, it, vi } from "vitest";

import { createLinkToken, verifyLinkToken } from "@/lib/assessment/server/link";

const loadKitTokenFor = (kitId: string) => createLinkToken("kit-candidate", kitId);
import { getAssessmentStore, setAssessmentStore } from "@/lib/assessment/storage";
import { MemoryAssessmentStore } from "@/lib/assessment/storage/memoryStore";

import { candidateRows } from "@/lib/kits/dashboard";
import { MemoryKitRepository, setKitRepository } from "@/lib/kits/repository";
import { startSession } from "@/lib/assessment/server/service";

import { MemoryLiveInterviewStore } from "../server/store";
import { interviewCatalog } from "../setup/catalog";
import {
  createInterviewKit,
  updateKit,
  finishAttempt,
  loadKit,
  loadQuestionStage,
  pointsToWeight,
  publicQuestions,
  recordSimulationResult,
  startAttempt,
  attemptStatus,
  submitQuestionAnswers,
} from "../setup/kit";
import { htmlToText, parseWebsiteUrl } from "../setup/website";

const live = {
  title: "Support lead conversation",
  role: "Customer support lead",
  difficulty: "medium",
  durationMinutes: 15,
  scenario: "A hypothetical outage left 200 clinics without calendars for an afternoon.",
  mustCover: ["Triage", "Communication"],
  grading: [
    { name: "Customer empathy", points: 20, checks: "c", fullMarks: "f", partialMarks: "p", lookFor: ["Acknowledges impact"], redFlags: [] },
    { name: "Prioritisation", points: 11, checks: "c", fullMarks: "f", partialMarks: "p", lookFor: [], redFlags: [] },
    { name: "Communication", points: 3, checks: "c", fullMarks: "f", partialMarks: "p", lookFor: [], redFlags: [] },
  ],
};

describe("interview kits", () => {
  let store: MemoryLiveInterviewStore;
  let kits: MemoryKitRepository;
  const owner = { id: "owner-1" };
  beforeEach(() => {
    store = new MemoryLiveInterviewStore();
    kits = new MemoryKitRepository();
    setAssessmentStore(new MemoryAssessmentStore());
  });

  it("orders stages by difficulty, then simulations, codebase fixes and the live interview", async () => {
    const catalog = interviewCatalog();
    const hardCode = catalog.find((i) => i.type === "codebase" && i.difficulty === "hard")!;
    const easyCode = catalog.find((i) => i.type === "codebase" && i.difficulty === "easy")!;
    const mediumSims = catalog.filter((i) => i.type === "simulation" && i.difficulty === "medium" && i.group === catalog.find((s) => s.type === "simulation")!.group);
    const kit = await createInterviewKit(store, kits, owner, {
      company: "Clinicly",
      backstory: "Clinicly makes scheduling software for clinics.",
      items: [hardCode.id, ...mediumSims.map((s) => s.id), easyCode.id],
      live,
    });
    expect(kit.stages.map((s) => [s.difficulty, s.type])).toEqual([
      ["easy", "codebase"],
      ...(mediumSims.length ? [["medium", "simulation"]] : []),
      ["medium", "live"],
      ["hard", "codebase"],
    ]);
    const liveStage = kit.stages.find((s) => s.type === "live")!;
    const interviewId = verifyLinkToken("live-candidate", liveStage.candidatePath.split("/").pop()!)!;
    const interview = await store.getInterview(interviewId);
    expect(interview?.brief.competencies.map((c) => c.weight)).toEqual([5, 3, 1]);
    expect(interview?.brief.competencies[0].lookFor[1]).toContain("All 20 points");
    expect(interview?.brief.knowledgeBase).toHaveLength(2);
  });

  it("saves the team's edits to the kit and the interviews behind it", async () => {
    const catalog = interviewCatalog();
    const code = catalog.find((i) => i.type === "codebase")!;
    const sim = catalog.find((i) => i.type === "simulation")!;
    const kit = await createInterviewKit(store, kits, owner, { company: "Clinicly", backstory: "Clinicly makes scheduling software.", items: [code.id, sim.id], live });
    const liveStage = kit.stages.find((s) => s.type === "live")!;
    expect((await store.getInterview(liveStage.refId))?.brief.camera).toBe("required");

    const simStage = kit.stages.find((s: { type: string }) => s.type === "simulation")!;
    const codeStage = kit.stages.find((s) => s.type === "codebase")!;
    const updated = await updateKit(kits, store, kit, {
      title: "Clinicly backend interview",
      stages: [
        { refId: liveStage.refId, title: "Talk with Alex", minutes: 99, camera: "optional" },
        { refId: simStage.refId, minutes: 12 },
        { refId: codeStage.refId, minutes: 33 },
      ],
    });
    expect(updated.title).toBe("Clinicly backend interview");
    expect((await kits.getKit(kit.id))?.title).toBe("Clinicly backend interview");
    const interview = await store.getInterview(liveStage.refId);
    expect(interview?.brief).toMatchObject({ durationMinutes: 25, camera: "optional" });
    expect(updated.stages.find((s) => s.type === "live")).toMatchObject({ title: "Talk with Alex", minutes: 25 });
    expect(updated.stages.find((s) => s.type === "simulation")!.candidatePath).toMatch(/limit=12$/);
    expect((await getAssessmentStore().getAssessment(codeStage.refId))?.settings.timeLimitMinutes).toBe(33);
  });

  it("adds, removes and rewrites parts: questions, live criteria and library picks", async () => {
    const catalog = interviewCatalog();
    const code = catalog.find((i) => i.type === "codebase")!;
    const sim = catalog.find((i) => i.type === "simulation")!;
    const kit = await createInterviewKit(store, kits, owner, { company: "Clinicly", backstory: "Clinicly makes scheduling software.", items: [code.id], live });
    const liveStage = kit.stages.find((s) => s.type === "live")!;
    const codeStage = kit.stages.find((s) => s.type === "codebase")!;
    const question = { prompt: "Which is safest?", options: ["A", "B"], correct: [1], kind: "single", context: "" };

    const updated = await updateKit(kits, store, kit, {
      title: kit.title,
      stages: [
        {
          refId: liveStage.refId,
          minutes: 20,
          live: {
            role: "Staff engineer",
            scenario: "A new clinic chain is onboarding.",
            mustCover: ["Rollout plan"],
            grading: [{ name: "System design", points: 12, fullMarks: "Covers failure modes", lookFor: ["Names trade-offs"] }],
          },
        },
        { add: "catalog", id: sim.id, minutes: 15 },
        { add: "questions", title: "Warm-up", minutes: 8, questions: [question] },
      ],
    });
    // The codebase part was left out, so it's removed; the new ones are added.
    expect(updated.stages.some((s) => s.refId === codeStage.refId)).toBe(false);
    expect(updated.stages.map((s) => s.type).sort()).toEqual(["live", "questions", "simulation"]);
    const test = updated.stages.find((s) => s.type === "questions")!;
    expect(test).toMatchObject({ title: "Warm-up", minutes: 8 });
    expect(test.questions?.[0].correct).toEqual([1]);

    const brief = (await store.getInterview(liveStage.refId))!.brief;
    expect(brief.role).toBe("Staff engineer");
    expect(brief.mustCover).toEqual(["Rollout plan"]);
    expect(brief.competencies).toEqual([
      expect.objectContaining({ id: "c1", name: "System design", weight: 3, lookFor: ["All 12 points: Covers failure modes", "Names trade-offs"] }),
    ]);
    expect(brief.knowledgeBase.find((k) => k.content === "A new clinic chain is onboarding.")).toBeTruthy();
    expect(updated.stages.find((s) => s.type === "live")!.grading?.[0]).toMatchObject({ name: "System design", points: 12 });

    // Editing a test's questions replaces them; a broken question is refused.
    await expect(updateKit(kits, store, updated, { stages: [{ refId: test.refId, questions: [{ prompt: "No answers", options: ["A", "B"], correct: [] }] }] })).rejects.toMatchObject({ code: "invalid" });
  });

  it("rejects points outside 1–20", async () => {
    const grading = [{ ...live.grading[0], points: 25 }];
    await expect(createInterviewKit(store, kits, owner, { company: "Clinicly", backstory: "x", items: [], live: { ...live, grading } })).rejects.toMatchObject({
      code: "invalid",
      message: expect.stringContaining("between 1 and 20"),
    });
  });

  it("rejects ids outside the catalog and loads a kit only with the right token kind", async () => {
    await expect(createInterviewKit(store, kits, owner, { company: "A", items: ["code:nope"], live: null })).rejects.toMatchObject({ code: "invalid" });
    const kit = await createInterviewKit(store, kits, owner, { company: "A", items: [interviewCatalog()[0].id], live: null });
    const { createLinkToken } = await import("@/lib/assessment/server/link");
    expect(await loadKit(kits, createLinkToken("kit-candidate", kit.id))).toMatchObject({ id: kit.id, ownerId: "owner-1" });
    expect(await loadKit(kits, createLinkToken("kit-attempt", kit.id))).toBeUndefined();
  });

  it("records a candidate's attempt, their simulation results and the dashboard rows", async () => {
    const sims = interviewCatalog().filter((i) => i.type === "simulation");
    const kit = await createInterviewKit(store, kits, owner, { company: "Clinicly", backstory: "Clinic software.", items: [sims[0].id], live });
    const { createLinkToken } = await import("@/lib/assessment/server/link");
    const kitToken = createLinkToken("kit-candidate", kit.id);

    await expect(startAttempt(kits, kitToken, { name: "Ada", email: "nope" })).rejects.toMatchObject({ code: "invalid" });
    const { attemptToken } = await startAttempt(kits, kitToken, { name: "Ada Obi", email: "Ada@Example.com" });

    const challengeId = sims[0].id.slice(4);
    const report = { passed: false, overallScore: 60, passingScore: 70, scenariosPassed: 3, scenarioCount: 5 };
    await recordSimulationResult(kits, attemptToken, challengeId, report);
    await recordSimulationResult(kits, attemptToken, challengeId, { ...report, passed: true, overallScore: 90 });
    await recordSimulationResult(kits, attemptToken, challengeId, { ...report, overallScore: 10 }); // worse: ignored
    await recordSimulationResult(kits, "forged.token", challengeId, report); // ignored
    await finishAttempt(kits, attemptToken);

    const attempts = await kits.listAttempts(kit.id);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ candidateEmail: "ada@example.com", simulationResults: [{ overallScore: 90, passed: true }] });
    expect(attempts[0].finishedAt).toBeTypeOf("number");

    // A scored live call for the same email (any case).
    const liveStage = kit.stages.find((s) => s.type === "live")!;
    const session = {
      id: "s1",
      interviewId: liveStage.refId,
      candidate: { name: "Ada Obi", email: "ADA@example.com" },
      startedAt: 1,
      status: "scored" as const,
      transcript: [],
      notes: [],
      report: {
        createdAt: 2,
        results: [],
        overall: 4.4,
        combined: [
          { competencyId: "c1", scores: {}, average: 5, disagreement: false },
          { competencyId: "c2", scores: {}, average: 2.5, disagreement: false },
          { competencyId: "c3", scores: {}, average: null, disagreement: false },
        ],
      },
    };
    const rows = candidateRows(kit, attempts, { live: new Map([[liveStage.refId, [session]]]), codebase: new Map() });
    const parts = Object.fromEntries(rows[0].parts.map((p) => [p.type, p]));
    expect(parts.simulation).toMatchObject({ status: "done", headline: "Passed 1 of 1 challenge" });
    // 20 × 5/5 + 11 × 2.5/5 + 3 × 0 = 25.5 → 26 of 34
    expect(parts.live).toMatchObject({ status: "done", headline: "Strong candidate", detail: "26 of 34 points" });
  });

  it("puts a multiple-choice test first, hides its answers and marks the first submission", async () => {
    const questions = {
      minutes: 10,
      questions: [
        { kind: "single", context: "", prompt: "2 + 2?", options: ["3", "4"], correct: [1] },
        { kind: "multiple", context: "Pick primes.", prompt: "Which are prime?", options: ["2", "4", "5"], correct: [2, 0] },
        { kind: "single", context: "", prompt: "Capital of France?", options: ["Paris", "Lyon"], correct: [0] },
      ],
    };
    const kit = await createInterviewKit(store, kits, owner, { company: "Clinicly", backstory: "Clinic software.", items: [], live, questions });
    expect(kit.stages.map((s) => s.type)).toEqual(["questions", "live"]);
    const path = kit.stages[0].candidatePath;
    const token = path.split("/").pop()!;
    const found = await loadQuestionStage(kits, token);
    expect(found?.stage.questions?.[1].correct).toEqual([0, 2]);
    expect(JSON.stringify(publicQuestions(found!.stage))).not.toContain("correct");
    expect(await loadQuestionStage(kits, `${token}x`)).toBeUndefined();

    const kitToken = loadKitTokenFor(kit.id);
    const { attemptToken } = await startAttempt(kits, kitToken, { name: "Ada Obi", email: "ada@example.com" });
    await expect(submitQuestionAnswers(kits, token, { attemptToken: "forged.token", answers: [] })).rejects.toMatchObject({ code: "invalid" });
    await submitQuestionAnswers(kits, token, { attemptToken, answers: [[1], [0, 2], [1]] });
    await submitQuestionAnswers(kits, token, { attemptToken, answers: [[1], [0, 2], [0]] }); // ignored: first one counts
    const attempts = await kits.listAttempts(kit.id);
    expect(attempts[0].questionResults[0]).toMatchObject({ correct: 2, total: 3 });
    const rows = candidateRows(kit, attempts, { live: new Map(), codebase: new Map() });
    expect(rows[0].parts[0]).toMatchObject({ headline: "2 of 3 correct", status: "done" });
  });

  it("keeps the interview's clock on the server: deadline, resume by email, no work after time", async () => {
    setKitRepository(kits);
    try {
      const questions = { minutes: 10, questions: [{ kind: "single", context: "", prompt: "2 + 2?", options: ["3", "4"], correct: [1] }] };
      const code = interviewCatalog().find((i) => i.type === "codebase")!;
      const kit = await createInterviewKit(store, kits, owner, { company: "Clinicly", backstory: "Clinic software.", items: [code.id], live: null, questions });
      const total = kit.stages.reduce((sum, s) => sum + s.minutes, 0);
      const kitToken = loadKitTokenFor(kit.id);

      const first = await startAttempt(kits, kitToken, { name: "Ada Obi", email: "ada@example.com" });
      expect(first.deadlineAt - first.startedAt).toBe(total * 60_000);
      expect(first.resumed).toBe(false);
      // Same person, another browser: same attempt, same clock.
      const again = await startAttempt(kits, kitToken, { name: "Ada", email: "ADA@example.com" });
      expect(again).toMatchObject({ resumed: true, deadlineAt: first.deadlineAt, attemptToken: first.attemptToken });
      expect(await attemptStatus(kits, first.attemptToken)).toMatchObject({ deadlineAt: first.deadlineAt, finished: false, timedOut: false });

      // Two candidates on the same kit each get their own codebase session.
      const second = await startAttempt(kits, kitToken, { name: "Ben Ade", email: "ben@example.com" });
      const codeStage = kit.stages.find((s) => s.type === "codebase")!;
      const assessments = getAssessmentStore();
      const a = await startSession(assessments, codeStage.refId, { attemptToken: first.attemptToken });
      const b = await startSession(assessments, codeStage.refId, { attemptToken: second.attemptToken });
      expect(a.view.sessionId).not.toBe(b.view.sessionId);
      expect(a.view.deadline).toBeLessThanOrEqual(first.deadlineAt);
      expect((await startSession(assessments, codeStage.refId, { attemptToken: first.attemptToken })).view.sessionId).toBe(a.view.sessionId);

      // After the deadline (plus grace) answers are refused and the dashboard calls it timed out.
      const testToken = kit.stages.find((s) => s.type === "questions")!.candidatePath.split("/").pop()!;
      const later = first.deadlineAt + 5 * 60_000;
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(later);
      await expect(submitQuestionAnswers(kits, testToken, { attemptToken: first.attemptToken, answers: [[1]] })).rejects.toMatchObject({ code: "expired" });
      expect(await attemptStatus(kits, first.attemptToken)).toMatchObject({ timedOut: true });
      const rows = candidateRows(kit, await kits.listAttempts(kit.id), { live: new Map(), codebase: new Map() }, later);
      expect(rows.find((r) => r.email === "ada@example.com")).toMatchObject({ timedOut: true, finishedAt: first.deadlineAt });
    } finally {
      vi.useRealTimers();
      setKitRepository(undefined);
    }
  });

  it("uses the time limit the team set for each interview", async () => {
    const code = interviewCatalog().find((i) => i.type === "codebase")!;
    const kit = await createInterviewKit(store, kits, owner, { company: "A", items: [code.id], live: null, minutes: { [code.id]: 50 } });
    expect(kit.stages[0].minutes).toBe(50);
    const ignored = await createInterviewKit(store, kits, owner, { company: "A", items: [code.id], live: null, minutes: { [code.id]: 500 } });
    expect(ignored.stages[0].minutes).toBe(code.minutes);
  });

  it("puts a simulation set's time limit in its link", async () => {
    const sim = interviewCatalog().find((i) => i.type === "simulation")!;
    const kit = await createInterviewKit(store, kits, owner, { company: "A", items: [sim.id], live: null, minutes: { [sim.id]: 40 } });
    expect(kit.stages[0].candidatePath).toMatch(/^\/i\/[^?]+\?limit=40$/);
  });

  it("rejects a multiple-choice test without a right answer", async () => {
    const questions = { questions: [{ kind: "single", prompt: "Pick one", options: ["a", "b"], correct: [] }] };
    await expect(createInterviewKit(store, kits, owner, { company: "A", items: [], live: null, questions })).rejects.toMatchObject({ code: "invalid" });
  });

  it("turns 1–20 points into 1–5 weights", () => {
    expect([1, 4, 5, 10, 16, 17, 20].map(pointsToWeight)).toEqual([1, 1, 2, 3, 4, 5, 5]);
  });
});

describe("website reading", () => {
  it("keeps visible text and the meta description, drops scripts", () => {
    const { title, text } = htmlToText(
      `<html><head><title>Acme &amp; Co</title><meta name="description" content="We build rockets."><script>var x=1</script></head><body><h1>About</h1><ul><li>Fast</li><li>Safe</li></ul></body></html>`,
    );
    expect(title).toBe("Acme & Co");
    expect(text).toContain("We build rockets.");
    expect(text).toContain("• Fast");
    expect(text).not.toContain("var x");
  });

  it("accepts bare domains and refuses other schemes", () => {
    expect(parseWebsiteUrl("acme.com").href).toBe("https://acme.com/");
    expect(() => parseWebsiteUrl("ftp://acme.com")).toThrow();
    expect(() => parseWebsiteUrl("localhost")).toThrow();
  });
});

describe("copyFromScript", () => {
  it("keeps a single-page site's copy and drops code and library messages", async () => {
    const { copyFromScript } = await import("@/lib/live-interview/setup/website");
    const bundle = `const a="Spend locally with a multi-currency wallet";e.jsx("p",{children:"We follow AML/KYC standards."});var c="flex items-center gap-2";throw Error("You should call navigate() in a React.useEffect()");x='https://cdn.example.com/a.js'`;
    expect(copyFromScript(bundle)).toEqual(["Spend locally with a multi-currency wallet", "We follow AML/KYC standards."]);
  });
});
