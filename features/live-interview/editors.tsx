"use client";

import type { ReactNode } from "react";

import type { QuestionKind } from "@/lib/live-interview/setup/kitTypes";

import { Select } from "./Select";

/** A multiple-choice question being written or edited. */
export interface QuestionDraft {
  category?: string;
  kind: QuestionKind;
  context: string;
  prompt: string;
  options: string[];
  correct: number[];
}

export function Meta({ children }: { children: ReactNode }) {
  return <span className="block font-mono text-[10px] tracking-[0.14em] text-ink-40 uppercase">{children}</span>;
}

/** One question: optional context, the question, its answers (tick the right ones) and its answer type. */
export function QuestionEditor({ n, item, onChange, onRemove }: { n: number; item: QuestionDraft; onChange: (patch: Partial<QuestionDraft>) => void; onRemove: () => void }) {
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


/** 1–20 points, with − and + buttons. */
export function PointsStepper({ value, onChange, label }: { value: number; onChange: (points: number) => void; label: string }) {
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
