// GET    /api/ai/conversations/[id] — one of the person's own chats with its messages
// DELETE /api/ai/conversations/[id] — delete it (messages and feedback go with it)
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { aiRoute, idParam } from "@/lib/ai/route";
import { AI_PERMS } from "@/lib/ai/catalog";

export const dynamic = "force-dynamic";

async function own(params, session) {
  const id = idParam((await params).id);
  const conv = await prisma.aiConversation.findFirst({ where: { id, user_id: session.user.id } });
  if (!conv) throw Object.assign(new Error("Conversation not found."), { status: 404 });
  return conv;
}

export const GET = aiRoute(AI_PERMS.chat, async (req, { params, session }) => {
  const conv = await own(params, session);
  const rows = await prisma.aiMessage.findMany({
    where: { conversation_id: conv.id },
    orderBy: { id: "asc" },
    select: { id: true, role: true, content: true, sources: true, verified: true, error: true, created_at: true, feedback: { where: { user_id: session.user.id }, select: { rating: true } } },
  });
  return NextResponse.json({
    conversation: { id: conv.id, title: conv.title, page: conv.page },
    messages: rows.map((m) => ({
      id: m.id,
      role: m.role,
      text: m.content?.text ?? "",
      unverified: m.content?.unverified ?? [],
      fromCache: m.content?.fromCache ?? null,
      truncated: Boolean(m.content?.truncated),
      sources: m.sources ?? [],
      verified: m.verified,
      error: m.role === "assistant" && m.error ? "The assistant could not answer this one." : null,
      rating: m.feedback?.[0]?.rating ?? 0,
      created_at: m.created_at,
    })),
  });
});

export const DELETE = aiRoute(AI_PERMS.chat, async (req, { params, session }) => {
  const conv = await own(params, session);
  await prisma.aiConversation.delete({ where: { id: conv.id } });
  return NextResponse.json({ ok: true });
});
