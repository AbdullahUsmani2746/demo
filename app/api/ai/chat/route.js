// POST /api/ai/chat — ask the AI assistant (lib/ai/chat.js).
//   body { question, conversationId?, page?, pageTitle? }
//   answer: Server-Sent Events
//     meta    { conversationId, route, routeLabel, model, how }
//     text    { delta }                 streamed answer text
//     reset   { reason }                drop the text shown so far (retry / next model)
//     tool    { id, name, status, text } "Running stock report…"
//     sources { sources: [{ type, label, href }] }
//     done    { messageId, conversationId, verified, unverified, model, route, cost, tokens, latencyMs }
//     error   { message, status }
//   body.fresh (optional): true = never the repeat-answer cache (phase 4)
//   body.spokenLanguage (optional): "ur" = asked by voice in Urdu → answer in Urdu
//   done also carries fromCache { at } (answer repeated, no AI call) and truncated
//   body.explain (optional): an Explain context (lib/ai/explain.js) — needs
//   Settings → Features "ai.explain"; the answer starts from the report /
//   dashboard figures the ERP works out for it.
// Right ai.chat, feature ai.assistant (lib/ai/route.js). Read-only: the
// tools call the report / voucher APIs with this person's own cookies.
import { aiRoute, jsonBody } from "@/lib/ai/route";
import { runChat } from "@/lib/ai/chat";
import { NextResponse } from "next/server";
import { AI_PERMS, NOT_CONNECTED_MESSAGE } from "@/lib/ai/catalog";
import { anyModelReady, getRegistry } from "@/lib/ai/registry";
import { ExplainContext } from "@/lib/ai/explain";
import { aiFeature, aiFeatureOffText } from "@/lib/ai/features";
import { AI_PHASE2_FEATURES } from "@/lib/ai/catalog";
import { internalOrigin } from "@/lib/ai/requestCtx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = aiRoute(AI_PERMS.chat, async (req, { session }) => {
  const body = await jsonBody(req);
  let explain = null;
  if (body.explain) {
    if (!(await aiFeature(AI_PHASE2_FEATURES.explain))) return NextResponse.json({ error: aiFeatureOffText(AI_PHASE2_FEATURES.explain) }, { status: 403 });
    explain = ExplainContext.parse(body.explain);
  }
  // No provider key on the server yet → a plain answer, not a stream.
  if (!anyModelReady(await getRegistry())) {
    return NextResponse.json({ error: NOT_CONNECTED_MESSAGE, notConnected: true }, { status: 503 });
  }
  const encoder = new TextEncoder();
  // Tools call this server's own API — one rule for every AI route (lib/ai/requestCtx.js).
  const origin = internalOrigin(req);
  const conversationId = body.conversationId ? Number(body.conversationId) || null : null;

  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const emit = (event, data) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          open = false;
        }
      };
      try {
        await runChat({
          session,
          cookie: req.headers.get("cookie") || "",
          origin,
          question: body.question,
          conversationId,
          page: typeof body.page === "string" ? body.page.slice(0, 300) : null,
          pageTitle: typeof body.pageTitle === "string" ? body.pageTitle.slice(0, 200) : null,
          emit,
          signal: req.signal,
          explain,
          // "Ask again fresh": skip the repeat-answer cache (lib/ai/answerCache.js)
          fresh: body.fresh === true,
          // Asked by voice in Urdu (components/ai/VoiceControls.jsx) → answer in Urdu
          spokenLanguage: body.spokenLanguage === "ur" ? "ur" : null,
        });
      } catch (error) {
        const status = error?.status || 500;
        if (status >= 500 && status !== 502 && status !== 503) console.error("[ai] chat failed:", error);
        emit("error", { message: status >= 500 && status !== 502 && status !== 503 ? "The assistant failed on the server." : error.message, status });
      } finally {
        open = false;
        try {
          controller.close();
        } catch {
          /* already closed by the client */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
});
