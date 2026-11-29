"use client";

import { useMemo, useState, type ReactNode } from "react";

import { PointsStepper, QuestionEditor, type QuestionDraft } from "@/features/live-interview/editors";
import { Select } from "@/features/live-interview/Select";
import type { EditorStage } from "@/lib/live-interview/setup/kit";
import {
  DIFFICULTY_LABEL,
  QUESTION_CATEGORIES,
  TYPE_GUIDE,
  TYPE_LABEL,
  type CatalogItem,
  type LiveCriterion,
} from "@/lib/live-interview/setup/kitTypes";
import type { CameraSetting } from "@/lib/live-interview/types";

/** A part in the editor: an existing one (has refId) or one being added. */
type Part =
  | (EditorStage & { key: string; add?: undefined })
  | { key: string; add: "catalog"; item: CatalogItem; title: string; minutes: number; type: CatalogItem["type"]; difficulty: CatalogItem["difficulty"]; bounds: { min: number; max: number } }
  | { key: string; add: "questions"; type: "questions"; title: string; minutes: number; difficulty: "easy"; questions: QuestionDraft[]; bounds: { min: number; max: number } }
  | { key: string; add: "live"; type: "live"; title: string; minutes: number; difficulty: "medium"; live: LiveDraft; bounds: { min: number; max: number } };

interface LiveDraft {
  role: string;
  scenario: string;
  mustCover: string[];
  camera: CameraSetting;
  grading: LiveCriterion[];
}

interface Props {
  kitId: string;
  title: string;
  company: string;
  about: string;
  stages: EditorStage[];
  catalog: CatalogItem[];
  bounds: Record<"questions" | "simulation" | "codebase" | "live", { min: number; max: number }>;
}

const field = "w-full rounded-xl border border-line bg-white px-4 py-3 text-sm outline-none transition focus:border-ink/40";
const small = "rounded-full border border-line bg-white px-4 py-2 text-sm font-medium transition hover:border-ink/30 disabled:opacity-50";
const CAMERA_LABEL: Record<CameraSetting, string> = { required: "Camera required", optional: "Camera optional", off: "Audio only" };

let counter = 0;
const key = () => `new-${++counter}`;
const blankQuestion = (): QuestionDraft => ({ kind: "single", context: "", prompt: "", options: ["", ""], correct: [] });
const blankCriterion = (): LiveCriterion => ({ name: "", points: 10, checks: "", fullMarks: "", partialMarks: "", lookFor: [], redFlags: [] });
const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);

function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <span className="block text-sm font-medium">
      {children} {hint && <span className="font-normal text-ink-40">{hint}</span>}
    </span>
  );
}

/** One live-interview criterion, fully editable. */
function CriterionEditor({ n, item, onChange, onRemove }: { n: number; item: LiveCriterion; onChange: (patch: Partial<LiveCriterion>) => void; onRemove?: () => void }) {
  return (
    <li className="border-t border-line py-5 first:border-t-0">
      <div className="flex items-start gap-3">
        <span className="pt-3 font-mono text-xs text-ink-40">{String(n).padStart(2, "0")}</span>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <input className={`${field} min-w-0 flex-1 font-medium`} placeholder="e.g. System design" value={item.name} onChange={(e) => onChange({ name: e.target.value })} aria-label={`Criterion ${n} name`} />
            <PointsStepper value={item.points} onChange={(points) => onChange({ points })} label={item.name || `criterion ${n}`} />
            {onRemove && (
              <button type="button" onClick={onRemove} className="text-sm text-ink-40 hover:text-rose-600">Remove</button>
            )}
          </div>
          <label className="block">
            <Label>What it checks</Label>
            <input className={`${field} mt-1.5`} value={item.checks ?? ""} onChange={(e) => onChange({ checks: e.target.value })} placeholder="In one line" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <Label>All {item.points} points</Label>
              <textarea rows={2} className={`${field} mt-1.5 resize-y`} value={item.fullMarks ?? ""} onChange={(e) => onChange({ fullMarks: e.target.value })} placeholder="What a full-marks answer shows" />
            </label>
            <label className="block">
              <Label>About half the points</Label>
              <textarea rows={2} className={`${field} mt-1.5 resize-y`} value={item.partialMarks ?? ""} onChange={(e) => onChange({ partialMarks: e.target.value })} placeholder="What a partial answer looks like" />
            </label>
            <label className="block">
              <Label hint="one per line">Strong signs</Label>
              <textarea rows={3} className={`${field} mt-1.5 resize-y`} value={(item.lookFor ?? []).join("\n")} onChange={(e) => onChange({ lookFor: lines(e.target.value) })} />
            </label>
            <label className="block">
              <Label hint="one per line">Weak signs</Label>
              <textarea rows={3} className={`${field} mt-1.5 resize-y`} value={(item.redFlags ?? []).join("\n")} onChange={(e) => onChange({ redFlags: lines(e.target.value) })} />
            </label>
          </div>
        </div>
      </div>
    </li>
  );
}

