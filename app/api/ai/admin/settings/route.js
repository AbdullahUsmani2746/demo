// /api/ai/admin/settings — Admin → AI → Settings (Settings key "aiSettings",
// lib/ai/settings.js). GET → { values, defaults }; PUT { values } → saved
// (every value checked, audited through lib/prisma.js). Right ai.manage.
import { NextResponse } from "next/server";
import { aiRoute, jsonBody } from "@/lib/ai/route";
import { AI_PERMS } from "@/lib/ai/catalog";
import { AI_SETTINGS_DEFAULTS, getAiSettings, saveAiSettings } from "@/lib/ai/settings";
import { clearRegistry } from "@/lib/ai/registry";

export const dynamic = "force-dynamic";

export const GET = aiRoute(AI_PERMS.manage, async () => {
  return NextResponse.json({ values: await getAiSettings({ fresh: true }), defaults: AI_SETTINGS_DEFAULTS });
});

export const PUT = aiRoute(AI_PERMS.manage, async (req) => {
  const body = await jsonBody(req);
  if (!body.values || typeof body.values !== "object") return NextResponse.json({ error: "values are required" }, { status: 400 });
  const values = await saveAiSettings(body.values);
  clearRegistry();
  return NextResponse.json({ values });
});
