// scripts/demo/features/aiPhase4.mjs — checks for the AI phase-4 ("Extra" + cost)
// features, run from scripts/demo/test-features.mjs (which owns login, set()
// and the final reset). Needs prisma/sql/2026-12-09_ai_assistant.sql …
// 2026-12-12_ai_phase4.sql on the demo database. No real model is called
// unless AI_TEST_LIVE=1 and a key is set.
//   OFF (each phase-4 feature, or ai.assistant): its routes / reports refuse (403)
//   ON:  the forecast report answers with ranges around each forecast; the
//        what-if report moves sales by the percent asked (price) and leaves
//        sales alone for a purchase-rate change, payment days give a cash
//        effect; the monthly report refuses a month not ended and makes a past
//        month from the ERP's figures (no key → facts only); the knowledge
//        base saves, indexes, survives a guide Reindex and deletes; a route
//        refuses an unknown tool name; the cost settings save and come back;
//        the jobs list carries batches and today's spend.
//   Live (AI_TEST_LIVE=1 + key): the same first question asked twice is
//        answered the second time from the repeat-answer cache (cost 0), and
//        "fresh" asks the AI again.
const ALL_OFF = { "ai.assistant": false, "ai.voice": false, "ai.forecast": false, "ai.whatIf": false, "ai.monthlyReport": false, "ai.knowledgeBase": false };

const near = (a, b, tol = 0.02) => Math.abs(Number(a) - Number(b)) <= Math.max(1, Math.abs(Number(b)) * tol);

