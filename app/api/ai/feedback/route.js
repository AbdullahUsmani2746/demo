// POST /api/ai/feedback { messageId, rating: 1 | -1 | 0, comment? } — thumbs on
// one of the person's own answers (0 removes it). Read on the AI Usage report.
import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { aiRoute, jsonBody } from "@/lib/ai/route";
import { AI_PERMS } from "@/lib/ai/catalog";

const Body = z.object({
  messageId: z.number().int().positive(),
  rating: z.union([z.literal(1), z.literal(-1), z.literal(0)]),
  comment: z.string().max(1000).optional().nullable(),
});

export const POST = aiRoute(AI_PERMS.chat, async (req, { session }) => {
  const b = Body.parse(await jsonBody(req));
  const msg = await prisma.aiMessage.findFirst({ where: { id: b.messageId, role: "assistant", user_id: session.user.id }, select: { id: true } });
  if (!msg) return NextResponse.json({ error: "Answer not found." }, { status: 404 });
  const key = { message_id_user_id: { message_id: msg.id, user_id: session.user.id } };
  if (b.rating === 0) {
    await prisma.aiFeedback.deleteMany({ where: { message_id: msg.id, user_id: session.user.id } });
    return NextResponse.json({ ok: true, rating: 0 });
  }
  await prisma.aiFeedback.upsert({
    where: key,
    update: { rating: b.rating, comment: b.comment ?? null },
    create: { message_id: msg.id, user_id: session.user.id, rating: b.rating, comment: b.comment ?? null },
  });
  return NextResponse.json({ ok: true, rating: b.rating });
});
