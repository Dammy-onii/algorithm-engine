import type { Metadata } from "next";
import Link from "next/link";

import { CopyLink } from "@/features/account/CopyLink";
import { OutcomeBadge, OutcomeDot, shortDate } from "@/features/account/Outcome";
import { Nav } from "@/features/landing/components/Nav";
import { Eyebrow } from "@/features/landing/components/primitives";
import { ownedKitOrExit } from "@/lib/account/ownedKit";
import { kitMinutes } from "@/lib/kits/clock";
import { candidateRows, OUTCOME_LABEL, type Outcome } from "@/lib/kits/dashboard";
import { getKitRepository } from "@/lib/kits/repository";
import { loadKitSessions } from "@/lib/kits/sessions";
import { kitCandidatePath } from "@/lib/live-interview/setup/kit";
import { DIFFICULTY_LABEL, TYPE_LABEL } from "@/lib/live-interview/setup/kitTypes";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Interview — CTRL", robots: { index: false } };

/** One interview: what's in it, its link, and every candidate who has taken it. */
export default async function KitPage({ params }: { params: Promise<{ kitId: string }> }) {
  const { kitId } = await params;
  const kit = await ownedKitOrExit(kitId, `/dashboard/interviews/${kitId}`);
  const rows = candidateRows(kit, await getKitRepository().listAttempts(kit.id), await loadKitSessions(kit));
  const count = (o: Outcome) => rows.filter((r) => r.outcome === o).length;
  const gutter = "px-5 sm:px-10 lg:px-16 2xl:px-22";

  return (
    <div className="site-light min-h-screen">
      <Nav />
      <main className={`border-t border-line pt-10 pb-24 ${gutter}`}>
        <Link href="/dashboard" className="text-sm text-ink-60 hover:text-ink">← Dashboard</Link>
        <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <Eyebrow>{kit.company} · set {shortDate(kit.createdAt)}</Eyebrow>
            <h1 className="mt-3 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">{kit.title}</h1>
          </div>
          <Link href={`/dashboard/interviews/${kit.id}/edit`} className="rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-white transition hover:bg-ink/85">
            Edit interview
          </Link>
        </div>

        <div className="mt-8 grid gap-8 border-y border-line py-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
          <div>
            <p className="text-sm text-ink-60">{kit.stages.length} {kit.stages.length === 1 ? "part" : "parts"} · {kitMinutes(kit)} min in all</p>
            <ol className="mt-3 space-y-2">
              {kit.stages.map((stage, i) => (
                <li key={stage.refId} className="flex items-baseline gap-3 text-sm">
                  <span className="font-mono text-xs text-ink-40">{String(i + 1).padStart(2, "0")}</span>
                  <span className="font-medium">{stage.title}</span>
                  <span className="text-ink-40">{TYPE_LABEL[stage.type]} · {DIFFICULTY_LABEL[stage.difficulty]} · {stage.minutes} min</span>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <p className="mb-1.5 text-xs text-ink-40">Candidate link</p>
            <CopyLink path={kitCandidatePath(kit.id)} />
          </div>
        </div>

        <section className="mt-12">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <h2 className="text-2xl font-medium tracking-[-0.02em]">Candidates</h2>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-60">
              <span className="font-medium text-ink">{rows.length} in all</span>
              {(["passed", "review", "failed", "pending"] as const).map((o) =>
                count(o) ? (
                  <span key={o} className="inline-flex items-center gap-1.5">
                    <OutcomeDot outcome={o} /> {count(o)} {OUTCOME_LABEL[o].toLowerCase()}
                  </span>
                ) : null,
              )}
            </p>
          </div>

          {rows.length === 0 ? (
            <p className="mt-6 text-sm text-ink-40">No candidates yet. Send them the link.</p>
          ) : (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs text-ink-40">
                    <th className="py-3 pr-4 font-medium">Candidate</th>
                    {kit.stages.map((stage, i) => (
                      <th key={stage.refId} className="py-3 pr-4 font-medium">
                        {i + 1}. {TYPE_LABEL[stage.type]}
                      </th>
                    ))}
                    <th className="py-3 pr-4 font-medium">Overall</th>
                    <th className="py-3 font-medium"><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const href = `/dashboard/interviews/${kit.id}/candidates/${row.attemptId}`;
                    return (
                      <tr key={row.attemptId} className="border-b border-line align-top transition hover:bg-line-soft/50">
                        <td className="py-4 pr-4">
                          <Link href={href} className="block font-medium hover:underline">{row.name}</Link>
                          <span className="block text-xs text-ink-40">{row.email}</span>
                          <span className="block text-xs text-ink-40">
                            {shortDate(row.startedAt)}
                            {row.timedOut ? " · ran out of time" : row.finishedAt ? " · finished" : " · in progress"}
                          </span>
                        </td>
                        {row.parts.map((part, i) => (
                          <td key={i} className="py-4 pr-4">
                            <span className="flex items-center gap-1.5 font-medium"><OutcomeDot outcome={part.outcome} /> {part.headline}</span>
                            {part.detail && <span className="mt-0.5 block text-xs text-ink-60">{part.detail}</span>}
                          </td>
                        ))}
                        <td className="py-4 pr-4"><OutcomeBadge outcome={row.outcome} /></td>
                        <td className="py-4 text-right">
                          <Link href={href} className="text-sm font-medium whitespace-nowrap hover:underline">View →</Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
