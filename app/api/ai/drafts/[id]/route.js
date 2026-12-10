// /api/ai/drafts/[id] — one of the person's own drafts.
//   GET   → { draft } with ui_state (the opener page writes it into the form)
//   PATCH { status: "used" | "discarded" } — the form was saved from it / thrown away
// Same switches as /api/ai/drafts. Nothing here touches the books.
import { NextResponse } from "next/server";
import { aiRoute, idParam, jsonBody } from "@/lib/ai/route";
import { draftView, getDraft, setDraftStatus } from "@/lib/ai/drafts/service";
import { draftsFeatureOff } from "@/lib/ai/drafts/access";

export const dynamic = "force-dynamic";

export const GET = aiRoute(null, async (req, { session, params }) => {
  const off = await draftsFeatureOff();
  if (off) return NextResponse.json({ error: off }, { status: 403 });
  const d = await getDraft(session, idParam((await params).id));
  return NextResponse.json({ draft: draftView(d) });
});

export const PATCH = aiRoute(null, async (req, { session, params }) => {
  const off = await draftsFeatureOff();
  if (off) return NextResponse.json({ error: off }, { status: 403 });
  const body = await jsonBody(req);
  return NextResponse.json({ draft: await setDraftStatus(session, idParam((await params).id), String(body.status || "")) });
});
