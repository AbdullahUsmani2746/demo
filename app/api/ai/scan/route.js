// POST /api/ai/scan — a photo / PDF of a vendor bill, customer PO or payment
// slip → a DRAFT of the chosen form (lib/ai/scan.js). multipart/form-data:
//   file      the image / PDF (limits: Admin → AI → Drafts & scans) — read and dropped, never stored
//   form      grn | serviceInvoice | payment | receipt | saleOrder (default by docKind)
//   docKind   vendor_bill | customer_po | payment_slip
//   → { draft } (payload: what was read, what the ERP matched, every check;
//      ui_state: the form's unsaved state "Open as draft" puts in)
// Right ai.scan; features ai.assistant + ai.billScan; a draft of a form also
// needs that form's <type>.create. Nothing is saved to the books.
import { NextResponse } from "next/server";
import { aiRoute } from "@/lib/ai/route";
import { AI_PERMS, AI_PHASE3_FEATURES } from "@/lib/ai/catalog";
import { getAiSettings } from "@/lib/ai/settings";
import { scanToDraft } from "@/lib/ai/scan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = aiRoute(
  AI_PERMS.scan,
  async (req, { session }) => {
    let data;
    try {
      data = await req.formData();
    } catch {
      return NextResponse.json({ error: "Send the file as multipart/form-data (field “file”)." }, { status: 400 });
    }
    const form = data.get("form");
    const draft = await scanToDraft({
      session,
      settings: await getAiSettings(),
      file: data.get("file"),
      form: typeof form === "string" && form ? form : null,
      docKind: String(data.get("docKind") || "vendor_bill"),
      signal: req.signal,
    });
    return NextResponse.json({ draft });
  },
  { features: [AI_PHASE3_FEATURES.billScan] },
);