function LiveFields({ live, onChange }: { live: LiveDraft; onChange: (patch: Partial<LiveDraft>) => void }) {
  const total = live.grading.reduce((sum, g) => sum + g.points, 0);
  const setCriterion = (i: number, patch: Partial<LiveCriterion>) => onChange({ grading: live.grading.map((g, j) => (j === i ? { ...g, ...patch } : g)) });
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <Label>Role</Label>
          <input className={`${field} mt-1.5`} value={live.role} onChange={(e) => onChange({ role: e.target.value })} />
        </label>
        <label className="block">
          <Label>Candidate camera</Label>
          <span className="mt-1.5 block">
            <Select value={live.camera} onChange={(e) => onChange({ camera: e.target.value as CameraSetting })}>
              {(["required", "optional", "off"] as const).map((c) => <option key={c} value={c}>{CAMERA_LABEL[c]}</option>)}
            </Select>
          </span>
        </label>
      </div>
      <label className="block">
        <Label hint="one per line; the interviewer makes sure to reach each">Topics to cover</Label>
        <textarea rows={3} className={`${field} mt-1.5 resize-y`} value={live.mustCover.join("\n")} onChange={(e) => onChange({ mustCover: lines(e.target.value) })} />
      </label>
      <label className="block">
        <Label hint="the made-up situation the interviewer sets up">Scenario</Label>
        <textarea rows={4} className={`${field} mt-1.5 resize-y`} value={live.scenario} onChange={(e) => onChange({ scenario: e.target.value })} />
      </label>
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <p className="text-base font-medium">Scored on</p>
          <p className="text-sm text-ink-60">{live.grading.length} {live.grading.length === 1 ? "criterion" : "criteria"} · {total} points</p>
        </div>
        <ol className="mt-2">
          {live.grading.map((g, i) => (
            <CriterionEditor
              key={i}
              n={i + 1}
              item={g}
              onChange={(patch) => setCriterion(i, patch)}
              onRemove={live.grading.length > 1 ? () => onChange({ grading: live.grading.filter((_, j) => j !== i) }) : undefined}
            />
          ))}
        </ol>
        {live.grading.length < 12 && (
          <button type="button" className={`${small} mt-3`} onClick={() => onChange({ grading: [...live.grading, blankCriterion()] })}>+ Add a criterion</button>
        )}
      </div>
    </div>
  );
}

