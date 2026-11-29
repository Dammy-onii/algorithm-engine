import { z } from "zod";

/**
 * What the quick setup page (/live/setup) reads out of a company's website or PDF
 * for one role: a short company profile, which ready-made interviews fit and why,
 * and a drafted live interview with a points-based grading guide. Everything shown
 * to the hiring team is short points, not paragraphs.
 */
export const CompanyProfileSchema = z.object({
  name: z.string(),
  /** One sentence: what the company does and for whom. */
  oneLiner: z.string(),
  /** A few words, e.g. "Brand and product design studio". */
  industry: z.string(),
  /** 2–4 short points. */
  whatTheyDo: z.array(z.string()),
  /** 1–3 short points: who they serve. */
  customers: z.array(z.string()),
  /** Headcount, stage, locations, when stated. Empty when unknown. */
  size: z.string(),
  /** A short phrase, when stated. Empty when unknown. */
  businessModel: z.string(),
  products: z.array(z.string()),
  techAndTools: z.array(z.string()),
  values: z.array(z.string()),
  /** Roles or teams the source mentions hiring for. */
  hiringSignals: z.array(z.string()),
});

export const GradingItemSchema = z.object({
  name: z.string(),
  /** 1–20: how much this criterion matters for the role at this company. */
  points: z.number().int(),
  /** What is assessed, in one short line. */
  checks: z.string(),
  /** What earns full points. */
  fullMarks: z.string(),
  /** What earns about half. */
  partialMarks: z.string(),
  /** What a strong answer shows, as short points. */
  lookFor: z.array(z.string()),
  redFlags: z.array(z.string()),
});

export const LiveDraftSchema = z.object({
  title: z.string(),
  role: z.string(),
  difficulty: z.enum(["easy", "medium", "hard"]),
  /** Why a live interview with this focus suits the role, in one sentence. */
  why: z.string(),
  durationMinutes: z.number().int(),
  grading: z.array(GradingItemSchema),
  mustCover: z.array(z.string()),
  /** A realistic, hypothetical situation at this company for the candidate to work through. */
  scenario: z.string(),
});

/** Built per request so the picks are limited to the catalog's real ids. */
export function companySetupSchema(catalogIds: [string, ...string[]]) {
  return z.object({
    profile: CompanyProfileSchema,
    /** Background for the interviewer agent, written as a colleague would brief it. */
    backstory: z.string(),
    picks: z.array(z.object({ id: z.enum(catalogIds), why: z.string() })),
    /** For each kind of ready-made interview with no pick: one sentence on why. */
    skipped: z.array(z.object({ type: z.enum(["simulation", "codebase"]), why: z.string() })),
    live: LiveDraftSchema,
  });
}

export type CompanyProfile = z.infer<typeof CompanyProfileSchema>;
export type GradingItem = z.infer<typeof GradingItemSchema>;
export type LiveDraft = z.infer<typeof LiveDraftSchema>;
export interface CompanySetup {
  profile: CompanyProfile;
  backstory: string;
  picks: { id: string; why: string }[];
  skipped?: { type: "simulation" | "codebase"; why: string }[];
  live: LiveDraft;
}

