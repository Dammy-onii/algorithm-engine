"use client";

import Link from "next/link";
import { useState } from "react";

import { PageLayout } from "@/features/engine/application/components/PageLayout";
import { DEMO_INTERVIEWS } from "@/lib/live-interview/demos";
import type { CameraSetting } from "@/lib/live-interview/types";

interface CompetencyDraft {
  name: string;
  weight: number;
  lookFor: string;
  redFlags: string;
}

interface Draft {
  title: string;
  role: string;
  company: string;
  personaName: string;
  tone: string;
  durationMinutes: number;
  competencies: CompetencyDraft[];
  mustCover: string;
  knowledge: string;
  doNotReveal: string;
  camera: CameraSetting;
}

const EMPTY_COMPETENCY: CompetencyDraft = { name: "", weight: 2, lookFor: "", redFlags: "" };

const EMPTY: Draft = {
  title: "",
  role: "",
  company: "",
  personaName: "Alex",
  tone: "friendly, professional and concise",
  durationMinutes: 20,
  competencies: [{ ...EMPTY_COMPETENCY }],
  mustCover: "",
  knowledge: "",
  doNotReveal: "",
  camera: "required",
};

function fromDemo(): Draft {
  const demo = DEMO_INTERVIEWS[0];
  const b = demo.brief;
  return {
    title: demo.title,
    role: b.role,
    company: b.company,
    personaName: b.persona.name,
    tone: b.persona.tone,
    durationMinutes: b.durationMinutes,
    competencies: b.competencies.map((c) => ({ name: c.name, weight: c.weight, lookFor: c.lookFor.join("\n"), redFlags: c.redFlags.join("\n") })),
    mustCover: b.mustCover.join("\n"),
    knowledge: b.knowledgeBase.map((k) => `${k.title}\n${k.content}`).join("\n\n"),
    doNotReveal: "",
    camera: b.camera ?? "required",
  };
}

const splitLines = (value: string) => value.split("\n").map((l) => l.trim()).filter(Boolean);

const input = "w-full rounded-md border border-line bg-paper px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const label = "block text-sm font-medium text-ink dark:text-zinc-100";
const hint = "mt-0.5 text-xs text-ink-40";

