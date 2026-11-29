import type { Metadata } from "next";
import Link from "next/link";

import { KitEditor } from "@/features/account/KitEditor";
import { Nav } from "@/features/landing/components/Nav";
import { Eyebrow } from "@/features/landing/components/primitives";
import { ownedKitOrExit } from "@/lib/account/ownedKit";
import { getLiveInterviewStore } from "@/lib/live-interview/server/store";
import { interviewCatalog } from "@/lib/live-interview/setup/catalog";
import { editorStages, kitBackstory, STAGE_MINUTES } from "@/lib/live-interview/setup/kit";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Edit interview — CTRL", robots: { index: false } };

export default async function EditKitPage({ params }: { params: Promise<{ kitId: string }> }) {
  const { kitId } = await params;
  const kit = await ownedKitOrExit(kitId, `/dashboard/interviews/${kitId}/edit`);
  const live = getLiveInterviewStore();
  const [stages, about] = await Promise.all([editorStages(kit, live), kitBackstory(kit, live)]);
  const gutter = "px-5 sm:px-10 lg:px-16 2xl:px-22";

  return (
    <div className="site-light min-h-screen">
      <Nav />
      <main className={`border-t border-line pt-10 ${gutter}`}>
        <Link href={`/dashboard/interviews/${kit.id}`} className="text-sm text-ink-60 hover:text-ink">← {kit.title}</Link>
        <div className="mt-6">
          <Eyebrow>{kit.company} · edit interview</Eyebrow>
        </div>
        <h1 className="mt-3 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">Edit the interview</h1>
        <p className="mt-2 max-w-2xl text-base text-ink-60">
          Change what candidates take: add or remove parts, rewrite the questions, and set what the live interview is scored on.
        </p>
        <KitEditor
          kitId={kit.id}
          title={kit.title}
          company={kit.company}
          about={about.slice(0, 4000)}
          stages={stages}
          catalog={interviewCatalog()}
          bounds={STAGE_MINUTES}
        />
      </main>
    </div>
  );
}
