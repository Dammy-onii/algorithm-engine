import Link from "next/link";

import { LoginForm } from "../components/LoginForm";
import { Nav } from "../components/Nav";
import { Eyebrow } from "../components/primitives";

const SAMPLE_ROWS = [
  { name: "Amara Okafor", parts: ["9 of 10 correct", "Passed 2 of 2", "Strong candidate"], points: "48 / 55 pts" },
  { name: "Daniel Reyes", parts: ["7 of 10 correct", "Passed 1 of 2", "Good candidate"], points: "39 / 55 pts" },
  { name: "Lena Fischer", parts: ["8 of 10 correct", "In progress", "Not started"], points: "—" },
];

/** A glimpse of the dashboard, so the sign-in page shows what's on the other side. */
function DashboardPreview() {
  return (
    <div className="rounded-2xl border border-white/15 bg-white/[0.07] p-4 backdrop-blur-sm sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-white">Backend Engineer interview</p>
        <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-mono text-[10px] tracking-wide text-white/70 uppercase">3 candidates</span>
      </div>
      <p className="mt-1 text-xs text-white/50">Multiple-choice → Simulation → Live interview</p>
      <ul className="mt-4 divide-y divide-white/10">
        {SAMPLE_ROWS.map((row) => (
          <li key={row.name} className="grid grid-cols-[1fr_auto] items-center gap-3 py-2.5 text-xs sm:grid-cols-[8rem_1fr_auto]">
            <span className="font-medium text-white">{row.name}</span>
            <span className="hidden truncate text-white/60 sm:block">{row.parts.join(" · ")}</span>
            <span className="font-mono text-white/80">{row.points}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** `/login`: company sign-in and sign-up beside a look at what teams get. */
export function LoginPage({ next, error, mode = "login" }: { next?: string; error?: string; mode?: "login" | "signup" }) {
  return (
    <div className="site-light min-h-screen">
      <Nav />
      <main className="grid min-h-[calc(100svh-3.6rem)] border-t border-line lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        {/* Sign in */}
        <div className="flex flex-col justify-center px-5 py-12 sm:px-10 lg:px-16">
          <div className="mx-auto w-full max-w-md">
            <Eyebrow>For hiring teams</Eyebrow>
            <h1 className="mt-4 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">{mode === "signup" ? "Create your company account." : "Welcome back."}</h1>
            <p className="mt-3 text-base text-ink-60">{mode === "signup" ? "It takes a minute. Then set up interviews and follow every candidate's scores." : "Log in to your dashboard, or create an account."}</p>
            {error && (
              <p role="alert" className="mt-6 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">
                {error}
              </p>
            )}
            <div className="mt-8">
              <LoginForm next={next} mode={mode} />
            </div>
            <p className="mt-8 text-sm text-ink-60">
              Practising for interviews?{" "}
              <Link href="/app" className="font-medium text-ink underline-offset-2 hover:underline">
                Try the problems, no account needed →
              </Link>
            </p>
          </div>
        </div>

        {/* What teams get */}
        <div className="p-3 lg:p-4">
          <div className="mesh grain relative flex h-full min-h-[28rem] flex-col justify-between overflow-hidden rounded-[28px] p-7 text-white sm:p-10">
            <div className="relative max-w-md">
              <Eyebrow tone="light">One link per candidate</Eyebrow>
              <p className="mt-4 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">Every interview, scored in one place.</p>
              <ul className="mt-6 space-y-2.5 text-sm text-white/75">
                <li>Read your company and pick interviews for the role</li>
                <li>Tests, simulations, code fixes and live voice interviews</li>
                <li>Plain-language results the moment each part is done</li>
              </ul>
            </div>
            <div className="relative mt-10">
              <DashboardPreview />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
