"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { useSignedInUser } from "@/features/account/useSignedInUser";

import { AccountMenu } from "./NavAccount";

export type NavLink = { label: string; href: string };

const LINKS: NavLink[] = [
  { label: "For companies", href: "/" },
  { label: "For education", href: "/education" },
  { label: "Problems", href: "/app" },
];

const primary =
  "inline-flex items-center justify-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-white shadow-md ring-4 ring-ink/10 transition hover:-translate-y-0.5 hover:bg-ink/85";
const ghost = "inline-flex items-center justify-center rounded-full border border-line px-5 py-2.5 text-sm font-medium transition hover:border-ink/40 hover:bg-white";

/**
 * Site navigation, identical on every public page. The main action is setting up an
 * interview; signed out it offers log in and sign up, signed in the dashboard and a
 * profile menu. On small screens everything folds into a menu.
 */
export function Nav() {
  const pathname = usePathname();
  const user = useSignedInUser();
  const [open, setOpen] = useState(false);
  // Signed in, /app leads to the dashboard, which is in the profile menu.
  const links = user ? LINKS.filter((l) => l.href !== "/app") : LINKS;
  const active = (href: string) => (href === "/" ? pathname === "/" : pathname?.startsWith(href));

  return (
    <header className="sticky top-0 z-50 bg-paper/80 backdrop-blur-md">
      <div className="flex items-center justify-between gap-6 px-5 py-4 sm:px-10 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:px-16 2xl:px-22">
        <Link href="/" className="justify-self-start font-mono text-[24px] leading-none font-medium tracking-[-0.06em]" aria-label="CTRL home">
          ctrl
        </Link>

        <nav className="hidden items-center gap-7 lg:flex" aria-label="Main">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active(link.href) ? "page" : undefined}
              className={`text-sm transition hover:text-ink ${active(link.href) ? "text-ink" : "text-ink-60"}`}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-3 justify-self-end lg:flex">
          {/* Hold the space while the session is checked, so the bar doesn't jump. */}
          {user === undefined ? (
            <span className="w-36" aria-hidden="true" />
          ) : user ? null : (
            <>
              <Link href="/login" className="px-2 text-sm font-medium text-ink-60 transition hover:text-ink">Log in</Link>
              <Link href="/login?mode=signup" className={ghost}>Sign up</Link>
            </>
          )}
          <Link href="/live/setup" className={primary}>
            Set up an interview <span aria-hidden="true">→</span>
          </Link>
          {user && <AccountMenu user={user} />}
        </div>

        <button
          type="button"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-line lg:hidden"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden="true">
            {open ? (
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            ) : (
              <path d="M3 6h14M3 10h14M3 14h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            )}
          </svg>
        </button>
      </div>

      {open && (
        <div className="border-t border-line bg-paper px-5 pt-3 pb-6 sm:px-10 lg:hidden">
          <nav className="flex flex-col" aria-label="Main">
            {links.map((link) => (
              <Link key={link.href} href={link.href} onClick={() => setOpen(false)} className="border-b border-line py-3 text-base">
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="mt-5 flex flex-col gap-2.5">
            <Link href="/live/setup" onClick={() => setOpen(false)} className={primary}>
              Set up an interview <span aria-hidden="true">→</span>
            </Link>
            {user ? (
              <AccountMenu user={user} inline />
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <Link href="/login" onClick={() => setOpen(false)} className={ghost}>Log in</Link>
                <Link href="/login?mode=signup" onClick={() => setOpen(false)} className={ghost}>Sign up</Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