/** Interviewer form: write the brief the live agent interviews from. */
export function LiveInterviewAuthorPage() {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [links, setLinks] = useState<{ candidatePath: string; reviewPath: string } | null>(null);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setCompetency = (index: number, patch: Partial<CompetencyDraft>) =>
    setDraft((d) => ({ ...d, competencies: d.competencies.map((c, i) => (i === index ? { ...c, ...patch } : c)) }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/live-interviews", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: draft.title,
          brief: {
            role: draft.role,
            company: draft.company,
            persona: { name: draft.personaName, tone: draft.tone },
            durationMinutes: Number(draft.durationMinutes),
            competencies: draft.competencies.map((c) => ({
              name: c.name,
              weight: Number(c.weight),
              lookFor: splitLines(c.lookFor),
              redFlags: splitLines(c.redFlags),
            })),
            mustCover: splitLines(draft.mustCover),
            knowledgeBase: draft.knowledge.trim() ? [{ title: "Background", content: draft.knowledge }] : [],
            doNotReveal: splitLines(draft.doNotReveal),
            camera: draft.camera,
          },
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not create the interview.");
      setLinks(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the interview.");
    } finally {
      setSaving(false);
    }
  }

  if (links) {
    const origin = typeof window === "undefined" ? "" : window.location.origin;
    return (
      <PageLayout title="Live interview created" className="max-w-3xl pb-16">
        <div className="space-y-5 px-6 sm:px-10">
          <div>
            <p className={label}>Send this link to the candidate</p>
            <code className="mt-1 block break-all rounded-md bg-line-soft p-3 text-sm dark:bg-zinc-900">{origin}{links.candidatePath}</code>
            <p className={hint}>It works for one call.</p>
          </div>
          <div>
            <p className={label}>Your private review link</p>
            <code className="mt-1 block break-all rounded-md bg-line-soft p-3 text-sm dark:bg-zinc-900">{origin}{links.reviewPath}</code>
            <p className={hint}>Transcript and both scorecards appear here after the call. Keep it private.</p>
          </div>
          <Link href={links.reviewPath} className="inline-block text-sm font-medium text-signal hover:underline">Open the review page →</Link>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout title="New live interview" subtitle="An AI interviewer talks with the candidate by voice; two independent reviewers score the call." className="max-w-3xl pb-16">
      <form onSubmit={submit} className="space-y-6 px-6 sm:px-10">
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Link href="/live/setup" className="text-sm font-medium text-signal hover:underline">
            Quick setup from your company website or a PDF
          </Link>
          <button type="button" onClick={() => setDraft(fromDemo())} className="text-sm font-medium text-signal hover:underline">
            Fill in the example brief
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={label} htmlFor="title">Interview title</label>
            <input id="title" className={input} value={draft.title} onChange={(e) => set("title", e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="role">Role</label>
            <input id="role" className={input} value={draft.role} onChange={(e) => set("role", e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="company">Company</label>
            <input id="company" className={input} value={draft.company} onChange={(e) => set("company", e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="persona">Interviewer name</label>
            <input id="persona" className={input} value={draft.personaName} onChange={(e) => set("personaName", e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="duration">Length (minutes)</label>
            <input id="duration" type="number" min={5} max={25} className={input} value={draft.durationMinutes} onChange={(e) => set("durationMinutes", Number(e.target.value))} />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="tone">Interviewer manner</label>
            <input id="tone" className={input} value={draft.tone} onChange={(e) => set("tone", e.target.value)} />
          </div>
        </div>

        <fieldset className="space-y-3">
          <legend className={label}>What to listen for</legend>
          <p className={hint}>Kept private from the candidate. The agent probes for these, and both scorers grade against them.</p>
          {draft.competencies.map((c, i) => (
            <div key={i} className="space-y-2 rounded-card border border-line p-4 dark:border-zinc-800">
              <div className="flex gap-2">
                <input className={input} placeholder="Competency, e.g. Debugging" value={c.name} onChange={(e) => setCompetency(i, { name: e.target.value })} />
                <select className="rounded-md border border-line bg-paper px-2 text-sm dark:border-zinc-700 dark:bg-zinc-900" value={c.weight} onChange={(e) => setCompetency(i, { weight: Number(e.target.value) })} aria-label="Weight">
                  {[1, 2, 3, 4, 5].map((w) => <option key={w} value={w}>Weight {w}</option>)}
                </select>
                {draft.competencies.length > 1 && (
                  <button type="button" className="px-2 text-sm text-ink-40 hover:text-rose-600" onClick={() => set("competencies", draft.competencies.filter((_, j) => j !== i))} aria-label="Remove competency">✕</button>
                )}
              </div>
              <textarea className={input} rows={3} placeholder="Strong signs, one per line" value={c.lookFor} onChange={(e) => setCompetency(i, { lookFor: e.target.value })} />
              <textarea className={input} rows={2} placeholder="Weak signs / red flags, one per line" value={c.redFlags} onChange={(e) => setCompetency(i, { redFlags: e.target.value })} />
            </div>
          ))}
          {draft.competencies.length < 8 && (
            <button type="button" className="text-sm font-medium text-signal hover:underline" onClick={() => set("competencies", [...draft.competencies, { ...EMPTY_COMPETENCY }])}>
              + Add competency
            </button>
          )}
        </fieldset>

        <div>
          <label className={label} htmlFor="cover">Topics the agent must cover</label>
          <p className={hint}>One per line. The agent tracks these and won&apos;t end the call until they&apos;re done or time runs out.</p>
          <textarea id="cover" className={input} rows={4} value={draft.mustCover} onChange={(e) => set("mustCover", e.target.value)} />
        </div>

        <div>
          <label className={label} htmlFor="knowledge">Company backstory</label>
          <p className={hint}>
            Everything a colleague on the team would know. The interviewer uses it to set the scene, follow up on whatever the
            candidate brings up, and test their ideas against real constraints. It never invents facts beyond this, so more detail
            makes for a better conversation. Include:
          </p>
          <ul className={`${hint} list-disc pl-5`}>
            <li>The company: what it does, customers, size, how it makes money</li>
            <li>The situation: what happened, with a timeline and numbers</li>
            <li>How things work today: processes, tools, systems, and what&apos;s weak about them</li>
            <li>The team: who&apos;s on it, who they work with, current projects, morale</li>
            <li>Rules and limits: policies, budgets, contracts, deadlines, approvals</li>
            <li>The role: what this hire would own</li>
          </ul>
          <textarea
            id="knowledge"
            className={`${input} mt-2`}
            rows={14}
            placeholder="e.g. We're a 90-person scheduling app for clinics. On Monday a database upgrade failed and 2,300 clinics lost their calendars for two hours…"
            value={draft.knowledge}
            onChange={(e) => set("knowledge", e.target.value)}
          />
        </div>

        <div>
          <label className={label} htmlFor="camera">Candidate camera</label>
          <p className={hint}>
            Used only to check the answers are the candidate&apos;s own: looking away while answering, reading from a screen, someone
            else in view. Checked in the candidate&apos;s browser; no video is stored. Adds about 1 cent per 10 minutes.
          </p>
          <select id="camera" className={`${input} mt-1`} value={draft.camera} onChange={(e) => set("camera", e.target.value as CameraSetting)}>
            <option value="required">Required: the candidate can&apos;t join without it (recommended)</option>
            <option value="optional">Optional: the candidate chooses</option>
            <option value="off">Off: audio only</option>
          </select>
        </div>

        <div>
          <label className={label} htmlFor="secret">Never reveal (optional)</label>
          <p className={hint}>One per line. The rubric and scores are always kept private.</p>
          <textarea id="secret" className={input} rows={2} value={draft.doNotReveal} onChange={(e) => set("doNotReveal", e.target.value)} />
        </div>

        {error && <p className="rounded-md bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</p>}
        <button type="submit" disabled={saving} className="rounded-full bg-ink px-6 py-3 text-sm font-medium text-paper disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">
          {saving ? "Creating…" : "Create interview"}
        </button>
      </form>
    </PageLayout>
  );
}
