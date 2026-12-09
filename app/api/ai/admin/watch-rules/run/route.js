// POST /api/ai/admin/watch-rules/run — "Run now" on Admin → AI → Watch rules:
// one pass of the active rules (or body.ids) at once, as the system job the
// cron runs (lib/ai/watch/run.js). Right ai.manage, features ai.assistant + ai.watch.
import { NextResponse } from "next/server";
import { aiRoute, jsonBody } from "@/lib/ai/route";
import { AI_PERMS } from "@/lib/ai/catalog";
import { runWatchRules } from "@/lib/ai/watch/run";
import { runAsSystem } from "@/lib/audit/context";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const POST = aiRoute(
  AI_PERMS.manage,
  async (req) => {
    const body = await jsonBody(req);
    const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : null;
    const result = await runAsSystem("AI watch rules (run now)", () => runWatchRules({ ruleIds: ids?.length ? ids : null, manual: true }));
    return NextResponse.json(result);
  },
  { features: ["ai.watch"] },
);
