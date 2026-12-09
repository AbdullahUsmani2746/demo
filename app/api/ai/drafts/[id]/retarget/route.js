// POST /api/ai/drafts/[id]/retarget { form } — the same scanned reading
// prepared as another form (e.g. a bill read as a GRN → a Service Invoice or a
// Payment): the ERP matches and checks again, no second AI call. The old draft
// is marked discarded. Right ai.scan, features ai.assistant + ai.billScan.
import { NextResponse } from "next/server";
import { aiRoute, idParam, jsonBody } from "@/lib/ai/route";
import { AI_PERMS, AI_PHASE3_FEATURES } from "@/lib/ai/catalog";
import { getAiSettings } from "@/lib/ai/settings";
import { getDraft, setDraftStatus } from "@/lib/ai/drafts/service";
import { draftFromExtraction } from "@/lib/ai/scan";
import { DRAFT_FORMS } from "@/lib/ai/drafts/forms";

export const dynamic = "force-dynamic";

export const POST = aiRoute(
  AI_PERMS.scan,
  async (req, { session, params }) => {
    const body = await jsonBody(req);
    const form = String(body.form || "");
    if (!DRAFT_FORMS[form]?.scan.length) return NextResponse.json({ error: `A scan cannot be prepared as “${form}”.` }, { status: 400 });
    const old = await getDraft(session, idParam((await params).id));
    if (old.kind !== "scan" || !old.payload?.extracted) return NextResponse.json({ error: "Only a scanned draft can be prepared as another form." }, { status: 400 });
    const draft = await draftFromExtraction({
      session,
      settings: await getAiSettings(),
      extracted: old.payload.extracted,
      form,
      docKind: old.payload.docKind,
      source: old.source_name ? { name: old.source_name, type: old.source_type, size: old.source_size } : null,
      model: old.payload.model,
    });
    await setDraftStatus(session, old.id, "discarded");
    return NextResponse.json({ draft });
  },
  { features: [AI_PHASE3_FEATURES.billScan] },
);
