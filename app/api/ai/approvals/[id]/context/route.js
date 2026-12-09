// GET /api/ai/approvals/[id]/context — the facts box of one approval request
// (lib/ai/approvalContext.js), worked out by the ERP — no AI, no key needed.
// Anyone who may open the request on Approvals (checked through the Approvals
// API as this person); feature ai.assistant + ai.approvalSummary.
import { NextResponse } from "next/server";
import { aiRoute } from "@/lib/ai/route";
import { AI_PHASE2_FEATURES } from "@/lib/ai/catalog";
import { approvalContext } from "@/lib/ai/approvalContext";
import { toolCtx } from "@/lib/ai/requestCtx";
import { mask, ToolError } from "@/lib/ai/tools/shared";

export const dynamic = "force-dynamic";

export const GET = aiRoute(
  null,
  async (req, { session, params }) => {
    const id = String((await params).id || "");
    if (!/^(so-\d+|\d+)$/i.test(id)) return NextResponse.json({ error: "A valid approval id is required." }, { status: 400 });
    const ctx = await toolCtx(req, session);
    try {
      return NextResponse.json(mask(await approvalContext(ctx, id), ctx.settings.maskFields));
    } catch (error) {
      if (error instanceof ToolError) return NextResponse.json({ error: error.message }, { status: error.status === 403 ? 403 : error.status === 404 ? 404 : 400 });
      throw error;
    }
  },
  { features: [AI_PHASE2_FEATURES.approvalSummary] },
);
