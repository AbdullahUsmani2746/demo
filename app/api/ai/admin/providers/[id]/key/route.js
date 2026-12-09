// PUT /api/ai/admin/providers/[id]/key — set or remove a provider's API key
// from the screen (Admin → AI → Providers): no .env edit, no restart.
//   { key: "<api key>" }   trimmed, sanity-checked, encrypted (AES-256-GCM,
//                           lib/ai/secrets.js, master key env AI_SECRETS_KEY)
//                           → api_key_enc, api_key_last4, set at / by
//   { remove: true }        clears them (the env variable, if any, still works
//                           unless the provider's key source is "database")
// Answers only { ok, key_saved, api_key_last4, api_key_set_at, ready, source,
// reason } — never the key or the encrypted value. Audited through
// lib/prisma.js with api_key_enc as "[redacted]" (AUDIT_REDACTED_FIELDS).
// No AI_SECRETS_KEY on the server → saving is refused (503) with that reason.
// Right ai.manage, feature ai.assistant.
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { aiRoute, idParam, jsonBody } from "@/lib/ai/route";
import { AI_PERMS } from "@/lib/ai/catalog";
import { clearRegistry, forgetProviderKey, providerKeyStatus } from "@/lib/ai/registry";
import { cleanApiKey, encryptSecret, lastFour, SecretsError } from "@/lib/ai/secrets";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SELECT = { id: true, name: true, api_key_env: true, key_source: true, api_key_enc: true, api_key_last4: true, api_key_set_at: true };

export const PUT = aiRoute(AI_PERMS.manage, async (req, { session, params }) => {
  const id = idParam((await params).id);
  const body = await jsonBody(req);
  const found = await prisma.aiProvider.findUnique({ where: { id }, select: { id: true } });
  if (!found) return NextResponse.json({ error: "No such provider." }, { status: 404 });

  let data;
  if (body.remove === true) {
    data = { api_key_enc: null, api_key_last4: null, api_key_set_at: null, api_key_set_by: null };
  } else {
    try {
      const key = cleanApiKey(body.key);
      data = { api_key_enc: encryptSecret(key), api_key_last4: lastFour(key), api_key_set_at: new Date(), api_key_set_by: String(session.user.id) };
    } catch (error) {
      if (error instanceof SecretsError) return NextResponse.json({ error: error.message }, { status: error.status });
      // Anything else: a plain message — never the error text (it could quote the input).
      return NextResponse.json({ error: "The key could not be saved." }, { status: 500 });
    }
  }
  const row = await prisma.aiProvider.update({ where: { id }, data, select: SELECT });
  forgetProviderKey(id);
  clearRegistry();
  const st = providerKeyStatus(row);
  return NextResponse.json({
    ok: true,
    key_saved: Boolean(row.api_key_enc),
    api_key_last4: row.api_key_last4,
    api_key_set_at: row.api_key_set_at,
    ready: st.ready,
    source: st.source,
    reason: st.reason,
  });
});
