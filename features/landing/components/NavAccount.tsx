"use client";

import type { User } from "@supabase/supabase-js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase/browser";

function initials(name: string) {
  const parts = name.trim().split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[1][0] : "")).toUpperCase() || "?";
}

/**
 * The signed-in member's profile icon and menu (name, company, Dashboard, sign out).
 * `inline` shows the same items as a plain list, for the mobile menu.
 */
export function AccountMenu({ user, inline = false }: { user: User; inline?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const name = (user.user_metadata?.full_name as string | undefined) || user.email || "Your account";
  const company = user.user_metadata?.company as string | undefined;

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !menu.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  async function signOut() {
    setOpen(false);
    await supabaseBrowser()?.auth.signOut();
    router.push("/");
    router.refresh();
  }

  const who = (
    <div className="px-3 py-2">
      <p className="truncate text-sm font-medium">{name}</p>
      <p className="truncate text-xs text-ink-40">{company ? `${company} · ` : ""}{user.email}</p>
    </div>
  );
  const item = "block w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-line-soft";

  if (inline) {
    return (
      <div className="rounded-2xl border border-line p-2">
        {who}
        <Link href="/dashboard" className={item}>Dashboard</Link>
        <button type="button" className={`${item} text-ink-60`} onClick={signOut}>Sign out</button>
      </div>
    );
  }

  return (
    <div className="relative" ref={menu}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Your account"
        className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-white text-sm font-medium transition hover:border-ink/40"
      >
        {initials(name)}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-2 w-64 rounded-2xl border border-line bg-paper p-2 shadow-lg">
          {who}
          <div className="my-1 h-px bg-line" />
          <Link role="menuitem" href="/dashboard" className={item} onClick={() => setOpen(false)}>Dashboard</Link>
          <Link role="menuitem" href="/live/setup" className={item} onClick={() => setOpen(false)}>Set up an interview</Link>
          <button role="menuitem" type="button" className={`${item} text-ink-60`} onClick={signOut}>Sign out</button>
        </div>
      )}
    </div>
  );
}
