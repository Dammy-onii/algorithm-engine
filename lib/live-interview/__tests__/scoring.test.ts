import { describe, expect, it } from "vitest";

import { getDemoInterview } from "../demos";
import { buildSystemInstruction } from "../prompt";
import { combineResults, failedResult, normalizeResult, type RawScore } from "../scoring/shared";
import { appendFragment, formatTranscript, quoteIsInTranscript, sanitizeTurns } from "../transcript";
import type { TranscriptTurn } from "../types";

const brief = getDemoInterview("payments-backend")!.brief;

const transcript: TranscriptTurn[] = [
  { speaker: "interviewer", text: "How would you know Atlas is failing?", at: 0 },
  { speaker: "candidate", text: "I'd watch the timeout rate per provider, and if it crosses a threshold I'd open a circuit breaker.", at: 5000 },
  { speaker: "interviewer", text: "What about a charge that timed out?", at: 20000 },
  { speaker: "candidate", text: "Every charge carries an idempotency key, so retrying on Beacon can't double charge the customer.", at: 25000 },
];

function raw(overrides: Partial<RawScore["competencies"][number]>[] = []): RawScore {
  return {
    competencies: [
      {
        competencyId: "reliability",
        score: 4,
        rationale: "Detects failure and fails over.",
        evidence: [{ turn: 2, quote: "I'd open a circuit breaker", explanation: "Uses a breaker" }],
      },
      {
        competencyId: "correctness",
        score: 5,
        rationale: "Raised idempotency unprompted.",
        evidence: [{ turn: 4, quote: "every charge carries an idempotency key", explanation: "Prevents double charge" }],
      },
      { competencyId: "tradeoffs", score: 3, rationale: "Invented.", evidence: [{ turn: 2, quote: "I would weigh cost against reliability", explanation: "" }] },
      ...overrides.map((o) => ({ competencyId: "x", score: 0, rationale: "", evidence: [], ...o })),
    ],
    summary: "Solid.",
    strengths: ["Idempotency"],
    concerns: [],
    recommendation: "advance",
    integrity: {
      level: "low",
      summary: "Answers sound natural.",
      signals: [
        { turn: 4, quote: "every charge carries an idempotency key", explanation: "Polished phrasing" },
        { turn: 2, quote: "I read this from my notes on the screen", explanation: "Invented" },
      ],
    },
  };
}

describe("transcript", () => {
  it("accepts exact candidate quotes despite case and punctuation", () => {
    expect(quoteIsInTranscript(transcript, 4, "Every charge carries an idempotency key, so retrying")).toBe(true);
    expect(quoteIsInTranscript(transcript, 4, "EVERY CHARGE carries an idempotency key")).toBe(true);
  });

  it("falls back to any candidate turn when the cited turn is off by one", () => {
    expect(quoteIsInTranscript(transcript, 3, "every charge carries an idempotency key")).toBe(true);
  });

  it("rejects paraphrases, interviewer words and very short quotes", () => {
    expect(quoteIsInTranscript(transcript, 2, "I would monitor timeouts per provider")).toBe(false);
    expect(quoteIsInTranscript(transcript, 1, "How would you know Atlas is failing")).toBe(false);
    expect(quoteIsInTranscript(transcript, 2, "circuit breaker")).toBe(false);
  });

  it("numbers turns for the scorers", () => {
    expect(formatTranscript(transcript).split("\n")[1]).toMatch(/^\[2\] CANDIDATE: /);
  });

  it("merges streamed fragments into turns", () => {
    let turns: TranscriptTurn[] = [];
    turns = appendFragment(turns, "interviewer", "Hello", 0);
    turns = appendFragment(turns, "interviewer", " there.", 10);
    turns = appendFragment(turns, "candidate", " Hi!", 20);
    expect(turns).toEqual([
      { speaker: "interviewer", text: "Hello there.", at: 0, endAt: 10 },
      { speaker: "candidate", text: "Hi!", at: 20, endAt: 20 },
    ]);
  });

  it("drops malformed turns from the browser", () => {
    expect(sanitizeTurns([{ speaker: "admin", text: "x" }, { speaker: "candidate", text: "  " }, { speaker: "candidate", text: "ok", at: -5 }])).toEqual([
      { speaker: "candidate", text: "ok", at: 0 },
    ]);
  });
});

