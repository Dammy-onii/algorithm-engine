/** Plain-language verdict for a weighted overall score (1–5), shared by every results view. */
export function verdict(overall: number | null): { headline: string; detail: string } {
  if (overall === null) return { headline: "Not enough evidence to judge", detail: "The conversation didn't give the reviewers enough to rate any skill." };
  if (overall >= 4.25) return { headline: "Strong candidate", detail: "Performed well above the bar on the skills this role needs." };
  if (overall >= 3.5) return { headline: "Good candidate", detail: "Meets the bar overall, with some clear strengths." };
  if (overall >= 2.75) return { headline: "Mixed", detail: "Meets the bar on some skills, with gaps on others." };
  return { headline: "Below the bar", detail: "Fell short on the skills this role needs." };
}
