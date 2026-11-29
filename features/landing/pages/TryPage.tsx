import Link from "next/link";

import { CHALLENGES } from "@/content/challenges";
import { CODE_PROBLEMS } from "@/lib/assessment/problems";
import { DEMO_INTERVIEWS } from "@/lib/live-interview/demos";

import { Footer } from "../components/Footer";
import { Nav } from "../components/Nav";
import { Eyebrow } from "../components/primitives";
import { TrySetupForm } from "../components/TrySetupForm";

interface Demo {
  kind: string;
  title: string;
  summary: string;
  meta: string;
  href: string;
}

function demos(): Demo[] {
  const live = DEMO_INTERVIEWS[0];
  const code = CODE_PROBLEMS.find((p) => p.level === "easy") ?? CODE_PROBLEMS[0];
  const sim = CHALLENGES.find((c) => c.interviewEvaluation && !c.interviewEvaluation.tutorial) ?? CHALLENGES[0];
  return [
    live && { kind: "Live interview", title: live.title, summary: live.summary, meta: live.level, href: `/app/live/${live.id}` },
    code && { kind: "Codebase fix", title: code.title, summary: code.summary, meta: `${code.level[0].toUpperCase()}${code.level.slice(1)} · in your browser`, href: `/app/code/${code.id}` },
    sim && { kind: "Simulation challenge", title: sim.name, summary: sim.tagline, meta: "Graded against hidden test cases", href: `/${sim.pack}/${sim.id}` },
  ].filter(Boolean) as Demo[];
}

/** `/try`: recruiters try the setup with their own company; anyone can open a demo assessment. */
export function TryPage({ recruiterSetup }: { recruiterSetup: boolean }) {
  return (
    <div className="site-light min-h-screen">
      <Nav />
      <main>
        <section className="grid min-h-[calc(100svh-3.75rem)] gap-px border-t border-line bg-line lg:grid-cols-2">
          {/* Recruiters: their own company */}
          <div className="flex flex-col justify-center bg-paper px-5 py-14 sm:px-10 lg:px-16">
            <div className="mx-auto w-full max-w-md">
              <Eyebrow>For recruiters</Eyebrow>
              <h1 className="mt-4 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">See it with your own company.</h1>
              <p className="mt-4 text-base text-ink-60">
                Enter your website and the role you&apos;re hiring for. We read up on your company, pick the interviews that fit the role and draft
                a live interview with its grading guide. No account needed until you send a link.
              </p>
              {recruiterSetup ? (
                <>
                  <TrySetupForm />
                  <p className="mt-4 text-sm text-ink-60">
                    No website handy?{" "}
                    <Link href="/live/setup?mode=pdf" className="text-ink underline underline-offset-2">Upload a PDF</Link> instead, like a
                    company overview or job description.
                  </p>
                  <p className="mt-6 text-xs text-ink-40">Takes about 30 seconds.</p>
                </>
              ) : (
                <Link
                  href="/login?company=1"
                  className="mt-8 inline-flex rounded-full bg-ink px-5 py-3 text-sm font-medium text-white transition hover:bg-ink/85"
                >
                  Request access →
                </Link>
              )}
            </div>
          </div>

          {/* Anyone: demo assessments */}
          <div className="flex flex-col justify-center bg-paper px-5 py-14 sm:px-10 lg:px-16">
            <div className="mx-auto w-full max-w-md">
              <Eyebrow>Try a demo assessment</Eyebrow>
              <h2 className="mt-4 text-2xl font-medium tracking-[-0.02em]">Take one as a candidate would.</h2>
              <p className="mt-3 text-sm leading-relaxed text-ink-60">
                Each is a real assessment with sample content. You&apos;ll see exactly what candidates see, and how it&apos;s scored.
              </p>
              <div className="mt-6 flex flex-col gap-2.5">
                {demos().map((demo) => (
                  <Link key={demo.href} href={demo.href} className="group rounded-2xl border border-line bg-paper p-4 transition hover:border-ink/30 hover:bg-line-soft">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-[10px] tracking-wide text-ink-40 uppercase">{demo.kind}</span>
                      <span className="text-ink-40 transition-transform group-hover:translate-x-0.5" aria-hidden="true">→</span>
                    </div>
                    <p className="mt-1.5 font-medium">{demo.title}</p>
                    <p className="mt-1 text-sm text-ink-60">{demo.summary}</p>
                    <p className="mt-1.5 text-xs text-ink-40">{demo.meta}</p>
                  </Link>
                ))}
              </div>
              <Link href="/app" className="mt-5 inline-block text-sm font-medium text-ink underline-offset-2 hover:underline">
                Browse every demo →
              </Link>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
