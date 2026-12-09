// GET /api/ai/drafts?status=open|used|discarded|all — the person's own AI
// drafts (lib/ai/drafts/service.js). Answers while feature ai.billScan or
// ai.draftFromChat is on (with ai.assistant); signed in is enough — a person
// only ever sees their own drafts.
import { NextResponse } from "next/server";
import { aiRoute } from "@/lib/ai/route";
import { listDrafts } from "@/lib/ai/drafts/service";
import { draftsFeatureOff } from "@/lib/ai/drafts/access";

export const dynamic = "force-dynamic";

export const GET = aiRoute(null, async (req, { session }) => {
  const off = await draftsFeatureOff();
  if (off) return NextResponse.json({ error: off }, { status: 403 });
  const s = new URL(req.url).searchParams.get("status") || "open";
  return NextResponse.json({ drafts: await listDrafts(session, { status: s === "all" ? null : s }) });
});
