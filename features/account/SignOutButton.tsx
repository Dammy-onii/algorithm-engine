"use client";

import { useRouter } from "next/navigation";

import { supabaseBrowser } from "@/lib/supabase/browser";

export function SignOutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      className="text-sm text-ink-60 hover:text-ink hover:underline dark:text-zinc-400"
      onClick={async () => {
        await supabaseBrowser()?.auth.signOut();
        router.push("/login?company=1");
        router.refresh();
      }}
    >
      Sign out
    </button>
  );
}
