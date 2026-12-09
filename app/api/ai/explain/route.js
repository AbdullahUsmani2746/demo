// POST /api/ai/explain — the facts behind an Explain button (lib/ai/explain.js),
// worked out by the ERP as the person — no AI, no key needed.
//   body { context: { kind: "report", report, title?, filters?, row? }
//                 | { kind: "bi", dashboardId, questionId, period, name?, field?, filters? } }
//   → { kind, question, facts, links, markdown }
// Right ai.chat; features ai.assistant + ai.explain (lib/ai/route.js).
import { NextResponse } from "next/server";
import { aiRoute, jsonBody } from "@/lib/ai/route";
import { AI_PERMS, AI_PHASE2_FEATURES } from "@/lib/ai/catalog";
import { explainFacts } from "@/lib/ai/explain";
import { toolCtx } from "@/lib/ai/requestCtx";
import { ToolError } from "@/lib/ai/tools/shared";

export const dynamic = "force-dynamic";

export const POST = aiRoute(
  AI_PERMS.chat,
  async (req, { session }) => {
    const body = await jsonBody(req);
    try {
      return NextResponse.json(await explainFacts(await toolCtx(req, session), body.context));
    } catch (error) {
      if (error instanceof ToolError) return NextResponse.json({ error: error.message }, { status: error.status === 403 ? 403 : 400 });
      throw error;
    }
  },
  { features: [AI_PHASE2_FEATURES.explain] },
);
