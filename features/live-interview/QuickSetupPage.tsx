"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { CompanyAuthForm } from "@/features/account/CompanyAuthForm";
import { CopyButton } from "@/features/account/CopyLink";
import { useSignedInUser } from "@/features/account/useSignedInUser";
import { Nav } from "@/features/landing/components/Nav";
import { Eyebrow } from "@/features/landing/components/primitives";
import { useStored, writeStored } from "@/lib/live-interview/setup/kitCandidate";
import {
  compareStages,
  DIFFICULTY_LABEL,
  TYPE_LABEL,
  QUESTION_CATEGORIES,
  TYPE_GUIDE,
  type QuestionCategoryId,
  type CatalogItem,
  type Difficulty,
  type KitStage,
  type KitStageType,
  type QuestionKind,
} from "@/lib/live-interview/setup/kitTypes";
import type { CompanySetup, GradingItem } from "@/lib/live-interview/setup/schema";
import { authRequired } from "@/lib/supabase/config";

import { RolePicker } from "./RolePicker";
import { Select } from "./Select";

type Mode = "website" | "pdf";

interface SetupResult extends CompanySetup {
  catalog: CatalogItem[];
  source: { kind: "website"; pages: string[] } | { kind: "pdf"; filename: string };
}

interface LiveEdit {
  include: boolean;
  title: string;
  role: string;
  difficulty: Difficulty;
  durationMinutes: number;
  grading: GradingItem[];
  mustCover: string[];
  scenario: string;
}

interface QuestionDraft {
  category?: string;
  kind: QuestionKind;
  context: string;
  prompt: string;
  options: string[];
  correct: number[];
}

interface TestEdit {
  include: boolean;
  minutes: number;
  difficulty: Difficulty;
  questions: QuestionDraft[];
}

interface Created {
  candidatePath: string;
  stages: Pick<KitStage, "type" | "title" | "difficulty" | "minutes" | "summary" | "candidatePath">[];
}

/** Kept in this browser while the member signs up (email confirmation can open a new page). */
interface Draft {
  url: string;
  role: string;
  result: SetupResult;
  selected: string[];
  live: LiveEdit;
  test: TestEdit | null;
  kitTitle: string;
  /** Time limits the team changed, by catalog id. */
  minutes?: Record<string, number>;
  /** They asked for the link and went to sign in: make it as soon as they're back. */
  pendingLink?: boolean;
}
const DRAFT_KEY = "ctrl:setup-draft:v3";

const field = "w-full rounded-xl border border-line bg-paper px-4 py-3 text-sm outline-none transition focus:border-ink/40 disabled:opacity-60";
const primary = "inline-flex items-center justify-center rounded-full bg-ink px-6 py-3 text-sm font-medium text-white transition hover:bg-ink/85 disabled:opacity-50";
const quiet = "text-sm font-medium text-ink underline-offset-2 hover:underline";
const gutter = "px-5 sm:px-10 lg:px-16 2xl:px-22";
const LENGTHS = [10, 15, 20, 25];
const TEST_LENGTHS = [5, 10, 15, 20, 30];
const PART_LENGTHS = [10, 15, 20, 25, 30, 45, 60];
interface PlanRow {
  category: QuestionCategoryId;
  count: number;
  /** For "custom": the team's own name and description. */
  label: string;
  description: string;
}
const COUNTS = Array.from({ length: 15 }, (_, i) => i + 1);
const TECHNICAL_ROLE = /engineer|developer|programmer|devops|data|machine learning|\bml\b|qa|sre|architect|analyst/i;
function defaultPlan(role: string): PlanRow[] {
  const row = (category: QuestionCategoryId, count: number): PlanRow => ({ category, count, label: "", description: "" });
  return TECHNICAL_ROLE.test(role)
    ? [row("situational", 4), row("technical", 4), row("behavioural", 2)]
    : [row("situational", 4), row("behavioural", 3), row("communication", 3)];
}
const categoryOf = (id: QuestionCategoryId) => QUESTION_CATEGORIES.find((c) => c.id === id)!;

const blankQuestion = (): QuestionDraft => ({ kind: "single", context: "", prompt: "", options: ["", "", "", ""], correct: [0] });

const PHASES = [
  "Reading up on the company",
  "Collecting company details",
  "Checking which interviews fit the role",
  "Drafting the live interview",
  "Writing the grading guide",
  "Putting the interviews in order",
];

function toLiveEdit(live: CompanySetup["live"]): LiveEdit {
  return {
    include: true,
    title: live.title,
    role: live.role,
    difficulty: live.difficulty,
    durationMinutes: Math.min(25, Math.max(5, live.durationMinutes)),
    grading: live.grading.map((g) => ({ ...g, points: Math.min(20, Math.max(1, Math.round(g.points))) })),
    mustCover: live.mustCover,
    scenario: live.scenario,
  };
}

const host = (url: string) => {
  try {
    return new URL(url.includes("://") ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** A progress bar that eases toward the end and names what's happening, while the company is read. */
function SetupProgress({ subject }: { subject: string }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - start), 250);
    return () => clearInterval(timer);
  }, []);
  const percent = Math.round(96 * (1 - Math.exp(-elapsed / 20_000)));
  const phase = PHASES[Math.min(PHASES.length - 1, Math.floor(elapsed / 6_000))];
  return (
    <div className="mt-10 max-w-xl" aria-live="polite">
      <div className="flex items-baseline justify-between gap-4">
        <p key={phase} className="animate-rise text-base font-medium">{phase}…</p>
        <span className="font-mono text-xs text-ink-40">{percent}%</span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line-soft" role="progressbar" aria-label="Setting up your interviews" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div
          className="h-full rounded-full transition-[width] duration-300 ease-out"
          style={{ width: `${percent}%`, background: "linear-gradient(90deg, rgb(189 147 249), rgb(125 207 255), rgb(122 220 132))" }}
        />
      </div>
      <p className="mt-3 text-sm text-ink-60">{subject}. This usually takes 20 to 40 seconds.</p>
    </div>
  );
}

