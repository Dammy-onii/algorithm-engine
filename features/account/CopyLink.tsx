"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

const noop = () => () => {};

/** Copy text; falls back to a hidden textarea where the clipboard API is blocked. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

/** Copies `text`, then shows "Copied ✓" in the brand colour for a couple of seconds. */
export function CopyButton({ text, size = "md", label = "Copy link" }: { text: string; size?: "sm" | "md"; label?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  const sizing = size === "sm" ? "px-3.5 py-1.5 text-xs" : "px-6 py-3 text-sm";
  return (
    <button
      type="button"
      aria-live="polite"
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-medium text-white transition ${sizing} ${
        copied ? "bg-signal" : "bg-ink hover:bg-ink/85"
      }`}
      onClick={() => void copyText(text).then((ok) => ok && setCopied(true))}
    >
      {copied ? (
        <>
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="m3.5 8.5 3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Copied
        </>
      ) : (
        label
      )}
    </button>
  );
}

/** The kit's candidate link with the site's address in front, and a copy button. */
export function CopyLink({ path }: { path: string }) {
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => "");
  const full = `${origin}${path}`;
  return (
    <span className="flex min-w-0 items-center gap-2 rounded-full border border-line py-1 pr-1 pl-4">
      <code className="min-w-0 flex-1 truncate text-xs text-ink-60">{full}</code>
      <CopyButton text={full} size="sm" label="Copy" />
    </span>
  );
}
