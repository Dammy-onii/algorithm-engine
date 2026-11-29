import { CHALLENGES } from "@/content/challenges";
import { CODE_PROBLEMS } from "@/lib/assessment/problems";
import { findPack } from "@/lib/content/registry";
import { compareInterviewChallenges } from "@/lib/interview/assignmentOrder";

import { type CatalogItem, type Difficulty } from "./kitTypes";

/**
 * Ready-made interviews the quick setup can pick from, alongside the live interview
 * it drafts. Server-only: code problems carry their full project files.
 *
 * - "simulation": graded algorithm challenges (one shared /i/ link per world)
 * - "codebase": fix a fault in a small real-looking project (becomes an assessment)
 */
function simulationDifficulty(tier: string | undefined, difficulty: number): Difficulty {
  if (tier === "easy" || tier === "tutorial" || tier === "practice") return "easy";
  if (tier === "hard") return "hard";
  if (tier === "medium") return "medium";
  return difficulty >= 3 ? "hard" : difficulty === 2 ? "medium" : "easy";
}

export function interviewCatalog(): CatalogItem[] {
  const simulations: CatalogItem[] = CHALLENGES.filter((c) => c.interviewEvaluation)
    .sort(compareInterviewChallenges)
    .map((c) => ({
      id: `sim:${c.id}`,
      type: "simulation",
      title: c.name,
      group: findPack(c.pack)?.title ?? c.pack,
      difficulty: simulationDifficulty(c.taxonomy?.tier ?? c.stage, c.difficulty),
      minutes: 30,
      summary: c.tagline,
      skills: c.learningObjective,
    }));
  const codebase: CatalogItem[] = CODE_PROBLEMS.map((p) => ({
    id: `code:${p.id}`,
    type: "codebase",
    title: p.title,
    group: p.runtimeId === "react-app" ? "React" : "JavaScript",
    difficulty: p.level,
    minutes: p.level === "hard" ? 45 : p.level === "medium" ? 35 : 25,
    summary: p.summary,
    skills: "Reading unfamiliar code, finding the root cause of a bug, and fixing it without breaking anything else.",
  }));
  return [...simulations, ...codebase];
}

export function catalogIds(): [string, ...string[]] {
  const ids = interviewCatalog().map((item) => item.id);
  return ids as [string, ...string[]];
}
