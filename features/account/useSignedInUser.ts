"use client";

import type { User } from "@supabase/supabase-js";
import { useEffect, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase/browser";

/** The signed-in Supabase user in the browser: undefined while checking, null when signed out. */
export function useSignedInUser(): User | null | undefined {
  const [user, setUser] = useState<User | null | undefined>(supabaseBrowser() ? undefined : null);
  useEffect(() => {
    const supabase = supabaseBrowser();
    if (!supabase) return;
    supabase.auth.getUser().then(({ data }) => setUser(data.user ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setUser(session?.user ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  return user;
}
