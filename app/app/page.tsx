import { redirect } from "next/navigation";

import { WorldCataloguePage } from "@/features/engine/catalogue/pages/WorldCataloguePage";
import { getCurrentUser } from "@/lib/supabase/server";

/** The world-picker / catalogue behind `/app`. Signed-in hiring teams go to their dashboard instead. */
export default async function AppHomePage() {
  if (await getCurrentUser()) redirect("/dashboard");
  return <WorldCataloguePage />;
}
