import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { supabaseConfigured, supabasePublishableKey, supabaseUrl } from "@/lib/supabase/config";

/** Keeps the Supabase sign-in session fresh. Access checks happen in pages and routes. */
export async function proxy(request: NextRequest) {
  // If a sign-in's return address isn't in Supabase's Redirect URLs, Supabase sends the
  // person to the Site URL (the home page) with the code. Finish the sign-in anyway.
  if (request.nextUrl.pathname === "/" && request.nextUrl.searchParams.has("code")) {
    const callback = new URL("/auth/callback", request.url);
    callback.searchParams.set("code", request.nextUrl.searchParams.get("code")!);
    return NextResponse.redirect(callback);
  }
  let response = NextResponse.next({ request });
  if (!supabaseConfigured()) return response;

  const supabase = createServerClient(supabaseUrl()!, supabasePublishableKey()!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  // Only pages that care who is signed in.
  matcher: ["/", "/app", "/dashboard/:path*", "/live/setup", "/login", "/welcome", "/auth/:path*", "/api/account/:path*", "/api/live-interviews/kits", "/api/kits/manage/:path*"],
};
