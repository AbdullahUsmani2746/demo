// POST /api/ai/admin/test-model { id } — one tiny call to check a model row
// works (key, model id, provider address). Without the provider's key it
// answers where to put it (Providers key box, or the env variable), and calls
// nothing. Never returns the provider row or its key. Right ai.manage.
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { aiRoute, idParam, jsonBody } from "@/lib/ai/route";
import { AI_PERMS } from "@/lib/ai/catalog";
import { modelView, providerKeyStatus } from "@/lib/ai/registry";
import { adapterFor, costOf } from "@/lib/ai/providers";

export const dynamic = "force-dynamic";

export const POST = aiRoute(AI_PERMS.manage, async (req) => {
  const id = idParam((await jsonBody(req)).id);
  const row = await prisma.aiModel.findUnique({ where: { id }, include: { provider: true } });
  if (!row) return NextResponse.json({ error: "No such model." }, { status: 404 });
  const status = providerKeyStatus(row.provider);
  if (!status.ready) {
    return NextResponse.json({
      ok: false,
      message:
        `Not tested: ${row.provider.name} — ${status.reason}. Save the key on Admin → AI → Providers` +
        (row.provider.key_source !== "database" && row.provider.api_key_env ? `, or add ${row.provider.api_key_env}=<your key> to the server environment (.env / .env.production) and restart the app.` : "."),
    });
  }
  const model = modelView(row);
  const started = Date.now();
  try {
    const res = await adapterFor(row.provider).chat({
      model,
      system: "You are a connection test. Reply with the single word OK.",
      messages: [{ role: "user", content: "Connection test: reply OK." }],
      maxTokens: 256,
    });
    return NextResponse.json({
      ok: true,
      message: `${row.label} answered in ${Date.now() - started} ms.`,
      reply: String(res.text || "").slice(0, 200),
      stopReason: res.stopReason,
      usage: res.usage,
      cost: costOf(model, res.usage),
    });
  } catch (error) {
    return NextResponse.json({ ok: false, message: `${row.label} failed: ${error?.message || error}` });
  }
});