export async function runAiPhase4({ admin, viewer, set, check, prisma }) {
  const now = new Date();
  const lastMonth = (() => {
    const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  })();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const paths = [
    ["ai.forecast", "GET", "/api/reports/aiForecast?by=item"],
    ["ai.whatIf", "GET", "/api/reports/aiWhatIf?kind=price&percent=5"],
    ["ai.monthlyReport", "GET", "/api/ai/monthly-reports"],
    ["ai.knowledgeBase", "GET", "/api/ai/admin/knowledge"],
  ];

  // Phase-4 switches on, the assistant off → everything refused.
  await set({ ...ALL_OFF, "ai.forecast": true, "ai.whatIf": true, "ai.monthlyReport": true, "ai.knowledgeBase": true, "ai.voice": true });
  for (const [, method, path] of paths) {
    const r = await admin(method, path);
    check(`ai.assistant OFF: ${method} ${path} refused`, r.status === 403, `status ${r.status}`);
  }

  // Assistant on, phase-4 features off → each refused.
  await set({ ...ALL_OFF, "ai.assistant": true });
  for (const [label, method, path] of paths) {
    const r = await admin(method, path);
    check(`${label} OFF: ${method} ${path} refused`, r.status === 403, `status ${r.status} ${r.body?.error || ""}`);
  }

  await set({ "ai.assistant": true, "ai.voice": true, "ai.forecast": true, "ai.whatIf": true, "ai.monthlyReport": true, "ai.knowledgeBase": true });

  // ── Forecast ──
  const fc = await admin("GET", "/api/reports/aiForecast?by=item&ahead=3&limit=200");
  const rows = fc.body?.data || [];
  check("ai.forecast ON: the Sales Forecast report answers", fc.status === 200 && Array.isArray(rows), `status ${fc.status} ${fc.body?.error || ""}`);
  check(
    "ai.forecast ON: every forecast lies inside its low–high range and names its method",
    rows.every((r) => r.m1_low <= r.m1 && r.m1 <= r.m1_high && r.m3_low <= r.m3 && r.m3 <= r.m3_high && typeof r.method === "string" && r.method.includes("3-month average")),
    rows.find((r) => !(r.m1_low <= r.m1 && r.m1 <= r.m1_high)) ? JSON.stringify(rows[0]) : "",
  );
  const fcc = await admin("GET", "/api/reports/aiForecast?by=customer&ahead=1");
  check("ai.forecast ON: per customer (amount), one month ahead", fcc.status === 200 && (fcc.body?.data || []).every((r) => r.measure === "Sales amount" && r.m2 === undefined), `status ${fcc.status}`);

  // ── What-if ──
  const base = await admin("GET", "/api/reports/aiWhatIf?kind=price&percent=10&months=3");
  const s = base.body?.summary || {};
  check("ai.whatIf ON: price +10% → sales after = sales now × 1.1, cost unchanged", base.status === 200 && near(s.salesNew, s.salesBase * 1.1) && near(s.costNew, s.costBase), `status ${base.status} ${JSON.stringify(s)}`);
  const pr = await admin("GET", "/api/reports/aiWhatIf?kind=purchase_rate&percent=10&months=3");
  const ps = pr.body?.summary || {};
  check("ai.whatIf ON: purchase rate +10% → sales unchanged, cost × 1.1", pr.status === 200 && near(ps.salesNew, ps.salesBase) && near(ps.costNew, ps.costBase * 1.1), JSON.stringify(ps));
  const pd = await admin("GET", "/api/reports/aiWhatIf?kind=payment_days&days=10&months=3");
  const ds = pd.body?.summary || {};
  check("ai.whatIf ON: customers 10 days later → cash tied up ≥ 0, with the assumption", pd.status === 200 && Number(ds.cashEffect) >= 0 && /day/.test(ds.assumption || ""), JSON.stringify(ds));

  // ── Monthly report ──
  const list = await admin("GET", "/api/ai/monthly-reports");
  check("ai.monthlyReport ON: the list answers (admin)", list.status === 200 && Array.isArray(list.body?.reports), `status ${list.status}`);
  const v = await viewer("GET", "/api/ai/monthly-reports");
  check("ai.monthlyReport ON: refused without ai.monthlyReport.view (sales user)", v.status === 403, `status ${v.status}`);
  const bad = await admin("POST", "/api/ai/monthly-reports", { month: thisMonth });
  check("ai.monthlyReport ON: a month not ended is refused", bad.status === 400, `status ${bad.status}`);
  const made = await admin("POST", "/api/ai/monthly-reports", { month: lastMonth });
  const rep = made.body?.report;
  check(
    "ai.monthlyReport ON: last month made from the ERP's figures (sales, receivables, movers)",
    made.status === 200 && rep?.status === "ready" && rep?.facts?.sales?.this_month && "biggest_movers_vs_month_before" in (rep?.facts || {}),
    `status ${made.status} ${made.body?.error || ""}`,
  );
  if (rep?.id) {
    const one = await admin("GET", `/api/ai/monthly-reports/${rep.id}`);
    check("ai.monthlyReport ON: the report opens by id", one.status === 200 && one.body?.report?.month === lastMonth, `status ${one.status}`);
  }

  // ── Knowledge base ──
  const doc = await admin("POST", "/api/ai/admin/knowledge", { title: "Demo credit policy", body: "## Credit days\nDistributors get 30 days.\n\n## Overdue\nOrders are held after 45 days.", roles: [] });
  const id = doc.body?.doc?.id;
  check("ai.knowledgeBase ON: a document is saved and split into sections", doc.status === 201 && doc.body?.doc?.sections === 2, `status ${doc.status} ${doc.body?.error || ""}`);
  if (id) {
    await admin("POST", "/api/ai/admin/docs/reindex");
    const after = await admin("GET", "/api/ai/admin/knowledge");
    check("ai.knowledgeBase ON: rebuilding the user-guide index keeps company documents", (after.body?.docs || []).some((d) => d.id === id && d.sections === 2), JSON.stringify((after.body?.docs || []).find((d) => d.id === id)));
    const off = await admin("PUT", `/api/ai/admin/knowledge?id=${id}`, { title: "Demo credit policy", body: "## Credit days\nDistributors get 30 days.", roles: [], is_active: false });
    check("ai.knowledgeBase ON: a document switched off is taken out of the search", off.status === 200 && off.body?.doc?.sections === 0, `status ${off.status}`);
    const del = await admin("DELETE", `/api/ai/admin/knowledge?id=${id}`);
    check("ai.knowledgeBase ON: a document is deleted", del.status === 200, `status ${del.status}`);
  }
  const vk = await viewer("GET", "/api/ai/admin/knowledge");
  check("ai.knowledgeBase ON: refused without ai.knowledge.manage (sales user)", vk.status === 403, `status ${vk.status}`);

  // ── Routing tools / cost settings / jobs ──
  const routes = await admin("GET", "/api/ai/admin/routes");
  const help = (routes.body?.rows || []).find((r) => r.code === "help");
  check("routes: help is limited to search_help (seeded cost default)", Array.isArray(help?.tools) && help.tools.join() === "search_help", JSON.stringify(help?.tools));
  if (help) {
    const badTool = await admin("PUT", `/api/ai/admin/routes?id=${help.id}`, { ...help, tools: ["no_such_tool"] });
    check("routes: an unknown tool name is refused", badTool.status === 400, `status ${badTool.status}`);
  }
  const st = await admin("GET", "/api/ai/admin/settings");
  const values = st.body?.values;
  if (values) {
    const saved = await admin("PUT", "/api/ai/admin/settings", { values: { ...values, answerWords: 120, answerCache: { minutes: 15 }, dailyCost: { limit: 2.5, warnPercent: 80 } } });
    check("settings: answer words / repeat window / daily limit saved", saved.status === 200 && saved.body?.values?.answerWords === 120 && saved.body?.values?.answerCache?.minutes === 15 && saved.body?.values?.dailyCost?.limit === 2.5, `status ${saved.status}`);
    await admin("PUT", "/api/ai/admin/settings", { values });
  }
  const jobs = await admin("GET", "/api/ai/admin/jobs");
  check("jobs: batches and today's spend are listed", jobs.status === 200 && Array.isArray(jobs.body?.batches) && typeof jobs.body?.spentToday === "number", `status ${jobs.status}`);

  // ── Live: repeat-answer cache ──
  const status = await admin("GET", "/api/ai/status");
  if (!status.body?.ready) {
    check("no key: live repeat-answer check skipped (no model connected)", true);
  } else if (process.env.AI_TEST_LIVE !== "1") {
    check("key set but AI_TEST_LIVE not 1: live repeat-answer check skipped", true);
  } else {
    const q = `How do I enter a payment voucher? (test ${Date.now()})`;
    await admin("POST", "/api/ai/chat", { question: q, page: "/dashboard" });
    await admin("POST", "/api/ai/chat", { question: q, page: "/dashboard" });
    const last = await prisma.aiMessage.findFirst({ where: { role: "assistant", content: { path: ["question"], equals: q } }, orderBy: { id: "desc" } });
    check("live: the same first question again is answered from the cache (cost 0)", Boolean(last?.cache_hit_of) && Number(last?.cost) === 0, JSON.stringify({ id: last?.id, hit: last?.cache_hit_of, verified: last?.verified }));
    await admin("POST", "/api/ai/chat", { question: q, page: "/dashboard", fresh: true });
    const fresh = await prisma.aiMessage.findFirst({ where: { role: "assistant", content: { path: ["question"], equals: q } }, orderBy: { id: "desc" } });
    check("live: “Ask again fresh” asks the AI again", fresh && !fresh.cache_hit_of, JSON.stringify({ id: fresh?.id, hit: fresh?.cache_hit_of }));
  }

  await set(ALL_OFF);
}
