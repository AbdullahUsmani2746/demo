// GET /api/ai/watch/rules — the watch rules by name, for the Watch list and the
// AI Findings report filters. Right ai.watch.view, features ai.assistant + ai.watch.
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { aiRoute } from "@/lib/ai/route";
import { AI_PERMS } from "@/lib/ai/catalog";

export const dynamic = "force-dynamic";

export const GET = aiRoute(
  AI_PERMS.watchView,
  async () => {
    const rows = await prisma.aiWatchRule.findMany({ orderBy: { label: "asc" }, select: { id: true, code: true, label: true, kind: true, severity: true, is_active: true } });
    return NextResponse.json({ data: rows });
  },
  { features: ["ai.watch"] },
);
