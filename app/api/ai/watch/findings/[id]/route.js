// PATCH /api/ai/watch/findings/[id] — decide one finding: { status: seen |
// dismissed | resolved | open, note } (dismiss / resolve need a note). Audited
// through lib/prisma.js. Right ai.watch.decide, features ai.assistant + ai.watch.
import { NextResponse } from "next/server";
import { aiRoute, idParam, jsonBody } from "@/lib/ai/route";
import { AI_PERMS } from "@/lib/ai/catalog";
import { decideFinding } from "@/lib/ai/watch/findings";

export const dynamic = "force-dynamic";

export const PATCH = aiRoute(
  AI_PERMS.watchDecide,
  async (req, { session, params }) => {
    const id = idParam((await params).id);
    const body = await jsonBody(req);
    const row = await decideFinding(id, { status: String(body.status || ""), note: body.note }, session);
    return NextResponse.json({ row: { id: row.id, status: row.status, decided_at: row.decided_at, note: row.note } });
  },
  { features: ["ai.watch"] },
);
