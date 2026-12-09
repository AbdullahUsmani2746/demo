// GET /api/ai/conversations — the signed-in person's own chats, newest first.
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { aiRoute } from "@/lib/ai/route";
import { AI_PERMS } from "@/lib/ai/catalog";

export const dynamic = "force-dynamic";

export const GET = aiRoute(AI_PERMS.chat, async (req, { session }) => {
  const rows = await prisma.aiConversation.findMany({
    where: { user_id: session.user.id, archived: false },
    orderBy: { updated_at: "desc" },
    take: 50,
    select: { id: true, title: true, page: true, updated_at: true },
  });
  return NextResponse.json({ conversations: rows });
});
