// lib/ai/route.js — the wrapper of every /api/ai route: signed in, the
// permission (ai.chat / ai.manage / ai.usage.view), the audit actor (guard()),
// and Settings → Features "ai.assistant" — switched off, every AI request is
// refused (403, like other switched-off features). Errors carrying a status
// below 500 are answered as such.
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { guard } from "@/lib/auth/route";
import { feature, featureDef } from "@/lib/features/server";
import { AI_FEATURE } from "@/lib/ai/catalog";
import { aiFeatureOffText } from "@/lib/ai/features";

// opts.features: phase-2 switches the route needs besides "ai.assistant"
// (e.g. ["ai.watch"]) — each off → 403, whatever a screen sends.
export function aiRoute(permission, handler, opts = {}) {
  return guard(permission, async (req, ctx) => {
    if (!(await feature(AI_FEATURE))) {
      return NextResponse.json({ error: `“${featureDef(AI_FEATURE).label}” is switched off (Settings → Features).` }, { status: 403 });
    }
    for (const key of opts.features || []) {
      if (!(await feature(key))) return NextResponse.json({ error: aiFeatureOffText(key) }, { status: 403 });
    }
    try {
      return await handler(req, ctx);
    } catch (error) {
      if (error instanceof ZodError) {
        return NextResponse.json({ error: error.issues.map((i) => `${i.path.join(".") || "value"}: ${i.message}`).join("; ") }, { status: 400 });
      }
      if (error?.status && error.status < 500) return NextResponse.json({ error: error.message }, { status: error.status });
      // The AI tables are not in this database yet.
      if (error?.code === "P2021") {
        return NextResponse.json({ error: "The AI assistant's tables are not installed yet (prisma/sql/2026-12-09_ai_assistant.sql, 2026-12-10_ai_phase2.sql, 2026-12-11_ai_phase3.sql, 2026-12-12_ai_phase4.sql)." }, { status: 503 });
      }
      throw error;
    }
  });
}

export async function jsonBody(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

export const idParam = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw Object.assign(new Error("A valid id is required."), { status: 400 });
  return n;
};
