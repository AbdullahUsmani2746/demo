// GET /api/ai/status?page= — what the chat panel needs before the first
// question: is any model connected (an API key set on the server), the
// suggested questions for this page (Settings → aiSettings), and whether the
// person may open Admin → AI / the AI Usage report.
import { NextResponse } from "next/server";
import { aiRoute } from "@/lib/ai/route";
import { AI_PERMS, NOT_CONNECTED_MESSAGE } from "@/lib/ai/catalog";
import { anyModelReady, getRegistry } from "@/lib/ai/registry";
import { suggestionsFor } from "@/lib/ai/settings";
import { can } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

export const GET = aiRoute(AI_PERMS.chat, async (req, { session }) => {
  const page = new URL(req.url).searchParams.get("page") || "";
  const registry = await getRegistry();
  const ready = anyModelReady(registry);
  const [canManage, canUsage] = await Promise.all([can(session, AI_PERMS.manage), can(session, AI_PERMS.usage)]);
  return NextResponse.json({
    ready,
    message: ready ? null : NOT_CONNECTED_MESSAGE,
    suggestions: suggestionsFor(registry.settings, page),
    maxQuestionChars: registry.settings.maxQuestionChars,
    can: { manage: canManage, usage: canUsage },
  });
});
