import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageLayout } from "@/features/engine/application/components/PageLayout";
import { formatDate, formatDuration } from "@/features/assessment/review/format";
import { createLinkToken, verifyLinkToken } from "@/lib/assessment/server/link";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";
import { getLiveInterviewStore } from "@/lib/live-interview/server/store";
import { verdict } from "@/lib/live-interview/verdict";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Live interview review — CTRL", robots: { index: false } };

function resultLabel(overall: number | null, status: string) {
  return status === "scored" ? verdict(overall).headline : "—";
}

const STATUS: Record<string, string> = { in_progress: "In progress", ended: "Ended, scoring failed", scored: "Scored" };

export default async function LiveReviewIndexPage({ params }: { params: Promise<{ token: string }> }) {
  if (!liveInterviewsEnabled()) notFound();
  const { token } = await params;
  const id = verifyLinkToken("live-review", token);
  if (!id) notFound();
  const store = getLiveInterviewStore();
  const interview = await store.getInterview(id);
  if (!interview) notFound();
  const sessions = await store.listSessions(id);

  return (
    <PageLayout title={interview.title} subtitle="Live interview calls" className="max-w-5xl pb-16">
      <div className="space-y-4 px-6 sm:px-10">
        <p className="text-xs text-zinc-500">
          Candidate link: <code className="font-mono">/live/{createLinkToken("live-candidate", id)}</code>
        </p>
        {sessions.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-zinc-700">
            No one has joined this interview yet.
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-zinc-500">
              <tr><th className="py-2">Candidate</th><th>Status</th><th>Length</th><th>Result</th></tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id} className="border-t border-zinc-200 dark:border-zinc-800">
                  <td className="py-3">
                    <Link href={`/live/review/${token}/${s.id}`} className="font-medium text-blue-600 hover:underline">{s.candidate.name}</Link>
                    <div className="text-xs text-zinc-500">{s.candidate.email} · {formatDate(s.startedAt)}</div>
                  </td>
                  <td>{STATUS[s.status]}</td>
                  <td>{s.endedAt ? formatDuration(s.endedAt - s.startedAt) : "—"}</td>
                  <td>{resultLabel(s.report?.overall ?? null, s.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </PageLayout>
  );
}
