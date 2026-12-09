// scripts/demo/features/aiAssistant.mjs — checks for Settings → Features "ai.assistant",
// run from scripts/demo/test-features.mjs (which owns login, set() and the final reset).
// Needs prisma/sql/2026-12-09_ai_assistant.sql applied to the demo database.
//   OFF: every /api/ai route refuses (403), the AI Usage report too
//   ON:  Admin → AI lists the seeded models / routes; a user without ai.manage
//        is refused there; the status says whether a provider key is set; with
//        no key the chat answers "not connected" (503) and Test model names the
//        env variable — no real model is ever called unless AI_TEST_LIVE=1 and
//        the Anthropic key is present.
export async function runAiAssistant({ admin, viewer, set, check }) {
  await set({ "ai.assistant": false });
  for (const [method, path, body] of [
    ["GET", "/api/ai/status"],
    ["GET", "/api/ai/conversations"],
    ["POST", "/api/ai/chat", { question: "What were total sales this month?" }],
    ["GET", "/api/ai/admin/models"],
    ["GET", "/api/ai/admin/settings"],
  ]) {
    const r = await admin(method, path, body);
    check(`ai.assistant OFF: ${method} ${path} refused`, r.status === 403, `status ${r.status} ${r.body?.error || ""}`);
  }
  const u0 = await admin("GET", "/api/reports/aiUsage?dateFrom=2026-12-01&dateTo=2026-12-31");
  check("ai.assistant OFF: AI Usage report refused", u0.status === 403, `status ${u0.status}`);

  await set({ "ai.assistant": true });
  const models = await admin("GET", "/api/ai/admin/models");
  const ids = (models.body?.rows || []).map((m) => m.model_id);
  check("ai.assistant ON: admin lists the seeded Claude models", models.status === 200 && ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"].every((id) => ids.includes(id)), `status ${models.status} ${ids.join(", ")}`);
  const routes = await admin("GET", "/api/ai/admin/routes");
  const codes = (routes.body?.rows || []).map((r) => r.code);
  check("ai.assistant ON: routes seeded (help, lookup, report, analysis, classifier, default)", ["help", "lookup", "report", "analysis", "classifier", "default"].every((c) => codes.includes(c)), codes.join(", "));
  const providers = await admin("GET", "/api/ai/admin/providers");
  const anthropic = (providers.body?.rows || []).find((p) => p.code === "anthropic");
  check("ai.assistant ON: provider status shown, the key never", anthropic && typeof anthropic.ready === "boolean" && !JSON.stringify(providers.body).includes(process.env.ANTHROPIC_API_KEY || "\u0000no-key\u0000"), anthropic ? `ready ${anthropic.ready} ${anthropic.reason || ""}` : "no anthropic row");

  const bad = await admin("POST", "/api/ai/admin/providers", { code: "leak", name: "Leak", kind: "openai_compatible", base_url: "https://example.com/v1", api_key_env: "DATABASE_URL", is_active: true });
  check("ai.assistant ON: a provider may not read a system secret as its key", bad.status === 400, `status ${bad.status} ${bad.body?.error || ""}`);

  const v = await viewer("GET", "/api/ai/admin/models");
  check("ai.assistant ON: Admin → AI refused without ai.manage", v.status === 403, `status ${v.status}`);

  const status = await admin("GET", "/api/ai/status?page=/accounting/reports/stock");
  check("ai.assistant ON: status answers with suggestions", status.status === 200 && Array.isArray(status.body?.suggestions) && status.body.suggestions.length > 0, `status ${status.status} ready ${status.body?.ready}`);

  const haiku = (models.body?.rows || []).find((m) => m.model_id === "claude-haiku-5-5");
  if (!status.body?.ready) {
    const chat = await admin("POST", "/api/ai/chat", { question: "What were total sales this month?" });
    check("no key: chat says not connected (no model called)", chat.status === 503 && /not connected/i.test(chat.body?.error || ""), `status ${chat.status} ${chat.body?.error || ""}`);
    if (haiku) {
      const t = await admin("POST", "/api/ai/admin/test-model", { id: haiku.id });
      check("no key: Test model names the env variable to set", t.status === 200 && t.body?.ok === false && /ANTHROPIC_API_KEY/.test(t.body?.message || ""), t.body?.message);
    }
  } else if (process.env.AI_TEST_LIVE === "1" && haiku) {
    const t = await admin("POST", "/api/ai/admin/test-model", { id: haiku.id });
    check("key set (AI_TEST_LIVE): Test model answers", t.status === 200 && t.body?.ok === true, t.body?.message);
  }

  const usage = await admin("GET", "/api/reports/aiUsage?dateFrom=2026-12-01&dateTo=2026-12-31&view=user");
  check("ai.assistant ON: AI Usage report opens", usage.status === 200 && Array.isArray(usage.body?.data), `status ${usage.status}`);

  await set({ "ai.assistant": false });
}
