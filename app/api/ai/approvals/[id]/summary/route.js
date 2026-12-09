// POST /api/ai/approvals/[id]/summary — "Summarise": the AI writes two lines
// from the facts box (lib/ai/approvalContext.js), every figure checked against
// those facts (lib/ai/write.js, route "summary", the person's budget). No key /
// budget used up → 503 with the reason; the facts box stays as it is.
// Right ai.chat; features ai.assistant + ai.approvalSummary.
import { NextResponse } from "next/server";
import { aiRoute } from "@/lib/ai/route";
import { AI_PERMS, AI_PHASE2_FEATURES, SUMMARY_ROUTE } from "@/lib/ai/catalog";
import { approvalContext } from "@/lib/ai/approvalContext";
import { toolCtx } from "@/lib/ai/requestCtx";
import { mask, ToolError } from "@/lib/ai/tools/shared";
import { aiWrite } from "@/lib/ai/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const POST = aiRoute(
  AI_PERMS.chat,
  async (req, { session, params }) => {
    const id = String((await params).id || "");
    if (!/^(so-\d+|\d+)$/i.test(id)) return NextResponse.json({ error: "A valid approval id is required." }, { status: 400 });
    const ctx = await toolCtx(req, session);
    let facts;
    try {
      facts = mask(await approvalContext(ctx, id), ctx.settings.maskFields);
    } catch (error) {
      if (error instanceof ToolError) return NextResponse.json({ error: error.message }, { status: error.status === 403 ? 403 : 400 });
      throw error;
    }
    if (!facts.supported) return NextResponse.json({ error: "There are no figures to summarise for this request." }, { status: 400 });
    const r = await aiWrite({
      route: SUMMARY_ROUTE,
      subject: session,
      task: "Summarise for the approver, in exactly two short lines, what these facts say about this request: first the position of the party (or employee), then how this request compares with their usual. No advice to approve or reject.",
      facts,
      maxWords: 60,
      title: "Approval summaries",
      signal: req.signal,
    });
    if (!r.text) return NextResponse.json({ error: `The AI could not write a summary: ${r.skipped}`, skipped: true }, { status: 503 });
    return NextResponse.json({ text: r.text, verified: r.verified, unverified: r.unverified, model: r.model });
  },
  { features: [AI_PHASE2_FEATURES.approvalSummary] },
);
