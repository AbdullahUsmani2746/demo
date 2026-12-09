// scripts/demo/features/aiPhase2.mjs — checks for the AI phase-2 features, run
// from scripts/demo/test-features.mjs (which owns login, set() and the final reset).
// Needs prisma/sql/2026-12-09_ai_assistant.sql and 2026-12-10_ai_phase2.sql applied
// to the demo database. No real model is called unless AI_TEST_LIVE=1 and a key is set.
//   OFF (each phase-2 feature, or ai.assistant): its routes / reports refuse (403)
//   ON:  Explain facts are worked out (report against the period before), the
//        watch rules list and run, findings list and can be decided, the Stock
//        Cover report opens, an approval's facts box answers or is refused
//        only for lack of access, never for a missing key.
export async function runAiPhase2({ admin, viewer, set, check }) {
  const ALL_OFF = { "ai.assistant": false, "ai.explain": false, "ai.morningSummary": false, "ai.watch": false, "ai.stockCover": false, "ai.approvalSummary": false };
  const explainBody = { context: { kind: "report", report: "sale", filters: { dateFrom: "2026-11-01", dateTo: "2026-11-30" } } };

  // Phase-2 switches on, but the assistant itself off → everything refused.
  await set({ ...ALL_OFF, "ai.explain": true, "ai.watch": true, "ai.stockCover": true, "ai.approvalSummary": true });
  for (const [method, path, body] of [
    ["POST", "/api/ai/explain", explainBody],
    ["GET", "/api/ai/watch/findings"],
    ["GET", "/api/reports/stockCover"],
    ["GET", "/api/reports/aiFindings?dateFrom=2026-12-01&dateTo=2026-12-31"],
  ]) {
    const r = await admin(method, path, body);
    check(`ai.assistant OFF: ${method} ${path} refused`, r.status === 403, `status ${r.status}`);
  }

  // Assistant on, phase-2 features off → each refused.
  await set({ ...ALL_OFF, "ai.assistant": true });
  for (const [label, method, path, body] of [
    ["ai.explain", "POST", "/api/ai/explain", explainBody],
    ["ai.watch", "GET", "/api/ai/watch/findings"],
    ["ai.watch", "GET", "/api/ai/admin/watch-rules"],
    ["ai.stockCover", "GET", "/api/reports/stockCover"],
    ["ai.approvalSummary", "GET", "/api/ai/approvals/1/context"],
  ]) {
    const r = await admin(method, path, body);
    check(`${label} OFF: ${method} ${path} refused`, r.status === 403, `status ${r.status} ${r.body?.error || ""}`);
  }
  const chatExplain = await admin("POST", "/api/ai/chat", { question: "Explain", explain: explainBody.context });
  check("ai.explain OFF: chat with an explain context refused", chatExplain.status === 403 || chatExplain.status === 503, `status ${chatExplain.status}`);

  // All on.
  await set({ "ai.assistant": true, "ai.explain": true, "ai.morningSummary": true, "ai.watch": true, "ai.stockCover": true, "ai.approvalSummary": true });

  const ex = await admin("POST", "/api/ai/explain", explainBody);
  check(
    "ai.explain ON: facts worked out (this period and the one before)",
    ex.status === 200 && ex.body?.facts?.previous_period?.from === "2026-10-01" && Array.isArray(ex.body?.facts?.totals) && typeof ex.body?.markdown === "string",
    `status ${ex.status} ${ex.body?.error || JSON.stringify(ex.body?.facts?.previous_period || null)}`,
  );
  const bad = await admin("POST", "/api/ai/explain", { context: { kind: "report", report: "noSuchReport" } });
  check("ai.explain ON: an unknown report is refused", bad.status === 400 || bad.status === 403, `status ${bad.status}`);

  const rules = await admin("GET", "/api/ai/admin/watch-rules");
  const kinds = (rules.body?.rows || []).map((r) => r.kind);
  check(
    "ai.watch ON: seeded rules of every kind",
    rules.status === 200 && ["rate_jump", "duplicate_bill", "odd_hours", "big_amount", "wastage_jump"].every((k) => kinds.includes(k)),
    kinds.join(", "),
  );
  const badRule = await admin("POST", "/api/ai/admin/watch-rules", { code: "bad kind", label: "x", kind: "nope" });
  check("ai.watch ON: a rule of an unknown kind is refused", badRule.status === 400, `status ${badRule.status}`);
  const run = await admin("POST", "/api/ai/admin/watch-rules/run", {});
  check("ai.watch ON: Run now runs every active rule without error", run.status === 200 && (run.body?.rules || []).every((r) => !r.error), JSON.stringify(run.body?.rules || run.body));
  const list = await admin("GET", "/api/ai/watch/findings?status=");
  check("ai.watch ON: the watch list answers", list.status === 200 && Array.isArray(list.body?.rows), `status ${list.status} total ${list.body?.total}`);
  const first = list.body?.rows?.[0];
  if (first) {
    const noNote = await admin("PATCH", `/api/ai/watch/findings/${first.id}`, { status: "dismissed" });
    check("ai.watch ON: dismissing needs a note", noNote.status === 400, `status ${noNote.status}`);
    const seen = await admin("PATCH", `/api/ai/watch/findings/${first.id}`, { status: "seen" });
    check("ai.watch ON: a finding can be marked seen", seen.status === 200 && seen.body?.row?.status === "seen", `status ${seen.status}`);
    await admin("PATCH", `/api/ai/watch/findings/${first.id}`, { status: first.status, note: first.note || "" });
  }
  const vw = await viewer("GET", "/api/ai/watch/findings");
  check("ai.watch ON: refused without ai.watch.view", vw.status === 403, `status ${vw.status}`);
  const rep = await admin("GET", "/api/reports/aiFindings?dateFrom=2026-01-01&dateTo=2026-12-31");
  check("ai.watch ON: AI Findings report opens", rep.status === 200 && Array.isArray(rep.body?.data), `status ${rep.status}`);

  const cover = await admin("GET", "/api/reports/stockCover?view=item");
  const row = cover.body?.data?.[0];
  check(
    "ai.stockCover ON: Stock Cover report — available = stock − held, days = available ÷ daily use",
    cover.status === 200 && (!row || (Math.abs(row.available - (row.stock - row.pending_out)) < 0.02 && (row.days_cover === null || row.avg_daily_use > 0))),
    `status ${cover.status} rows ${cover.body?.data?.length}`,
  );

  const ctx = await admin("GET", "/api/ai/approvals/999999999/context");
  check("ai.approvalSummary ON: an unknown request is not found / refused (no key needed)", [403, 404].includes(ctx.status), `status ${ctx.status}`);

  const status = await admin("GET", "/api/ai/status");
  if (!status.body?.ready) {
    const chat = await admin("POST", "/api/ai/chat", { question: "Explain", explain: explainBody.context });
    check("no key: an Explain chat says not connected (no model called)", chat.status === 503, `status ${chat.status}`);
  } else if (process.env.AI_TEST_LIVE !== "1") {
    check("key set but AI_TEST_LIVE not 1: live calls skipped", true);
  }

  // Provider keys saved from the screen (encrypted, lib/ai/secrets.js) — never returned.
  const provs = await admin("GET", "/api/ai/admin/providers");
  check("keys: the providers list never carries api_key_enc", provs.status === 200 && !JSON.stringify(provs.body).includes("api_key_enc"), `status ${provs.status}`);
  const openai = (provs.body?.rows || []).find((p) => p.code === "openai");
  const secrets = await admin("GET", "/api/ai/admin/secrets");
  if (openai && !openai.key_saved) {
    const fake = "sk-demo-not-a-real-key-7Qx9";
    const put = await admin("PUT", `/api/ai/admin/providers/${openai.id}/key`, { key: fake });
    if (!secrets.body?.ready) {
      check("keys: without AI_SECRETS_KEY saving is refused, saying so", put.status === 503 && /AI_SECRETS_KEY/.test(put.body?.error || ""), `status ${put.status} ${put.body?.error || ""}`);
    } else {
      check("keys: a key is saved and only its last 4 come back", put.status === 200 && put.body?.api_key_last4 === "7Qx9" && !JSON.stringify(put.body).includes(fake), `status ${put.status}`);
      const again = await admin("GET", "/api/ai/admin/providers");
      const row = (again.body?.rows || []).find((p) => p.id === openai.id);
      check("keys: the list shows set · last4, never the key", row?.key_saved === true && row.api_key_last4 === "7Qx9" && !JSON.stringify(again.body).includes(fake), JSON.stringify({ saved: row?.key_saved, last4: row?.api_key_last4 }));
      const rm = await admin("PUT", `/api/ai/admin/providers/${openai.id}/key`, { remove: true });
      check("keys: a saved key can be removed", rm.status === 200 && rm.body?.key_saved === false, `status ${rm.status}`);
    }
    const v = await viewer("PUT", `/api/ai/admin/providers/${openai.id}/key`, { key: fake });
    check("keys: refused without ai.manage", v.status === 403, `status ${v.status}`);
  }

  await set(ALL_OFF);
}