/** A labelled list of short points; renders nothing when empty. */
function Points({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <Eyebrow>{title}</Eyebrow>
      <ul className="mt-2.5 space-y-1.5 text-sm">
        {items.map((item) => (
          <li key={item} className="flex gap-2.5">
            <span className="mt-[0.55em] h-1 w-1 shrink-0 rounded-full bg-ink-40" aria-hidden="true" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Tags({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <Eyebrow>{title}</Eyebrow>
      <ul className="mt-2.5 flex flex-wrap gap-1.5">
        {items.map((item) => (
          <li key={item} className="rounded-full border border-line px-3 py-1 text-xs text-ink-60">{item}</li>
        ))}
      </ul>
    </div>
  );
}

function Meta({ children }: { children: ReactNode }) {
  return <span className="block font-mono text-[10px] tracking-[0.14em] text-ink-40 uppercase">{children}</span>;
}

/** One interview the candidate will take, with a tick box to keep or drop it. */
function InterviewRow({
  type,
  title,
  why,
  meta,
  checked,
  onToggle,
  details,
  dimUnchecked = true,
  trailing,
}: {
  type: KitStageType;
  title: string;
  why: string;
  meta: string;
  checked: boolean;
  onToggle: () => void;
  /** Shown under the row while it's ticked. */
  details?: ReactNode;
  dimUnchecked?: boolean;
  /** Beside the row, outside the tick box's label (e.g. a time limit picker). */
  trailing?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-4 border-t border-line first:border-t-0">
      <label className="flex min-w-0 flex-1 cursor-pointer gap-4 py-4">
        <input type="checkbox" checked={checked} onChange={onToggle} className="mt-1 h-4 w-4 shrink-0 accent-[#0a0a0a]" />
        <span className={`min-w-0 flex-1 transition ${checked || !dimUnchecked ? "" : "opacity-50"}`}>
          <Meta>{TYPE_LABEL[type]} · {meta}</Meta>
          <span className="mt-1 block font-medium">{title}</span>
          {why && <span className="mt-0.5 block text-sm text-ink-60">{why}</span>}
          {checked && details}
        </span>
      </label>
      {trailing && <div className="shrink-0 pt-4">{trailing}</div>}
    </li>
  );
}

/** What a kind of interview involves, shown when one is picked from the library. */
function TypeSummary({ type, skills }: { type: KitStageType; skills?: string }) {
  const guide = TYPE_GUIDE[type];
  return (
    <span className="mt-3 block space-y-1 rounded-xl bg-line-soft px-4 py-3 text-sm">
      <span className="block"><span className="font-medium">The candidate:</span> <span className="text-ink-60">{guide.intro}</span></span>
      <span className="block"><span className="font-medium">Scoring:</span> <span className="text-ink-60">{guide.scored}</span></span>
      {skills && <span className="block"><span className="font-medium">Tests:</span> <span className="text-ink-60">{skills}</span></span>}
    </span>
  );
}

/** The heading for one kind of interview: its name, large, and how it works in a few points. */
function TypeHeader({ type, aside }: { type: KitStageType; aside?: ReactNode }) {
  const guide = TYPE_GUIDE[type];
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-2xl font-medium tracking-[-0.02em]">{guide.title}</h2>
        {aside}
      </div>
      <p className="mt-2 text-sm text-ink">{guide.intro}</p>
      <ul className="mt-3 space-y-1.5 text-sm text-ink-60">
        {guide.how.map((point) => (
          <li key={point} className="flex gap-2.5">
            <span className="mt-[0.55em] h-1 w-1 shrink-0 rounded-full bg-ink-40" aria-hidden="true" />
            <span>{point}</span>
          </li>
        ))}
        <li className="flex gap-2.5">
          <span className="mt-[0.55em] h-1 w-1 shrink-0 rounded-full bg-ink-40" aria-hidden="true" />
          <span><span className="font-medium text-ink">Scoring:</span> {guide.scored}</span>
        </li>
      </ul>
    </div>
  );
}

/** The kinds of question to write and how many of each. */
function QuestionPlanner({
  plan,
  onChange,
  onWrite,
  writing,
  role,
}: {
  plan: PlanRow[];
  onChange: (plan: PlanRow[]) => void;
  onWrite: () => void;
  writing: boolean;
  role: string;
}) {
  const total = plan.reduce((sum, row) => sum + row.count, 0);
  const set = (i: number, patch: Partial<PlanRow>) => onChange(plan.map((row, j) => (j === i ? { ...row, ...patch } : row)));
  const ready = plan.length > 0 && total <= 30 && plan.every((row) => row.category !== "custom" || (row.label.trim() && row.description.trim()));
  return (
    <div className="mt-6">
      <p className="text-lg font-medium">Questions to write for {role}</p>
      <p className="mt-1 text-sm text-ink-60">Pick the kinds of question and how many of each. Every question is set in a situation your team could face.</p>
      <ul className="mt-4 space-y-4">
        {plan.map((row, i) => (
          <li key={i}>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Select aria-label="Kind of question" value={row.category} onChange={(e) => set(i, { category: e.target.value as QuestionCategoryId })}>
                  {QUESTION_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </Select>
              </div>
              <Select aria-label="How many" value={row.count} onChange={(e) => set(i, { count: Number(e.target.value) })} className="!w-24">
                {COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
              <button type="button" aria-label="Remove this kind" className="px-1 text-ink-40 hover:text-rose-600" onClick={() => onChange(plan.filter((_, j) => j !== i))}>✕</button>
            </div>
            {row.category === "custom" ? (
              <div className="mt-2 space-y-2">
                <input className={field} placeholder="Name it, e.g. Data privacy" value={row.label} maxLength={60} onChange={(e) => set(i, { label: e.target.value })} />
                <textarea
                  className={`${field} resize-none [field-sizing:content]`}
                  rows={2}
                  maxLength={400}
                  placeholder="What should these questions test? e.g. Handling customer data under GDPR when a deadline is tight"
                  value={row.description}
                  onChange={(e) => set(i, { description: e.target.value })}
                />
              </div>
            ) : (
              <p className="mt-1.5 pl-1 text-xs leading-relaxed text-ink-60">{categoryOf(row.category).description}</p>
            )}
          </li>
        ))}
      </ul>
      {plan.length < 7 && (
        <button
          type="button"
          className={`mt-4 ${quiet}`}
          onClick={() => onChange([...plan, { category: QUESTION_CATEGORIES.find((c) => !plan.some((row) => row.category === c.id))?.id ?? "custom", count: 3, label: "", description: "" }])}
        >
          + Add a kind of question
        </button>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <span className={`order-2 text-sm ${total > 30 ? "text-rose-700" : "text-ink-60"}`}>{total} questions{total > 30 ? " (30 at most at a time)" : ""}</span>
        <button type="button" className={`order-1 ${primary.replace("px-6 py-3", "px-5 py-2.5")}`} disabled={!ready || writing} onClick={onWrite}>
          {writing ? "Writing questions…" : `Write ${total} questions`}
        </button>
      </div>
    </div>
  );
}

type LibraryFilter = "all" | CatalogItem["type"];
const TYPE_PLURAL: Record<CatalogItem["type"], string> = { simulation: "Simulation challenges", codebase: "Codebase fixes" };
type LibrarySort = "easiest" | "hardest" | "shortest" | "name";
const RANK = { easy: 0, medium: 1, hard: 2 } as const;
const SORTS: Record<LibrarySort, { label: string; compare: (a: CatalogItem, b: CatalogItem) => number }> = {
  easiest: { label: "Easiest first", compare: (a, b) => RANK[a.difficulty] - RANK[b.difficulty] || a.minutes - b.minutes },
  hardest: { label: "Hardest first", compare: (a, b) => RANK[b.difficulty] - RANK[a.difficulty] || a.minutes - b.minutes },
  shortest: { label: "Shortest first", compare: (a, b) => a.minutes - b.minutes || RANK[a.difficulty] - RANK[b.difficulty] },
  name: { label: "A to Z", compare: (a, b) => a.title.localeCompare(b.title) },
};

/** Every other ready-made interview, filterable by type and sortable. */
function Library({
  items,
  selected,
  onToggle,
  open,
  setOpen,
  filter,
  setFilter,
}: {
  items: CatalogItem[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  filter: LibraryFilter;
  setFilter: (filter: LibraryFilter) => void;
}) {
  const [sort, setSort] = useState<LibrarySort>("easiest");
  const types = [...new Set(items.map((item) => item.type))];
  const shown = items.filter((item) => filter === "all" || item.type === filter).sort(SORTS[sort].compare);
  const chip = (value: LibraryFilter, text: string, count: number) => (
    <button
      key={value}
      type="button"
      onClick={() => setFilter(value)}
      aria-pressed={filter === value}
      className={`rounded-full px-3.5 py-1.5 text-sm transition ${filter === value ? "bg-ink text-white" : "border border-line text-ink-60 hover:text-ink"}`}
    >
      {text} <span className={filter === value ? "text-white/60" : "text-ink-40"}>{count}</span>
    </button>
  );
  if (!open) {
    return (
      <button type="button" className={`mt-4 ${quiet}`} onClick={() => setOpen(true)}>
        + Add from the interview library ({items.length})
      </button>
    );
  }
  return (
    <div id="interview-library" className="border-t border-line pt-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Eyebrow>Interview library</Eyebrow>
        <button type="button" className="text-xs text-ink-40 transition hover:text-ink" onClick={() => setOpen(false)}>Close</button>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {chip("all", "All", items.length)}
          {types.map((type) => chip(type, TYPE_PLURAL[type], items.filter((item) => item.type === type).length))}
        </div>
        <Select variant="sm" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as LibrarySort)}>
          {(Object.keys(SORTS) as LibrarySort[]).map((key) => <option key={key} value={key}>{SORTS[key].label}</option>)}
        </Select>
      </div>
      <ul className="mt-2">
        {shown.map((item) => (
          <InterviewRow
            key={item.id}
            type={item.type}
            title={item.title}
            why={item.summary}
            meta={`${item.group} · ${DIFFICULTY_LABEL[item.difficulty]} · ${item.minutes} min`}
            checked={selected.has(item.id)}
            onToggle={() => onToggle(item.id)}
            dimUnchecked={false}
            details={<TypeSummary type={item.type} skills={item.skills} />}
          />
        ))}
      </ul>
    </div>
  );
}

/** One multiple-choice question, edited in place. */
function QuestionEditor({ n, item, onChange, onRemove }: { n: number; item: QuestionDraft; onChange: (patch: Partial<QuestionDraft>) => void; onRemove: () => void }) {
  const markRight = (i: number) =>
    onChange({ correct: item.kind === "single" ? [i] : item.correct.includes(i) ? item.correct.filter((c) => c !== i) : [...item.correct, i].sort() });
  const bare = "w-full bg-transparent outline-none placeholder:text-ink-40 focus:underline focus:decoration-line focus:underline-offset-4";
  return (
    <li className="border-t border-line py-5 first:border-t-0">
      <div className="flex gap-3">
        <span className="pt-0.5 font-mono text-xs text-ink-40">{String(n).padStart(2, "0")}</span>
        <div className="min-w-0 flex-1 space-y-2">
          {item.category && <Meta>{item.category}</Meta>}
          <textarea
            aria-label={`Context for question ${n}`}
            placeholder="Context (optional), e.g. a short scenario"
            rows={1}
            className={`${bare} resize-none text-sm text-ink-60 [field-sizing:content]`}
            value={item.context}
            onChange={(e) => onChange({ context: e.target.value })}
          />
          <textarea
            aria-label={`Question ${n}`}
            placeholder="Question"
            rows={1}
            className={`${bare} resize-none font-medium [field-sizing:content]`}
            value={item.prompt}
            onChange={(e) => onChange({ prompt: e.target.value })}
          />
          <ul className="space-y-1.5 pt-1">
            {item.options.map((option, i) => {
              const right = item.correct.includes(i);
              return (
                <li key={i} className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => markRight(i)}
                    aria-pressed={right}
                    aria-label={`Mark answer ${i + 1} as right`}
                    title={right ? "Right answer" : "Mark as right"}
                    className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center border-2 transition ${item.kind === "single" ? "rounded-full" : "rounded"} ${
                      right ? "border-emerald-600 bg-emerald-600" : "border-line hover:border-ink/40"
                    }`}
                  >
                    {right && <span className="text-[10px] leading-none text-white">✓</span>}
                  </button>
                  <textarea
                    aria-label={`Answer ${i + 1}`}
                    placeholder={`Answer ${i + 1}`}
                    rows={1}
                    className={`${bare} resize-none text-sm [field-sizing:content] ${right ? "text-ink" : "text-ink-60"}`}
                    value={option}
                    onChange={(e) => onChange({ options: item.options.map((o, j) => (j === i ? e.target.value : o)) })}
                  />
                  {item.options.length > 2 && (
                    <button
                      type="button"
                      aria-label={`Remove answer ${i + 1}`}
                      className="mt-0.5 text-xs text-ink-40 hover:text-rose-600"
                      onClick={() =>
                        onChange({
                          options: item.options.filter((_, j) => j !== i),
                          correct: item.correct.filter((c) => c !== i).map((c) => (c > i ? c - 1 : c)),
                        })
                      }
                    >
                      ✕
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs">
            {item.options.length < 6 && (
              <button type="button" className="font-medium text-ink-60 hover:text-ink" onClick={() => onChange({ options: [...item.options, ""] })}>+ Answer</button>
            )}
            <Select
              variant="sm"
              aria-label={`Answer type for question ${n}`}
              className="!py-1 text-xs"
              value={item.kind}
              onChange={(e) => {
                const kind = e.target.value as QuestionKind;
                onChange({ kind, correct: kind === "single" ? item.correct.slice(0, 1) : item.correct });
              }}
            >
              <option value="single">One right answer</option>
              <option value="multiple">Several right answers</option>
            </Select>
            <button type="button" className="text-ink-40 hover:text-rose-600" onClick={onRemove}>Remove question</button>
          </div>
        </div>
      </div>
    </li>
  );
}

function PointsStepper({ value, onChange, label }: { value: number; onChange: (points: number) => void; label: string }) {
  const set = (points: number) => onChange(Math.min(20, Math.max(1, Math.round(points) || 1)));
  const step = "flex h-7 w-7 items-center justify-center rounded-full text-ink-60 transition hover:bg-line-soft hover:text-ink disabled:opacity-30";
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button type="button" className={step} onClick={() => set(value - 1)} disabled={value <= 1} aria-label={`Fewer points for ${label}`}>−</button>
      <input
        type="number"
        min={1}
        max={20}
        aria-label={`Points for ${label}, 1 to 20`}
        className="w-9 bg-transparent text-center font-mono text-sm font-medium outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
        value={value}
        onChange={(e) => set(Number(e.target.value))}
      />
      <button type="button" className={step} onClick={() => set(value + 1)} disabled={value >= 20} aria-label={`More points for ${label}`}>+</button>
      <span className="ml-0.5 text-xs text-ink-40">pts</span>
    </div>
  );
}

/** One thing the live interview is scored on: name, points and what a strong answer shows. */
function Criterion({ item, onChange, onRemove }: { item: GradingItem; onChange: (patch: Partial<GradingItem>) => void; onRemove?: () => void }) {
  const label = item.name || "this criterion";
  return (
    <li className="border-t border-line py-4 first:border-t-0">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <input
            aria-label="Criterion"
            placeholder="e.g. Brand strategy"
            autoFocus={!item.name}
            className="w-full bg-transparent font-medium outline-none placeholder:text-ink-40 focus:underline focus:decoration-line focus:underline-offset-4"
            value={item.name}
            onChange={(e) => onChange({ name: e.target.value })}
          />
          {item.checks && <p className="mt-0.5 text-sm text-ink-60">{item.checks}</p>}
        </div>
        <PointsStepper value={item.points} onChange={(points) => onChange({ points })} label={label} />
        {onRemove && (
          <button type="button" onClick={onRemove} className="mt-0.5 px-1 text-ink-40 transition hover:text-rose-600" aria-label={`Remove ${label}`}>✕</button>
        )}
      </div>
      {item.lookFor.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm text-ink-60">
          {item.lookFor.map((sign) => (
            <li key={sign} className="flex gap-2">
              <span className="text-emerald-600" aria-hidden="true">+</span>
              <span>{sign}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Group simulation picks from one world into a single stage, like the server does. */
function previewStages(items: CatalogItem[], live: LiveEdit | null, test: TestEdit | null) {
  const stages: { key: string; type: KitStageType; difficulty: Difficulty; title: string; minutes: number }[] = [];
  if (test?.include && test.questions.length > 0) {
    stages.push({ key: "questions", type: "questions", difficulty: test.difficulty, title: `Multiple-choice test (${test.questions.length})`, minutes: test.minutes });
  }
  const worlds = new Map<string, CatalogItem[]>();
  for (const item of items) {
    if (item.type === "simulation") worlds.set(item.group, [...(worlds.get(item.group) ?? []), item]);
    else stages.push({ key: item.id, type: item.type, difficulty: item.difficulty, title: item.title, minutes: item.minutes });
  }
  const rank = { easy: 0, medium: 1, hard: 2 };
  for (const [world, group] of worlds) {
    stages.push({
      key: world,
      type: "simulation",
      difficulty: group.reduce<Difficulty>((top, i) => (rank[i.difficulty] > rank[top] ? i.difficulty : top), "easy"),
      title: group.length === 1 ? group[0].title : `${world}: ${group.length} challenges`,
      minutes: group.reduce((sum, i) => sum + i.minutes, 0),
    });
  }
  if (live?.include) stages.push({ key: "live", type: "live", difficulty: live.difficulty, title: live.title || "Live interview", minutes: live.durationMinutes });
  return stages.sort(compareStages);
}

/** Interview setup: read a company website or PDF for one role, recommend interviews, draft a live one, and send one link. */
export function QuickSetupPage({ initialUrl, initialRole, initialMode = "website" }: { initialUrl?: string; initialRole?: string; initialMode?: Mode } = {}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const autoStarted = useRef(false);
  const [mode, setMode] = useState<Mode>(initialUrl ? "website" : initialMode);
  const [url, setUrl] = useState(initialUrl ?? "");
  const [role, setRole] = useState(initialRole ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SetupResult | null>(null);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [live, setLive] = useState<LiveEdit | null>(null);
  const [test, setTest] = useState<TestEdit | null>(null);
  const [writingQuestions, setWritingQuestions] = useState(false);
  const [plan, setPlan] = useState<PlanRow[] | null>(null);
  const [showPlanner, setShowPlanner] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>("all");
  const [questionError, setQuestionError] = useState<string | null>(null);
  const [kitTitle, setKitTitle] = useState("");
  const [minutes, setMinutes] = useState<Record<string, number>>({});
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const [companyProfileId, setCompanyProfileId] = useState<string | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const user = useSignedInUser();
  const savedDraft = useStored<Draft>("local", DRAFT_KEY);

  function restore(draft: Draft) {
    setUrl(draft.url);
    setRole(draft.role);
    setResult(draft.result);
    setSelected(new Set(draft.selected));
    setLive(draft.live);
    setTest(draft.test);
    setKitTitle(draft.kitTitle);
    setMinutes(draft.minutes ?? {});
  }

  async function runAnalysis(mode: Mode, url: string, role: string) {
    setError(null);
    if (mode === "pdf" && !file) return setError("Choose a PDF to upload.");
    if (mode === "website" && !url.trim()) return setError("Add your company website.");
    if (role.trim().length < 2) return setError("Choose the role you're hiring for.");
    setLoading(true);
    try {
      const form = new FormData();
      form.set("role", role.trim());
      if (mode === "pdf") form.set("file", file!);
      else form.set("url", url.trim());
      const response = await fetch("/api/live-interviews/setup", { method: "POST", body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Couldn't read that company.");
      const setup = data as SetupResult;
      setResult(setup);
      setSelected(new Set(setup.picks.map((p) => p.id)));
      setLive(toLiveEdit(setup.live));
      setTest(null);
      setPlan(null);
      setKitTitle(`${setup.profile.name}: ${setup.live.title}`);
      setCreated(null);
      setCompanyProfileId(null);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read that company.");
    } finally {
      setLoading(false);
    }
  }

  // Arrived from /try with a website and role: start reading, and drop them from the
  // address so a reload doesn't read the company again.
  useEffect(() => {
    if (!initialUrl || !initialRole || autoStarted.current) return;
    autoStarted.current = true;
    router.replace("/live/setup", { scroll: false });
    queueMicrotask(() => void runAnalysis("website", initialUrl, initialRole));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once for the URL the page opened with
  }, [initialUrl, initialRole]);

  const why = useMemo(() => new Map(result?.picks.map((p) => [p.id, p.why]) ?? []), [result]);
  const others = result?.catalog.filter((item) => !why.has(item.id)) ?? [];
  // Each picked interview keeps its own time limit; the team can change it.
  const chosen = (result?.catalog.filter((item) => selected.has(item.id)) ?? []).map((item) => ({ ...item, minutes: minutes[item.id] ?? item.minutes }));
  const order = previewStages(chosen, live, test);
  const totalPoints = live?.grading.reduce((sum, g) => sum + g.points, 0) ?? 0;
  const totalMinutes = order.reduce((sum, s) => sum + s.minutes, 0);
  const company = result?.profile.name ?? "";

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const setLiveField = <K extends keyof LiveEdit>(key: K, value: LiveEdit[K]) => setLive((l) => (l ? { ...l, [key]: value } : l));
  const setGrading = (index: number, patch: Partial<GradingItem>) =>
    setLive((l) => (l ? { ...l, grading: l.grading.map((g, i) => (i === index ? { ...g, ...patch } : g)) } : l));

  const setQuestion = (index: number, patch: Partial<QuestionDraft>) =>
    setTest((t) => (t ? { ...t, questions: t.questions.map((q, i) => (i === index ? { ...q, ...patch } : q)) } : t));

  /** Draft questions for the role and add them to the test. */
  async function writeQuestions(rows: PlanRow[]) {
    if (!result) return;
    setWritingQuestions(true);
    setQuestionError(null);
    try {
      const about = [
        result.profile.oneLiner,
        ...result.profile.whatTheyDo,
        `Customers: ${result.profile.customers.join("; ")}`,
        `Products: ${result.profile.products.join("; ")}`,
        `Values: ${result.profile.values.join("; ")}`,
      ].join("\n");
      const planBody = rows.map((row) =>
        row.category === "custom"
          ? { label: row.label, description: row.description, count: row.count }
          : { label: categoryOf(row.category).label, description: categoryOf(row.category).description, count: row.count },
      );
      const response = await fetch("/api/live-interviews/setup/questions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: role || live?.role, company, about, plan: planBody }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Couldn't write questions.");
      const written = data.questions as QuestionDraft[];
      setTest((t) =>
        t
          ? { ...t, include: true, questions: [...t.questions.filter((q) => q.prompt.trim()), ...written] }
          : { include: true, minutes: Math.max(5, Math.min(30, Math.round((written.length * 1.5) / 5) * 5)), difficulty: "easy", questions: written },
      );
      setShowPlanner(false);
    } catch (err) {
      setQuestionError(err instanceof Error ? err.message : "Couldn't write questions.");
    } finally {
      setWritingQuestions(false);
    }
  }

  const companyProfilePayload = () => result && { profile: result.profile, backstory: result.backstory, source: result.source };

  /** Signed out: keep the draft and ask them to sign up first, so results land on their dashboard. */
  function requestLink() {
    if (authRequired() && !user) {
      if (result && live) writeStored("local", DRAFT_KEY, { url, role, result, selected: [...selected], live, test, kitTitle, minutes, pendingLink: true } satisfies Draft);
      setShowAuth(true);
      return;
    }
    void createKit(companyProfileId);
  }

  /** Just signed up or logged in: save the company profile to the account, then make the link. */
  async function afterSignIn() {
    setShowAuth(false);
    let id = companyProfileId;
    try {
      const response = await fetch("/api/account/company-profiles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(companyProfilePayload()),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        id = data.id;
        setCompanyProfileId(data.id);
      }
    } catch {
      // The kit request saves the profile too.
    }
    await createKit(id);
  }

  async function createKit(savedProfileId: string | null) {
    if (!result) return;
    setCreating(true);
    setCreateError(null);
    try {
      const response = await fetch("/api/live-interviews/kits", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: kitTitle,
          company,
          backstory: result.backstory,
          companyProfileId: savedProfileId,
          companyProfile: savedProfileId ? undefined : companyProfilePayload(),
          items: chosen.map((item) => item.id),
          minutes: Object.fromEntries(chosen.map((item) => [item.id, item.minutes])),
          live: live?.include
            ? {
                title: live.title,
                role: live.role,
                difficulty: live.difficulty,
                durationMinutes: live.durationMinutes,
                scenario: live.scenario,
                mustCover: live.mustCover,
                grading: live.grading.filter((g) => g.name.trim()),
              }
            : null,
          questions:
            test?.include && test.questions.length > 0
              ? { title: "Multiple-choice test", minutes: test.minutes, difficulty: test.difficulty, questions: test.questions }
              : null,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401 && data.code === "auth_required") {
        setShowAuth(true);
        return;
      }
      if (!response.ok) throw new Error(data.error ?? "Couldn't create the interview link.");
      if (data.companyProfileId) setCompanyProfileId(data.companyProfileId);
      writeStored("local", DRAFT_KEY, null);
      setCreated(data);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Couldn't create the interview link.");
    } finally {
      setCreating(false);
    }
  }

  // Back from signing in (Google, or an email confirmation link) with an interview
  // they'd asked a link for: put it back on the page, then create the link.
  const resumed = useRef(false);
  const [resumeLink, setResumeLink] = useState(false);
  useEffect(() => {
    if (resumed.current || !user || !savedDraft?.pendingLink || result) return;
    resumed.current = true;
    const draft = savedDraft;
    queueMicrotask(() => {
      restore(draft);
      setResumeLink(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, when the signed-in member and their draft are known
  }, [user, savedDraft]);
  useEffect(() => {
    if (!resumeLink || !result || !live) return;
    queueMicrotask(() => {
      setResumeLink(false);
      void afterSignIn();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires once the restored draft is in state
  }, [resumeLink, result, live]);

  /** Why each part of the plan is there, in one line. */
  const stageReason = (stage: { key: string; type: KitStageType }) => {
    if (stage.type === "live") return result?.live.why ?? "";
    if (stage.type === "questions") {
      const counts = new Map<string, number>();
      for (const q of test?.questions ?? []) counts.set(q.category || "Other", (counts.get(q.category || "Other") ?? 0) + 1);
      return `Screens knowledge and judgement first: ${[...counts].map(([label, n]) => `${n} ${label.toLowerCase()}`).join(", ")}.`;
    }
    const items = stage.type === "simulation" ? chosen.filter((item) => item.type === "simulation" && item.group === stage.key) : chosen.filter((item) => item.id === stage.key);
    return items.map((item) => why.get(item.id)).find(Boolean) ?? "Added from the interview library.";
  };

  const createBar = (
    <div className="mt-6">
      {createError && <p className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{createError}</p>}
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" onClick={requestLink} disabled={creating || order.length === 0 || user === undefined} className={primary}>
          {creating ? "Creating…" : "Create interview link →"}
        </button>
        {authRequired() && user === null && <p className="text-sm text-ink-40">You&apos;ll create a free account first, to follow scores on your dashboard.</p>}
      </div>
    </div>
  );


  if (created) {
    const origin = typeof window === "undefined" ? "" : window.location.origin;
    return (
      <div className="site-light min-h-screen">
        <Nav />
        <main className={`border-t border-line py-16 md:py-24 ${gutter}`}>
          <div className="max-w-2xl">
            <Eyebrow>Link ready</Eyebrow>
            <h1 className="mt-4 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">Send this link to your candidate.</h1>
            <p className="mt-3 text-base text-ink-60">
              {created.stages.length === 1 ? "One interview." : `${created.stages.length} interviews in one link, from easiest to hardest.`} The candidate
              enters their name and email once.
            </p>
            <div className="mt-8 flex flex-col gap-2 sm:flex-row">
              <code className="block flex-1 break-all rounded-xl border border-line bg-line-soft px-4 py-3 text-sm">{origin}{created.candidatePath}</code>
              <CopyButton text={`${origin}${created.candidatePath}`} />
            </div>
            <ol className="mt-8 border-t border-line">
              {created.stages.map((stage, i) => (
                <li key={stage.candidatePath} className="flex items-baseline gap-4 border-b border-line py-3">
                  <span className="font-mono text-xs text-ink-40">{String(i + 1).padStart(2, "0")}</span>
                  <span className="flex-1 font-medium">{stage.title}</span>
                  <span className="text-xs text-ink-40">{TYPE_LABEL[stage.type]} · {DIFFICULTY_LABEL[stage.difficulty]}</span>
                </li>
              ))}
            </ol>
            <p className="mt-6 text-sm text-ink-60">Each candidate&apos;s scores appear on your dashboard as they finish each part.</p>
            <div className="mt-6 flex flex-wrap items-center gap-6">
              <Link href="/dashboard" className={primary}>Open your dashboard →</Link>
              <button type="button" className={quiet} onClick={() => setCreated(null)}>Back to editing</button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const tab = (value: Mode, text: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === value}
      onClick={() => setMode(value)}
      className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${mode === value ? "bg-ink text-white" : "text-ink-60 hover:text-ink"}`}
    >
      {text}
    </button>
  );

  const subject = mode === "pdf" ? `Reading ${file?.name ?? "your PDF"} for a ${role}` : `Reading ${host(url)} for a ${role}`;

  return (
    <div className={`site-light min-h-screen ${result ? "lg:flex lg:h-svh lg:flex-col lg:overflow-hidden" : ""}`}>
      <Nav />

      {!result ? (
        <main className={`border-t border-line py-16 md:py-24 ${gutter}`}>
          <div className="max-w-xl">
            <Eyebrow>Interview setup</Eyebrow>
            <h1 className="mt-4 text-3xl font-medium tracking-[-0.03em] sm:text-5xl">Interviews built around your company.</h1>
            <p className="mt-4 text-base text-ink-60">
              Share your website or a PDF and the role you&apos;re hiring for. We pick the interviews that fit, draft a live interview with its grading
              guide, and give you one link for the candidate.
            </p>

            {!loading && savedDraft && (
              <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line px-5 py-4">
                <p className="text-sm text-ink-60">
                  Unfinished: <span className="font-medium text-ink">{savedDraft.result.profile.name}</span>, {savedDraft.role}
                </p>
                <div className="flex gap-4">
                  <button type="button" className={quiet} onClick={() => restore(savedDraft)}>Continue</button>
                  <button type="button" className="text-sm text-ink-40 hover:text-ink" onClick={() => writeStored("local", DRAFT_KEY, null)}>Discard</button>
                </div>
              </div>
            )}

            {loading ? (
              <SetupProgress subject={subject} />
            ) : (
              <form
                className="mt-10 space-y-6"
                onSubmit={(event) => {
                  event.preventDefault();
                  void runAnalysis(mode, url, role);
                }}
              >
                <div className="space-y-3">
                  <div role="tablist" className="inline-flex gap-1 rounded-full border border-line p-1">
                    {tab("website", "Company website")}
                    {tab("pdf", "Upload a PDF")}
                  </div>
                  {mode === "website" ? (
                    <input
                      aria-label="Company website"
                      className={field}
                      placeholder="yourcompany.com"
                      inputMode="url"
                      autoComplete="url"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                    />
                  ) : (
                    <>
                      <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        className="flex w-full items-center justify-between gap-3 rounded-xl border border-dashed border-line px-4 py-5 text-left text-sm transition hover:border-ink/40"
                      >
                        <span className={file ? "" : "text-ink-40"}>{file ? file.name : "Company overview, pitch deck or job description"}</span>
                        <span className="shrink-0 text-xs font-medium">Browse · up to 10 MB</span>
                      </button>
                    </>
                  )}
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="setup-role" className="text-sm font-medium">Role you&apos;re hiring for</label>
                  <RolePicker id="setup-role" value={role} onChange={setRole} className={field} />
                </div>
                {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
                <div className="flex flex-wrap items-center gap-5">
                  <button type="submit" className={primary}>Set up my interviews →</button>
                  <Link href="/live/new" className="text-sm text-ink-60 transition hover:text-ink">Or write a live interview yourself</Link>
                </div>
              </form>
            )}
          </div>
        </main>
      ) : (
        live && (
          <main className="grid border-t border-line lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:divide-x lg:divide-line">
            {/* Left: the company, and the plan the candidate will follow */}
            <aside className={`border-b border-line py-10 lg:overflow-y-auto lg:overscroll-contain lg:border-b-0 lg:py-14 ${gutter} lg:pr-12 2xl:pr-16`}>
              <div className="space-y-8">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Eyebrow>Company</Eyebrow>
                    <button type="button" className="text-xs text-ink-40 transition hover:text-ink" onClick={() => setResult(null)}>Start over</button>
                  </div>
                  <h1 className="mt-3 text-3xl font-medium tracking-[-0.03em]">{result.profile.name}</h1>
                  <p className="mt-2 text-base text-ink-60">{result.profile.oneLiner}</p>
                  <p className="mt-3 text-xs text-ink-40">
                    {[
                      result.profile.industry,
                      result.profile.size,
                      result.profile.businessModel,
                      result.source.kind === "website" ? host(result.source.pages[0]) : result.source.filename,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>

                <Points title="What they do" items={result.profile.whatTheyDo} />
                <Points title="Customers" items={result.profile.customers} />
                <Tags title="Products" items={result.profile.products} />
                <Tags title="Values" items={result.profile.values} />

                <div className="border-t border-line pt-8">
                  <Eyebrow>Interview plan</Eyebrow>
                  <p className="mt-3 text-lg font-medium tracking-[-0.01em]">{role || live.role}</p>
                  <p className="mt-1 text-sm text-ink-60">
                    {order.length === 0
                      ? "Pick at least one interview."
                      : `${order.length} ${order.length === 1 ? "interview" : "interviews"} · about ${totalMinutes} min · easiest first`}
                  </p>
                  <ol className="mt-4 space-y-3">
                    {order.map((stage, i) => (
                      <li key={stage.key} className="flex gap-3 text-sm">
                        <span className="font-mono text-xs leading-5 text-ink-40">{String(i + 1).padStart(2, "0")}</span>
                        <span className="min-w-0">
                          <span className="block font-medium">{stage.title}</span>
                          <span className="block text-xs text-ink-40">{TYPE_LABEL[stage.type]} · {DIFFICULTY_LABEL[stage.difficulty]} · {stage.minutes} min</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </aside>

            {/* Right: each kind of interview, what it is, and what was picked */}
            <section className={`flex flex-col gap-14 py-10 lg:overflow-y-auto lg:overscroll-contain lg:py-14 ${gutter} lg:pl-12 2xl:pl-16`}>
              <div style={{ order: 0 }}>
                <h2 className="text-3xl font-medium tracking-[-0.03em] sm:text-4xl">Interviews for {role || live.role}</h2>
                <p className="mt-3 text-base text-ink-60">
                  The candidate gets one link and takes these in order, easiest first. Untick anything you don&apos;t want; the details for each are below.
                </p>

                <div className="mt-8">
                  <label htmlFor="kit-title" className="text-sm font-medium">Name the candidate sees</label>
                  <input id="kit-title" className={`${field} mt-1.5`} value={kitTitle} onChange={(e) => setKitTitle(e.target.value)} />
                </div>

                <div className="mt-8">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <p className="text-lg font-medium">What&apos;s picked and why</p>
                    {order.length > 0 && <span className="text-sm text-ink-60">{order.length} {order.length === 1 ? "part" : "parts"} · {totalMinutes} min in all</span>}
                  </div>
                  {order.length === 0 ? (
                    <p className="mt-2 text-sm text-ink-60">Nothing picked yet. Include at least one interview below.</p>
                  ) : (
                    <ol className="mt-3 border-t border-line">
                      {order.map((stage, i) => (
                        <li key={stage.key} className="flex gap-4 border-b border-line py-4">
                          <span className="pt-0.5 font-mono text-xs text-ink-40">{String(i + 1).padStart(2, "0")}</span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                              <p className="font-medium">{TYPE_LABEL[stage.type]}</p>
                              <span className="text-xs text-ink-40">{DIFFICULTY_LABEL[stage.difficulty]} · {stage.minutes} min</span>
                            </div>
                            <p className="text-sm">{stage.title}</p>
                            <p className="mt-1 text-sm text-ink-60">{stageReason(stage)}</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
                {createBar}
              </div>

              {/* Multiple-choice test */}
              <div style={{ order: test && test.questions.length > 0 ? 1 : 10 }}>
                <TypeHeader
                  type="questions"
                  aside={
                    test && test.questions.length > 0 ? (
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={test.include} onChange={() => setTest({ ...test, include: !test.include })} className="h-4 w-4 accent-[#0a0a0a]" />
                        Include
                      </label>
                    ) : (
                      <span className="rounded-full border border-line px-2.5 py-0.5 text-xs text-ink-40">Optional</span>
                    )
                  }
                />
                {(!test || test.questions.length === 0 || showPlanner) && (
                  <QuestionPlanner
                    plan={plan ?? defaultPlan(role || live.role)}
                    onChange={setPlan}
                    role={role || live.role}
                    writing={writingQuestions}
                    onWrite={() => void writeQuestions(plan ?? defaultPlan(role || live.role))}
                  />
                )}
                {(!test || test.questions.length === 0) && (
                  <button
                    type="button"
                    className={`mt-3 ${quiet}`}
                    onClick={() => setTest({ include: true, minutes: 10, difficulty: "easy", questions: [blankQuestion()] })}
                  >
                    Or write the questions yourself
                  </button>
                )}
                {test && test.questions.length > 0 && (
                  <div className={test.include ? "" : "opacity-50"}>
                    <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-lg font-medium">{test.questions.length} questions</p>
                      <div className="flex flex-wrap gap-2">
                        <Select variant="sm" aria-label="Test difficulty" value={test.difficulty} onChange={(e) => setTest({ ...test, difficulty: e.target.value as Difficulty })}>
                          {(["easy", "medium", "hard"] as const).map((d) => <option key={d} value={d}>{DIFFICULTY_LABEL[d]}</option>)}
                        </Select>
                        <Select variant="sm" aria-label="Time limit" value={test.minutes} onChange={(e) => setTest({ ...test, minutes: Number(e.target.value) })}>
                          {[...new Set([...TEST_LENGTHS, test.minutes])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m} min</option>)}
                        </Select>
                      </div>
                    </div>
                    <p className="mt-2 text-sm text-ink-60">Tick the right answers. Candidates never see them.</p>
                    <ol className="mt-2">
                      {test.questions.map((q, i) => (
                        <QuestionEditor
                          key={i}
                          n={i + 1}
                          item={q}
                          onChange={(patch) => setQuestion(i, patch)}
                          onRemove={() => setTest({ ...test, questions: test.questions.filter((_, j) => j !== i) })}
                        />
                      ))}
                    </ol>
                    <div className="mt-2 flex flex-wrap items-center gap-5">
                      {test.questions.length < 30 && (
                        <button type="button" className={quiet} onClick={() => setTest({ ...test, questions: [...test.questions, blankQuestion()] })}>
                          + Add a question
                        </button>
                      )}
                      {test.questions.length < 30 && !showPlanner && (
                        <button type="button" className="text-sm text-ink-60 transition hover:text-ink" onClick={() => setShowPlanner(true)}>
                          Write more questions
                        </button>
                      )}
                      <button type="button" className="text-sm text-ink-40 transition hover:text-rose-600" onClick={() => setTest(null)}>Remove test</button>
                    </div>
                  </div>
                )}
                {questionError && <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{questionError}</p>}
              </div>

              {/* Simulation challenges and codebase fixes */}
              {(["simulation", "codebase"] as const).map((type) => {
                const items = result.catalog.filter((item) => item.type === type && (why.has(item.id) || selected.has(item.id)));
                const skipped = result.skipped?.find((s) => s.type === type)?.why;
                return (
                  <div key={type} style={{ order: (items.length > 0 ? 2 : 11) + (type === "codebase" ? 1 : 0) }}>
                    <TypeHeader type={type} />
                    {items.length > 0 ? (
                      <ul className="mt-4 border-t border-line">
                        {items.map((item) => (
                          <InterviewRow
                            key={item.id}
                            type={item.type}
                            title={item.title}
                            why={why.get(item.id) ?? item.summary}
                            meta={`${item.group} · ${DIFFICULTY_LABEL[item.difficulty]}`}
                            checked={selected.has(item.id)}
                            onToggle={() => toggle(item.id)}
                            trailing={
                              <Select
                                variant="sm"
                                aria-label={`Time limit for ${item.title}`}
                                disabled={!selected.has(item.id)}
                                value={minutes[item.id] ?? item.minutes}
                                onChange={(e) => setMinutes((m) => ({ ...m, [item.id]: Number(e.target.value) }))}
                              >
                                {[...new Set([...PART_LENGTHS, item.minutes, minutes[item.id] ?? item.minutes])].sort((a, b) => a - b).map((m) => (
                                  <option key={m} value={m}>{m} min</option>
                                ))}
                              </Select>
                            }
                          />
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-4 rounded-xl bg-line-soft px-4 py-3 text-sm text-ink-60">
                        <span className="font-medium text-ink">None picked for this role.</span> {skipped ?? ""}
                      </p>
                    )}
                    <button
                      type="button"
                      className={`mt-3 ${quiet}`}
                      onClick={() => {
                        setLibraryFilter(type);
                        setLibraryOpen(true);
                        requestAnimationFrame(() => document.getElementById("interview-library")?.scrollIntoView({ behavior: "smooth", block: "start" }));
                      }}
                    >
                      Browse {TYPE_PLURAL[type].toLowerCase()} →
                    </button>
                  </div>
                );
              })}

              {/* Live interview */}
              <div style={{ order: live.include ? 4 : 13 }}>
                <TypeHeader
                  type="live"
                  aside={
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={live.include} onChange={() => setLiveField("include", !live.include)} className="h-4 w-4 accent-[#0a0a0a]" />
                      Include
                    </label>
                  }
                />
                {live.include && (
                  <div className="mt-6">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <input
                        aria-label="Live interview title"
                        className="min-w-0 flex-1 bg-transparent text-lg font-medium outline-none focus:underline focus:decoration-line focus:underline-offset-4"
                        value={live.title}
                        onChange={(e) => setLiveField("title", e.target.value)}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Select variant="sm" aria-label="Difficulty" value={live.difficulty} onChange={(e) => setLiveField("difficulty", e.target.value as Difficulty)}>
                          {(["easy", "medium", "hard"] as const).map((d) => <option key={d} value={d}>{DIFFICULTY_LABEL[d]}</option>)}
                        </Select>
                        <Select variant="sm" aria-label="Length" value={live.durationMinutes} onChange={(e) => setLiveField("durationMinutes", Number(e.target.value))}>
                          {LENGTHS.map((m) => <option key={m} value={m}>{m} min</option>)}
                        </Select>
                      </div>
                    </div>
                    <p className="mt-1 text-sm text-ink-60">{result.live.why}</p>
                    <div className="mt-6 flex flex-wrap items-baseline justify-between gap-3">
                      <p className="font-medium">What it&apos;s scored on</p>
                      <span className="font-mono text-sm text-ink-60">{totalPoints} pts in all</span>
                    </div>
                    <p className="mt-1 text-sm text-ink-60">More points means it counts for more in the final score. Candidates don&apos;t see this.</p>
                    <ul className="mt-2">
                      {live.grading.map((g, i) => (
                        <Criterion
                          key={i}
                          item={g}
                          onChange={(patch) => setGrading(i, patch)}
                          onRemove={live.grading.length > 1 ? () => setLiveField("grading", live.grading.filter((_, j) => j !== i)) : undefined}
                        />
                      ))}
                    </ul>
                    {live.grading.length < 12 && (
                      <button
                        type="button"
                        className={`mt-2 ${quiet}`}
                        onClick={() => setLiveField("grading", [...live.grading, { name: "", points: 10, checks: "", fullMarks: "", partialMarks: "", lookFor: [], redFlags: [] }])}
                      >
                        + Add a criterion
                      </button>
                    )}
                  </div>
                )}
              </div>

              {others.length > 0 && (
                <div style={{ order: 20 }}>
                <Library
                  items={others}
                  selected={selected}
                  onToggle={toggle}
                  open={libraryOpen}
                  setOpen={setLibraryOpen}
                  filter={libraryFilter}
                  setFilter={setLibraryFilter}
                />
                </div>
              )}

              <div className="border-t border-line pt-8" style={{ order: 30 }}>
                {createBar}
              </div>
            </section>
          </main>
        )
      )}

      {showAuth && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-3 py-6 sm:p-8" role="dialog" aria-modal="true" aria-labelledby="auth-title">
          <div className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-paper shadow-xl">
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 pt-5 pb-4 sm:px-7 sm:pt-7">
              <div>
                <h2 id="auth-title" className="text-lg font-medium">Create your account to get the link</h2>
                <p className="mt-1 text-sm text-ink-60">
                  Your dashboard shows each candidate&apos;s scores, and we&apos;ll keep {company || "your company"}&apos;s profile for next time.
                </p>
              </div>
              <button type="button" onClick={() => setShowAuth(false)} className="text-ink-40 hover:text-ink" aria-label="Close">✕</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-5 sm:px-7 sm:pb-7">
              <CompanyAuthForm
                defaults={{ company, website: result?.source.kind === "website" ? new URL(result.source.pages[0]).origin : url }}
                next="/live/setup"
                onSignedIn={() => void afterSignIn()}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
