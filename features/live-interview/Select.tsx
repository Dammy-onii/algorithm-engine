import type { SelectHTMLAttributes } from "react";

/**
 * A native select styled like the site's inputs: no browser arrow, our own chevron
 * with room around it. `variant="sm"` is the pill used for inline settings.
 */
export function Select({ className = "", variant = "md", ...props }: SelectHTMLAttributes<HTMLSelectElement> & { variant?: "md" | "sm" }) {
  const box =
    variant === "sm"
      ? "rounded-full py-1.5 pr-8 pl-3.5 text-sm"
      : "w-full rounded-xl py-3 pr-11 pl-4 text-sm";
  return (
    <div className={`relative ${variant === "sm" ? "inline-block" : "block"}`}>
      <select
        {...props}
        className={`cursor-pointer appearance-none border border-line bg-paper outline-none transition hover:border-ink/30 focus:border-ink/40 disabled:opacity-60 ${box} ${className}`}
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink-40 ${variant === "sm" ? "right-3 h-3 w-3" : "right-4 h-3.5 w-3.5"}`}
      >
        <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}
