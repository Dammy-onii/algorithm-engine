"use client";

import { useState } from "react";

import { Select } from "@/features/live-interview/Select";
import { DIFFICULTY_LABEL, TYPE_LABEL, type Difficulty, type KitStageType } from "@/lib/live-interview/setup/kitTypes";
import type { CameraSetting } from "@/lib/live-interview/types";

export interface EditableStage {
  refId: string;
  type: KitStageType;
  title: string;
  minutes: number;
  camera?: CameraSetting;
  difficulty: Difficulty;
  /** Read-only details: what the part covers. */
  details: string[];
  bounds: { min: number; max: number };
}

const field = "w-full rounded-xl border border-line bg-white px-4 py-3 text-sm outline-none transition focus:border-ink/40";
const CAMERA_LABEL: Record<CameraSetting, string> = {
  required: "Camera required",
  optional: "Camera optional",
  off: "Audio only",
};

/** The interview's settings: the name candidates see, each part's title and time limit, and the live call's camera rule. */
export function KitSettingsForm({ kitId, title: initialTitle, stages: initialStages }: { kitId: string; title: string; stages: EditableStage[] }) {
  const [title, setTitle] = useState(initialTitle);
  const [stages, setStages] = useState(initialStages);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const total = stages.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);

  const edit = (refId: string, patch: Partial<EditableStage>) => {
    setState("idle");
    setStages((all) => all.map((s) => (s.refId === refId ? { ...s, ...patch } : s)));
  };

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setState("saving");
    setError(null);
    try {
      const response = await fetch(`/api/kits/manage/${encodeURIComponent(kitId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, stages: stages.map(({ refId, title, minutes, camera }) => ({ refId, title, minutes, camera })) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Couldn't save the settings.");
      setTitle(data.title);
      setStages((all) =>
        all.map((s) => {
          const saved = (data.stages as { refId: string; title: string; minutes: number; camera?: CameraSetting }[]).find((d) => d.refId === s.refId);
          return saved ? { ...s, title: saved.title, minutes: saved.minutes, camera: saved.camera } : s;
        }),
      );
      setState("saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the settings.");
      setState("idle");
    }
  }

  return (
    <form onSubmit={save} className="mt-10">
      <label className="block max-w-xl">
        <span className="text-sm font-medium">Name candidates see</span>
        <input className={`${field} mt-2`} value={title} onChange={(e) => { setState("idle"); setTitle(e.target.value); }} required minLength={3} maxLength={120} />
      </label>

      <div className="mt-12 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-2xl font-medium tracking-[-0.02em]">Interviews in this link</h2>
        <p className="text-sm text-ink-60">
          <span className="font-medium text-ink">{total} min</span> in all, the clock candidates see
        </p>
      </div>

      <ol className="mt-5 border-t border-line">
        {stages.map((stage, i) => (
          <li key={stage.refId} className="grid gap-5 border-b border-line py-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-10">
            <div className="min-w-0">
              <p className="font-mono text-[11px] tracking-[0.16em] text-ink-40 uppercase">
                {String(i + 1).padStart(2, "0")} · {TYPE_LABEL[stage.type]} · {DIFFICULTY_LABEL[stage.difficulty]}
              </p>
              <label className="mt-3 block">
                <span className="sr-only">Title</span>
                <input
                  className={`${field} text-base font-medium`}
                  value={stage.title}
                  onChange={(e) => edit(stage.refId, { title: e.target.value })}
                  required
                  minLength={3}
                  maxLength={120}
                  aria-label={`Part ${i + 1} title`}
                />
              </label>
              {stage.details.length > 0 && (
                <ul className="mt-4 space-y-1.5 text-sm text-ink-60">
                  {stage.details.map((d) => (
                    <li key={d} className="flex gap-2">
                      <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-ink-40" aria-hidden="true" />
                      {d}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="space-y-4">
              <label className="block">
                <span className="text-sm font-medium">Time limit</span>
                <span className="mt-2 flex items-center gap-3">
                  <input
                    type="number"
                    inputMode="numeric"
                    className={`${field} w-28`}
                    min={stage.bounds.min}
                    max={stage.bounds.max}
                    value={stage.minutes}
                    onChange={(e) => edit(stage.refId, { minutes: Number(e.target.value) })}
                    required
                  />
                  <span className="text-sm text-ink-60">
                    minutes · {stage.bounds.min}–{stage.bounds.max}
                  </span>
                </span>
              </label>
              {stage.type === "live" && (
                <label className="block">
                  <span className="text-sm font-medium">Candidate camera</span>
                  <span className="mt-2 block">
                    <Select value={stage.camera ?? "required"} onChange={(e) => edit(stage.refId, { camera: e.target.value as CameraSetting })}>
                      {(["required", "optional", "off"] as const).map((c) => (
                        <option key={c} value={c}>{CAMERA_LABEL[c]}</option>
                      ))}
                    </Select>
                  </span>
                </label>
              )}
            </div>
          </li>
        ))}
      </ol>

      <div className="sticky bottom-0 -mx-1 mt-8 flex flex-wrap items-center gap-4 bg-paper/95 px-1 py-4 backdrop-blur">
        <button
          type="submit"
          disabled={state === "saving"}
          className={`inline-flex items-center gap-1.5 rounded-full px-6 py-3 text-sm font-medium text-white transition disabled:opacity-60 ${state === "saved" ? "bg-signal" : "bg-ink hover:bg-ink/85"}`}
        >
          {state === "saving" ? "Saving…" : state === "saved" ? "Saved ✓" : "Save changes"}
        </button>
        <p className="text-sm text-ink-40">Changes apply to candidates who start after you save.</p>
        {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
      </div>
    </form>
  );
}
