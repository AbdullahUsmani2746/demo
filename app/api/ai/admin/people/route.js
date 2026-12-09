// GET /api/ai/admin/people?search=&ids= — logins to pick for a per-person AI
// budget (Admin → AI → Budgets): id, name, email only. Right ai.manage.
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { aiRoute } from "@/lib/ai/route";
import { AI_PERMS } from "@/lib/ai/catalog";

export const dynamic = "force-dynamic";

export const GET = aiRoute(AI_PERMS.manage, async (req) => {
  const sp = new URL(req.url).searchParams;
  const search = (sp.get("search") || "").trim().slice(0, 60);
  const ids = (sp.get("ids") || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 100);
  const where = ids.length
    ? { id: { in: ids } }
    : search
      ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }, { username: { contains: search, mode: "insensitive" } }] }
      : {};
  const rows = await prisma.user.findMany({ where, select: { id: true, name: true, email: true }, orderBy: { name: "asc" }, take: ids.length ? 100 : 20 });
  return NextResponse.json({ people: rows });
});
