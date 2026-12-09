// POST /api/ai/writing { text, mode } — writing help on a long text field
// (feature ai.writingHelp, lib/ai/writing.js). mode: improve | shorter |
// formal | urdu | english. → { text, verified, unverified, model } — a
// suggestion only; the screen shows it and the person accepts or ignores it.
// No key / budget used up / no answer → 503 with the reason. Right ai.chat.
import { NextResponse } from "next/server";
import { aiRoute, jsonBody } from "@/lib/ai/route";
import { AI_PERMS, AI_PHASE3_FEATURES, NOT_CONNECTED_MESSAGE } from "@/lib/ai/catalog";
import { getAiSettings } from "@/lib/ai/settings";
import { writingHelp } from "@/lib/ai/writing";

export const dynamic = "force-dynamic";

export const POST = aiRoute(
  AI_PERMS.chat,
  async (req, { session }) => {
    const body = await jsonBody(req);
    const settings = await getAiSettings();
    const r = await writingHelp({ session, text: body.text, mode: String(body.mode || ""), maxChars: settings.writing.maxChars });
    if (r.skipped) {
      const notConnected = /no provider key/.test(r.skipped);
      return NextResponse.json({ error: notConnected ? NOT_CONNECTED_MESSAGE : `Writing help is not available right now (${r.skipped}).` }, { status: 503 });
    }
    return NextResponse.json({ text: r.text, verified: r.verified, unverified: r.unverified || [], model: r.model });
  },
  { features: [AI_PHASE3_FEATURES.writingHelp] },
);
