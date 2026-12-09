// GET /api/ai/admin/secrets — may API keys be saved on this server (Admin → AI
// → Providers)? → { ready, reason, env } — whether the master key env
// AI_SECRETS_KEY is set and valid; never any key. Right ai.manage.
import { NextResponse } from "next/server";
import { aiRoute } from "@/lib/ai/route";
import { AI_PERMS } from "@/lib/ai/catalog";
import { masterKeyStatus, SECRETS_ENV } from "@/lib/ai/secrets";

export const dynamic = "force-dynamic";

export const GET = aiRoute(AI_PERMS.manage, async () => {
  const { key, reason } = masterKeyStatus();
  return NextResponse.json({ ready: Boolean(key), reason, env: SECRETS_ENV });
});
