"use client";

import { useState, useSyncExternalStore } from "react";

const noop = () => () => {};

/** The kit's candidate link with the site's address in front, and a copy button. */
export function CopyLink({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => "");
  const full = `${origin}${path}`;
  return (
    <span className="flex min-w-0 items-center gap-2 rounded-full border border-line py-1 pr-1 pl-4">
      <code className="min-w-0 flex-1 truncate text-xs text-ink-60">{full}</code>
      <button
        type="button"
        className="shrink-0 rounded-full bg-ink px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-ink/85"
        onClick={() => navigator.clipboard?.writeText(full).then(() => setCopied(true))}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  );
}