function QuestionsFields({
  questions,
  onChange,
  company,
  about,
  role,
}: {
  questions: QuestionDraft[];
  onChange: (questions: QuestionDraft[]) => void;
  company: string;
  about: string;
  role: string;
}) {
  const [kind, setKind] = useState<string>(QUESTION_CATEGORIES[0].id);
  const [count, setCount] = useState(5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const category = QUESTION_CATEGORIES.find((c) => c.id === kind)!;

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/live-interviews/setup/questions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role, company, about, plan: [{ label: category.label, description: category.description, count }] }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Couldn't write the questions.");
      onChange([...questions, ...(data.questions as QuestionDraft[])].slice(0, 30));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't write the questions.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <ol>
        {questions.map((q, i) => (
          <QuestionEditor
            key={i}
            n={i + 1}
            item={q}
            onChange={(patch) => onChange(questions.map((x, j) => (j === i ? { ...x, ...patch } : x)))}
            onRemove={() => onChange(questions.filter((_, j) => j !== i))}
          />
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <button type="button" className={small} disabled={questions.length >= 30} onClick={() => onChange([...questions, blankQuestion()])}>+ Write a question</button>
        <span className="text-sm text-ink-40">or write</span>
        <Select variant="sm" value={String(count)} onChange={(e) => setCount(Number(e.target.value))} aria-label="How many questions to write">
          {[1, 3, 5, 10].map((n) => <option key={n} value={n}>{n}</option>)}
        </Select>
        <Select variant="sm" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind of question">
          {QUESTION_CATEGORIES.filter((c) => c.id !== "custom").map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </Select>
        <button type="button" className={small} disabled={busy || questions.length >= 30} onClick={generate}>{busy ? "Writing…" : "Write them"}</button>
      </div>
      <p className="mt-2 text-xs text-ink-40">{category.description} Written for the {role} role and {company}.</p>
      {error && <p role="alert" className="mt-2 text-sm text-rose-600">{error}</p>}
    </div>
  );
}

/** The library: simulations and codebase fixes to add, filterable by type. */
function LibraryPicker({ catalog, onAdd, onClose }: { catalog: CatalogItem[]; onAdd: (item: CatalogItem) => void; onClose: () => void }) {
  const [type, setType] = useState<"all" | CatalogItem["type"]>("all");
  const items = catalog.filter((item) => type === "all" || item.type === type);
  return (
    <div className="mt-4 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5">
          {(["all", "simulation", "codebase"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={`rounded-full px-3.5 py-1.5 text-sm transition ${type === t ? "bg-ink text-white" : "text-ink-60 hover:text-ink"}`}
            >
              {t === "all" ? "All" : t === "simulation" ? "Simulations" : "Codebase fixes"}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} className="text-sm text-ink-60 hover:text-ink">Close</button>
      </div>
      <ul className="mt-3 max-h-[28rem] overflow-y-auto">
        {items.map((item) => (
          <li key={item.id} className="flex items-start gap-4 border-b border-line py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{item.title}</p>
              <p className="text-xs text-ink-40">{TYPE_LABEL[item.type]} · {item.group} · {DIFFICULTY_LABEL[item.difficulty]} · {item.minutes} min</p>
              <p className="mt-0.5 text-sm text-ink-60">{item.summary}</p>
            </div>
            <button type="button" className={small} onClick={() => onAdd(item)}>Add</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The interview editor: name, parts (add, remove, edit), questions and live criteria. */
export function KitEditor({ kitId, title: initialTitle, company, about, stages, catalog, bounds }: Props) {
  const [title, setTitle] = useState(initialTitle);
  const [parts, setParts] = useState<Part[]>(() => stages.map((s) => ({ ...s, key: s.refId })));
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const total = parts.reduce((sum, p) => sum + (Number(p.minutes) || 0), 0);
  const role = useMemo(() => {
    const livePart = parts.find((p) => p.type === "live") as (Part & { live?: LiveDraft }) | undefined;
    return livePart?.live?.role || initialTitle.replace(/^.*?:\s*/, "").replace(/\s*interview$/i, "") || "this role";
  }, [parts, initialTitle]);
  const hasLive = parts.some((p) => p.type === "live");

  const update = (k: string, patch: Partial<Part>) => {
    setState("idle");
    setParts((all) => all.map((p) => (p.key === k ? ({ ...p, ...patch } as Part) : p)));
  };
  const remove = (k: string) => {
    setState("idle");
    setParts((all) => all.filter((p) => p.key !== k));
  };
  const addPart = (part: Part) => {
    setState("idle");
    setParts((all) => [...all, part]);
    setOpen(part.type === "questions" || part.type === "live" ? part.key : null);
  };

  function payload() {
    return {
      title,
      stages: parts.map((p) => {
        if (p.add === "catalog") return { add: "catalog", id: p.item.id, minutes: p.minutes };
        if (p.add === "questions") return { add: "questions", title: p.title, minutes: p.minutes, questions: p.questions };
        if (p.add === "live") return { add: "live", title: p.title, minutes: p.minutes, role: p.live.role, scenario: p.live.scenario, mustCover: p.live.mustCover, grading: p.live.grading, camera: p.live.camera, difficulty: "medium" };
        return {
          refId: p.refId,
          title: p.title,
          minutes: p.minutes,
          ...(p.type === "questions" ? { questions: p.questions } : {}),
          ...(p.type === "live" && p.live ? { camera: p.live.camera, live: p.live } : {}),
        };
      }),
    };
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setState("saving");
    setError(null);
    try {
      const response = await fetch(`/api/kits/manage/${encodeURIComponent(kitId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload()),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Couldn't save the interview.");
      setTitle(data.title);
      setParts((data.stages as EditorStage[]).map((s) => ({ ...s, key: s.refId })));
      setOpen(null);
      setState("saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the interview.");
      setState("idle");
    }
  }

  return (
    <form onSubmit={save} className="mt-10">
      <label className="block max-w-xl">
        <Label>Name candidates see</Label>
        <input className={`${field} mt-2`} value={title} onChange={(e) => { setState("idle"); setTitle(e.target.value); }} required minLength={3} maxLength={120} />
      </label>

      <div className="mt-12 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-2xl font-medium tracking-[-0.02em]">Interviews in this link</h2>
        <p className="text-sm text-ink-60"><span className="font-medium text-ink">{total} min</span> in all, the clock candidates get</p>
      </div>

      <ol className="mt-5 border-t border-line">
        {parts.map((p, i) => {
          const editable = p.type === "questions" || p.type === "live";
          const isOpen = open === p.key;
          const questions = p.type === "questions" ? ((p as { questions?: QuestionDraft[] }).questions ?? []) : [];
          const live = p.type === "live" ? (p as { live?: LiveDraft }).live : undefined;
          return (
            <li key={p.key} className="border-b border-line py-7">
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-8">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] tracking-[0.16em] text-ink-40 uppercase">
                    {String(i + 1).padStart(2, "0")} · {TYPE_LABEL[p.type]} · {DIFFICULTY_LABEL[p.difficulty]}
                    {p.add && <span className="ml-2 rounded-full bg-signal/10 px-2 py-0.5 text-signal normal-case tracking-normal">New</span>}
                  </p>
                  <input
                    className={`${field} mt-3 text-base font-medium`}
                    value={p.title}
                    onChange={(e) => update(p.key, { title: e.target.value })}
                    required
                    minLength={3}
                    maxLength={120}
                    aria-label={`Part ${i + 1} title`}
                  />
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="block">
                    <Label>Time limit</Label>
                    <span className="mt-1.5 flex items-center gap-2">
                      <input
                        type="number"
                        inputMode="numeric"
                        className={`${field} w-24`}
                        min={p.bounds.min}
                        max={p.bounds.max}
                        value={p.minutes}
                        onChange={(e) => update(p.key, { minutes: Number(e.target.value) })}
                        required
                      />
                      <span className="text-sm text-ink-60">min</span>
                    </span>
                  </label>
                  {editable && (
                    <button type="button" className={small} onClick={() => setOpen(isOpen ? null : p.key)} aria-expanded={isOpen}>
                      {isOpen ? "Close" : p.type === "questions" ? `Edit questions (${questions.length})` : "Edit interview"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="px-2 py-2 text-sm text-ink-40 hover:text-rose-600"
                    onClick={() => {
                      if (!p.add && !window.confirm(`Remove "${p.title}" from this interview? Candidates who haven't started won't see it.`)) return;
                      remove(p.key);
                    }}
                  >
                    Remove
                  </button>
                </div>
              </div>

              {!isOpen && (
                <p className="mt-3 text-sm text-ink-60">
                  {p.type === "questions"
                    ? `${questions.length} questions`
                    : p.type === "live" && live
                      ? `${live.role} · ${live.grading.length} criteria, ${live.grading.reduce((s, g) => s + g.points, 0)} points · ${CAMERA_LABEL[live.camera]}`
                      : p.add === "catalog"
                        ? p.item.summary
                        : (p as EditorStage).summary}
                </p>
              )}

              {isOpen && p.type === "questions" && (
                <div className="mt-5">
                  <QuestionsFields questions={questions} onChange={(next) => update(p.key, { questions: next } as Partial<Part>)} company={company} about={about} role={role} />
                </div>
              )}
              {isOpen && p.type === "live" && live && (
                <div className="mt-6">
                  <LiveFields live={live} onChange={(patch) => update(p.key, { live: { ...live, ...patch } } as Partial<Part>)} />
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {/* Add a part */}
      <section className="mt-10">
        <h2 className="text-xl font-medium tracking-[-0.02em]">Add an interview</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={small} onClick={() => setAdding((v) => !v)}>
            {TYPE_GUIDE.simulation.title} or {TYPE_GUIDE.codebase.title.toLowerCase()}
          </button>
          <button
            type="button"
            className={small}
            onClick={() =>
              addPart({ key: key(), add: "questions", type: "questions", title: "Multiple-choice test", minutes: 10, difficulty: "easy", questions: [blankQuestion()], bounds: bounds.questions })
            }
          >
            Multiple-choice test
          </button>
          {!hasLive && (
            <button
              type="button"
              className={small}
              onClick={() =>
                addPart({
                  key: key(),
                  add: "live",
                  type: "live",
                  title: `${role} interview`,
                  minutes: 20,
                  difficulty: "medium",
                  live: { role, scenario: "", mustCover: [], camera: "required", grading: [blankCriterion()] },
                  bounds: bounds.live,
                })
              }
            >
              Live interview
            </button>
          )}
        </div>
        {adding && (
          <LibraryPicker
            catalog={catalog}
            onClose={() => setAdding(false)}
            onAdd={(item) => {
              addPart({ key: key(), add: "catalog", item, title: item.title, minutes: item.minutes, type: item.type, difficulty: item.difficulty, bounds: bounds[item.type] });
              setAdding(false);
            }}
          />
        )}
      </section>

      <div className="sticky bottom-0 -mx-1 mt-10 flex flex-wrap items-center gap-4 border-t border-line bg-paper/95 px-1 py-4 backdrop-blur">
        <button
          type="submit"
          disabled={state === "saving"}
          className={`inline-flex items-center gap-1.5 rounded-full px-6 py-3 text-sm font-medium text-white transition disabled:opacity-60 ${state === "saved" ? "bg-signal" : "bg-ink hover:bg-ink/85"}`}
        >
          {state === "saving" ? "Saving…" : state === "saved" ? "Saved ✓" : "Save changes"}
        </button>
        <p className="text-sm text-ink-40">Applies to candidates who start after you save. Calls already under way are scored on the criteria they began with.</p>
        {error && <p role="alert" className="w-full text-sm text-rose-600">{error}</p>}
      </div>
    </form>
  );
}
