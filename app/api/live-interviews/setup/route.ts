import { ServiceError } from "@/lib/assessment/server/service";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";
import { analyzeCompany, SetupFailedError, SetupNotConfiguredError, type SetupSource } from "@/lib/live-interview/setup/analyze";
import { interviewCatalog } from "@/lib/live-interview/setup/catalog";
import { readCompanyWebsite } from "@/lib/live-interview/setup/website";

export const maxDuration = 120;

const MAX_PDF_BYTES = 10 * 1024 * 1024;

/**
 * Quick setup: read a company website or PDF with Claude Haiku and return a company
 * profile, recommended interviews from the catalog, and a drafted live interview for one
 * role. Form fields: `role`, plus `url` or `file` (a PDF).
 */
export async function POST(request: Request) {
  try {
    if (!liveInterviewsEnabled()) throw new ServiceError("not_found", "Not found.");
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new ServiceError("invalid", "Send a website address or a PDF.");
    }
    const file = form.get("file");
    const url = String(form.get("url") ?? "").trim();
    const role = String(form.get("role") ?? "").trim().slice(0, 120);
    if (role.length < 2) throw new ServiceError("invalid", "Choose the role you're hiring for.");

    let source: SetupSource;
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_PDF_BYTES) throw new ServiceError("invalid", "That PDF is over 10 MB. Try a smaller one.");
      const bytes = Buffer.from(await file.arrayBuffer());
      if (bytes.subarray(0, 5).toString() !== "%PDF-") throw new ServiceError("invalid", "That file isn't a PDF.");
      source = { kind: "pdf", base64: bytes.toString("base64"), filename: file.name || "company.pdf" };
    } else if (url) {
      source = { kind: "website", pages: await readCompanyWebsite(url) };
    } else {
      throw new ServiceError("invalid", "Add your company website or upload a PDF.");
    }

    const result = await analyzeCompany(source, role);
    return Response.json({
      ...result,
      catalog: interviewCatalog(),
      source: source.kind === "website" ? { kind: "website", pages: source.pages.map((p) => p.url) } : { kind: "pdf", filename: source.filename },
    });
  } catch (error) {
    if (error instanceof ServiceError) return Response.json({ error: error.message, code: error.code }, { status: error.status });
    if (error instanceof SetupFailedError) return Response.json({ error: error.message }, { status: 502 });
    console.error("[live-interview setup]", error);
    if (error instanceof SetupNotConfiguredError) {
      return Response.json({ error: "Interview setup isn't available right now.", code: "not_configured" }, { status: 503 });
    }
    return Response.json({ error: "Something went wrong reading the company." }, { status: 500 });
  }
}