describe("normalizeResult", () => {
  it("keeps verified quotes, drops invented ones and zeroes unsupported scores", () => {
    const result = normalizeResult("claude", "m", brief, transcript, raw());
    const by = Object.fromEntries(result.competencies.map((c) => [c.competencyId, c]));
    expect(by.reliability.score).toBe(4);
    expect(by.correctness.evidence).toHaveLength(1);
    expect(by.tradeoffs.score).toBe(0);
    expect(by.tradeoffs.evidence).toHaveLength(0);
    expect(result.droppedEvidence).toBe(1);
  });

  it("ignores competencies outside the rubric and fills missing ones with 0", () => {
    const result = normalizeResult("gemini", "m", brief, transcript, raw([{ competencyId: "made_up", score: 5 }]));
    expect(result.competencies.map((c) => c.competencyId)).toEqual(brief.competencies.map((c) => c.id));
    expect(result.competencies.find((c) => c.competencyId === "communication")?.score).toBe(0);
  });

  it("clamps out-of-range scores", () => {
    const r = raw();
    r.competencies[0].score = 9;
    expect(normalizeResult("claude", "m", brief, transcript, r).competencies[0].score).toBe(5);
  });
});

describe("combineResults", () => {
  it("averages scorers, flags a 2-point gap and weights the overall", () => {
    const claude = normalizeResult("claude", "m", brief, transcript, raw());
    const geminiRaw = raw();
    geminiRaw.competencies[0].score = 2;
    const gemini = normalizeResult("gemini", "m", brief, transcript, geminiRaw);
    const report = combineResults(brief, [claude, gemini]);
    const reliability = report.combined.find((c) => c.competencyId === "reliability")!;
    expect(reliability.average).toBe(3);
    expect(reliability.disagreement).toBe(true);
    expect(report.combined.find((c) => c.competencyId === "tradeoffs")!.average).toBeNull();
    // reliability 3 (w3) and correctness 5 (w3) → 4.0
    expect(report.overall).toBe(4);
  });

  it("still reports when one scorer fails", () => {
    const report = combineResults(brief, [normalizeResult("claude", "m", brief, transcript, raw()), failedResult("gemini", "m", "down")]);
    expect(report.combined.find((c) => c.competencyId === "correctness")!.average).toBe(5);
    expect(report.results[1].status).toBe("error");
  });
});

describe("system instruction", () => {
  it("includes the rubric, topics and grounding rules", () => {
    const text = buildSystemInstruction(brief);
    expect(text).toContain("Payment correctness");
    expect(text).toContain("How to avoid charging a customer twice");
    expect(text).toMatch(/Never guess or invent facts/);
    expect(text).toContain("mark_topic_covered");
    expect(text).toContain("work at Northwind Pay");
    expect(text).not.toMatch(/Before picking the next topic/);
  });
});

describe("mergeRescore", () => {
  it("keeps a reviewer's earlier result when its retry fails", async () => {
    const { mergeRescore } = await import("../scoring/shared");
    const good = combineResults(brief, [normalizeResult("gemini", "m", brief, transcript, raw()), failedResult("claude", "m", "no key")]);
    const retry = combineResults(brief, [failedResult("gemini", "m", "busy"), failedResult("claude", "m", "no key")]);
    const merged = mergeRescore(brief, good, retry);
    expect(merged.results.find((r) => r.scorer === "gemini")?.status).toBe("ok");
    expect(merged.overall).toBe(good.overall);
  });
});

describe("integrity", () => {
  it("keeps only real quotes as integrity signals", () => {
    const result = normalizeResult("claude", "m", brief, transcript, raw());
    expect(result.integrity?.level).toBe("low");
    expect(result.integrity?.signals.map((s) => s.turn)).toEqual([4]);
  });

  it("annotates candidate timing for the scorers", () => {
    const timed: TranscriptTurn[] = [
      { speaker: "interviewer", text: "Why?", at: 0 },
      { speaker: "candidate", text: "one two three four five six seven eight nine ten", at: 10_000, endAt: 16_000, delayMs: 14_000 },
    ];
    expect(formatTranscript(timed, true)).toContain("[2] CANDIDATE (started after 14s, ~100 words/min):");
    expect(formatTranscript(timed)).not.toContain("started after");
  });
});
