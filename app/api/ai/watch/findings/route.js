// GET /api/ai/watch/findings — the Watch list (lib/ai/watch/findings.js).
//   ?status=active|open|seen|dismissed|resolved &rule= &severity= &dateFrom= &dateTo= &search= &page=
//   → { rows, total, page, pageSize, can: { decide } }
// Right ai.watch.view, features ai.assistant + ai.watch.
import { NextResponse } from "next/server";
import { aiRoute } from "@/lib/ai/route";
import { AI_PERMS } from "@/lib/ai/catalog";
import { listFindings } from "@/lib/ai/watch/findings";
import { can } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";
const PAGE = 50;

export const GET = aiRoute(
  AI_PERMS.watchView,
  async (req, { session }) => {
    const sp = new URL(req.url).searchParams;
    const page = Math.max(1, Number(sp.get("page")) || 1);
    const f = Object.fromEntries(["status", "rule", "severity", "dateFrom", "dateTo", "search"].map((k) => [k, sp.get(k) || ""]));
    const { rows, total } = await listFindings(f, { take: PAGE, skip: (page - 1) * PAGE });
    return NextResponse.json({ rows, total, page, pageSize: PAGE, can: { decide: await can(session, AI_PERMS.watchDecide) } });
  },
  { features: ["ai.watch"] },
);
