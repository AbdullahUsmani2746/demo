// /api/ai/admin/jobs — Admin → AI: when the AI background jobs last ran
// (ai_job_state) and "Send now" for the stock-out warning.
//   GET → { jobs: [{ code, last_run_at, info }], batches (phase 4, lib/ai/batch.js), spentToday (USD) }
//   POST { job: "stockCover" } → sends today's stock-out warning now
// Right ai.manage, feature ai.assistant (+ the job's own feature on POST).
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { aiRoute, jsonBody } from "@/lib/ai/route";
import { AI_PERMS, AI_PHASE2_FEATURES } from "@/lib/ai/catalog";
import { aiFeature, aiFeatureOffText } from "@/lib/ai/features";
import { runStockCoverWarning } from "@/lib/ai/stockCoverJob";
import { runAsSystem } from "@/lib/audit/context";
import { batchList } from "@/lib/ai/batch";
import { spendToday } from "@/lib/ai/dailyCost";
import { getAiSettings } from "@/lib/ai/settings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = aiRoute(AI_PERMS.manage, async () => {
  const rows = await prisma.aiJobState.findMany({ where: { NOT: { code: { startsWith: "batch:" } } }, orderBy: { code: "asc" }, select: { code: true, last_run_at: true, info: true } });
  const settings = await getAiSettings();
  return NextResponse.json({ jobs: rows.map((r) => ({ ...r, info: r.info ?? null })), batches: await batchList(), spentToday: await spendToday(settings.timeZone) });
});

export const POST = aiRoute(AI_PERMS.manage, async (req) => {
  const body = await jsonBody(req);
  if (body.job !== "stockCover") return NextResponse.json({ error: "Unknown job." }, { status: 400 });
  if (!(await aiFeature(AI_PHASE2_FEATURES.stockCover))) return NextResponse.json({ error: aiFeatureOffText(AI_PHASE2_FEATURES.stockCover) }, { status: 403 });
  const r = await runAsSystem("AI stock-out warning (send now)", () => runStockCoverWarning({ force: true }));
  return NextResponse.json(r || { sent: 0 });
});
