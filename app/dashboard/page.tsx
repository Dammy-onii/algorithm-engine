import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CopyLink } from "@/features/account/CopyLink";
import { Nav } from "@/features/landing/components/Nav";
import { Eyebrow } from "@/features/landing/components/primitives";
import { createLinkToken } from "@/lib/assessment/server/link";
import { getAssessmentStore } from "@/lib/assessment/storage";
import { candidateRows, OUTCOME_LABEL, type CandidateRow, type Outcome, type PartResult } from "@/lib/kits/dashboard";
import { getKitRepository } from "@/lib/kits/repository";
import { getLiveInterviewStore } from "@/lib/live-interview/server/store";
import { kitCandidatePath } from "@/lib/live-interview/setup/kit";
import { TYPE_LABEL, type InterviewKit, type KitStage } from "@/lib/live-interview/setup/kitTypes";
import { supabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Dashboard — CTRL", robots: { index: false } };

const OUTCOME_STYLE: Record<Outcome, string> = {
  passed: "bg-green-50 text-green-800",
  failed: "bg-rose-50 text-rose-800",
  review: "bg-amber-50 text-amber-900",
  pending: "bg-line-soft text-ink-60",
};
const OUTCOME_DOT: Record<Outcome, string> = {
  passed: "bg-green-600",
  failed: "bg-rose-600",
  review: "bg-amber-500",
  pending: "bg-ink-40",
};

function resultHref(stage: KitStage, part: PartResult): string | undefined {
  if (!part.sessionId) return undefined;
  if (stage.type === "live") return `/live/review/${createLinkToken("live-review", stage.refId)}/${part.sessionId}`;
  if (stage.type === "codebase") return `/review/${createLinkToken("review", stage.refId)}/${part.sessionId}`;
  return undefined;
}

async function loadSessions(kit: InterviewKit) {
  const liveStore = getLiveInterviewStore();
  const assessmentStore = getAssessmentStore();
  const live = new Map();
  const codebase = new Map();
  await Promise.all(
    kit.stages.map(async (stage) => {
      if (stage.type === "live") live.set(stage.refId, await liveStore.listSessions(stage.refId));
      if (stage.type === "codebase") codebase.set(stage.refId, await assessmentStore.listSessions(stage.refId));
    }),
  );
  return { live, codebase };
}

const date = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const count = (rows: CandidateRow[], outcome: Outcome) => rows.filter((r) => r.outcome === outcome).length;

function OutcomeBadge({ outcome }: { outcome: Outcome }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${OUTCOME_STYLE[outcome]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${OUTCOME_DOT[outcome]}`} aria-hidden="true" />
      {OUTCOME_LABEL[outcome]}
    </span>
  );
}

/** One list in the review summary: who passed, who needs a look. */
function Shortlist({ title, empty, people }: { title: string; empty: string; people: { row: CandidateRow; kit: InterviewKit }[] }) {
  return (
    <div>
      <p className="font-medium">{title} <span className="text-ink-40">{people.length}</span></p>
      {people.length === 0 ? (
        <p className="mt-2 text-sm text-ink-40">{empty}</p>
      ) : (
        <ul className="mt-2 border-t border-line">
          {people.map(({ row, kit }) => (
            <li key={row.attemptId} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5 text-sm">
              <a href={`#kit-${kit.id}`} className="shrink-0 font-medium hover:underline">{row.name}</a>
              <span className="min-w-0 truncate text-xs text-ink-40">{kit.title}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The hiring team's review page: every interview they've set, its candidates, scores and who passed. */
export default async function DashboardPage() {
  let ownerId = "local";
  let firstName = "";
  let company = "";
  if (supabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) redirect("/login?next=/dashboard");
    ownerId = data.user.id;
    const { data: profile } = await supabase.from("profiles").select("full_name, company").eq("id", ownerId).maybeSingle<{ full_name: string; company: string }>();
    firstName = profile?.full_name?.split(" ")[0] ?? "";
    company = profile?.company ?? "";
  } else if (process.env.NODE_ENV === "production") {
    redirect("/login");
  }

  const kits = await getKitRepository().listKitsForOwner(ownerId);
  const sections = await Promise.all(
    kits.map(async (kit) => ({ kit, rows: candidateRows(kit, await getKitRepository().listAttempts(kit.id), await loadSessions(kit)) })),
  );
  const everyone = sections.flatMap(({ kit, rows }) => rows.map((row) => ({ row, kit })));
  const all = everyone.map((e) => e.row);
  const stats = [
    { label: "Interviews set", value: kits.length },
    { label: "Candidates", value: all.length },
    { label: "Passed", value: count(all, "passed") },
    { label: "Need your review", value: count(all, "review") },
    { label: "Didn't pass", value: count(all, "failed") },
    { label: "In progress", value: count(all, "pending") },
  ];
  const gutter = "px-5 sm:px-10 lg:px-16 2xl:px-22";

  return (
    <div className="site-light min-h-screen">
      <Nav />
      <main className={`border-t border-line pt-12 pb-24 ${gutter}`}>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <Eyebrow>{company || "Dashboard"}</Eyebrow>
            <h1 className="mt-3 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">{firstName ? `Welcome back, ${firstName}.` : "Your interviews"}</h1>
            <p className="mt-2 text-base text-ink-60">Every interview you&apos;ve set, who&apos;s taken it, and how they did.</p>
          </div>
        </div>

        {/* Totals */}
        <dl className="mt-10 grid grid-cols-2 border-y border-line sm:grid-cols-3 lg:grid-cols-6">
          {stats.map((stat, i) => (
            <div key={stat.label} className={`py-5 ${i % 2 ? "pl-5" : ""} sm:pl-5 sm:first:pl-0 lg:border-l lg:border-line lg:first:border-l-0`}>
              <dd className="text-3xl font-medium tracking-[-0.02em]">{stat.value}</dd>
              <dt className="mt-1 text-sm text-ink-60">{stat.label}</dt>
            </div>
          ))}
        </dl>

        {kits.length === 0 ? (
          <div className="mt-16 max-w-lg">
            <h2 className="text-2xl font-medium tracking-[-0.02em]">No interviews yet.</h2>
            <p className="mt-2 text-ink-60">Share your website and the role you&apos;re hiring for. We&apos;ll pick the interviews and give you one link for candidates.</p>
            <Link href="/live/setup" className="mt-6 inline-flex rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-ink/85">
              Set up your first interview →
            </Link>
          </div>
        ) : (
          <>
            {/* Review summary */}
            <section className="mt-14">
              <h2 className="text-2xl font-medium tracking-[-0.02em]">Review summary</h2>
              <p className="mt-1 text-sm text-ink-60">
                Passed means every part passed: at least 60% on tests, every simulation passed, a strong or good live interview, and code you marked advance.
              </p>
              <div className="mt-6 grid gap-10 lg:grid-cols-3">
                <Shortlist title="Passed" empty="No one yet." people={everyone.filter((e) => e.row.outcome === "passed")} />
                <Shortlist title="Need your review" empty="Nothing waiting on you." people={everyone.filter((e) => e.row.outcome === "review")} />
                <Shortlist title="Didn't pass" empty="No one yet." people={everyone.filter((e) => e.row.outcome === "failed")} />
              </div>
            </section>

            {/* Each interview */}
            {sections.map(({ kit, rows }) => (
              <section key={kit.id} id={`kit-${kit.id}`} className="mt-16 scroll-mt-24 border-t border-line pt-10">
                <div className="flex flex-wrap items-start justify-between gap-6">
                  <div className="min-w-0">
                    <h2 className="text-2xl font-medium tracking-[-0.02em]">{kit.title}</h2>
                    <p className="mt-1 text-sm text-ink-60">
                      {kit.stages.map((s) => TYPE_LABEL[s.type]).join(" → ")} · set {date(kit.createdAt)}
                    </p>
                    <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      <span className="font-medium">{rows.length} {rows.length === 1 ? "candidate" : "candidates"}</span>
                      {(["passed", "review", "failed", "pending"] as const).map((o) =>
                        count(rows, o) ? (
                          <span key={o} className="inline-flex items-center gap-1.5 text-ink-60">
                            <span className={`h-1.5 w-1.5 rounded-full ${OUTCOME_DOT[o]}`} aria-hidden="true" />
                            {count(rows, o)} {OUTCOME_LABEL[o].toLowerCase()}
                          </span>
                        ) : null,
                      )}
                    </p>
                  </div>
                  <div className="w-full max-w-md">
                    <div className="mb-1.5 flex items-baseline justify-between gap-3">
                      <p className="text-xs text-ink-40">Candidate link</p>
                      <Link href={`/dashboard/interviews/${kit.id}`} className="text-sm font-medium underline-offset-2 hover:underline">
                        Settings →
                      </Link>
                    </div>
                    <CopyLink path={kitCandidatePath(kit.id)} />
                  </div>
                </div>

                {rows.length === 0 ? (
                  <p className="mt-6 text-sm text-ink-40">No candidates yet. Send them the link.</p>
                ) : (
                  <div className="mt-6 overflow-x-auto">
                    <table className="w-full min-w-[720px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-line text-xs text-ink-40">
                          <th className="py-3 pr-4 font-medium">Candidate</th>
                          {kit.stages.map((stage, i) => (
                            <th key={stage.refId} className="py-3 pr-4 font-medium">
                              <span className="block text-ink-60">{i + 1}. {TYPE_LABEL[stage.type]}</span>
                              {stage.title !== TYPE_LABEL[stage.type] && <span className="block font-normal">{stage.title}</span>}
                            </th>
                          ))}
                          <th className="py-3 font-medium">Overall</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr key={row.attemptId} className="border-b border-line align-top">
                            <td className="py-4 pr-4">
                              <span className="block font-medium">{row.name}</span>
                              <span className="block text-xs text-ink-40">{row.email}</span>
                              <span className="block text-xs text-ink-40">Started {date(row.startedAt)}{row.finishedAt ? " · finished" : ""}</span>
                            </td>
                            {row.parts.map((part, i) => {
                              const href = resultHref(kit.stages[i], part);
                              return (
                                <td key={i} className="py-4 pr-4">
                                  <span className="flex items-center gap-1.5 font-medium">
                                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${OUTCOME_DOT[part.outcome]}`} aria-hidden="true" />
                                    {part.headline}
                                  </span>
                                  {part.detail && <span className="mt-0.5 block text-xs text-ink-60">{part.detail}</span>}
                                  {href && (
                                    <Link href={href} className="mt-1 inline-block text-xs font-medium underline-offset-2 hover:underline">
                                      Open review →
                                    </Link>
                                  )}
                                </td>
                              );
                            })}
                            <td className="py-4">
                              <OutcomeBadge outcome={row.outcome} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            ))}
          </>
        )}
      </main>
    </div>
  );
}
