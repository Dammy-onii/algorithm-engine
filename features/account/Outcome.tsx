import { OUTCOME_LABEL, type Outcome } from "@/lib/kits/dashboard";

export const OUTCOME_STYLE: Record<Outcome, string> = {
  passed: "bg-green-50 text-green-800",
  failed: "bg-rose-50 text-rose-800",
  review: "bg-amber-50 text-amber-900",
  pending: "bg-line-soft text-ink-60",
};
export const OUTCOME_DOT: Record<Outcome, string> = {
  passed: "bg-green-600",
  failed: "bg-rose-600",
  review: "bg-amber-500",
  pending: "bg-ink-40",
};

export function OutcomeBadge({ outcome, label }: { outcome: Outcome; label?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${OUTCOME_STYLE[outcome]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${OUTCOME_DOT[outcome]}`} aria-hidden="true" />
      {label ?? OUTCOME_LABEL[outcome]}
    </span>
  );
}

export function OutcomeDot({ outcome }: { outcome: Outcome }) {
  return <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${OUTCOME_DOT[outcome]}`} aria-hidden="true" />;
}

export const shortDate = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
