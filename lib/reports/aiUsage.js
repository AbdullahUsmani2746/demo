// lib/reports/aiUsage.js — AI Usage report (/accounting/reports/aiUsage, right
// ai.usage.view): every answer of the AI assistant in the period with who asked,
// the route and model, tokens, cost (USD, from the model's prices), time taken,
// whether its figures were verified and the thumbs it got — or totals by user /
// model / route (filter "Show"). Reads ai_messages (lib/ai/chat.js writes them).
import prisma from "@/lib/prisma";

const sel = (v) => (v && typeof v === "object" && "value" in v ? v.value : v);
const round = (n, d = 6) => Math.round((Number(n) || 0) * 10 ** d) / 10 ** d;

export async function getAiUsageReport(filters = {}) {
  const view = String(sel(filters.view) || "detail");
  const where = { role: "assistant" };
  if (filters.dateFrom || filters.dateTo) {
    where.created_at = {};
    if (filters.dateFrom) where.created_at.gte = new Date(filters.dateFrom);
    if (filters.dateTo) where.created_at.lte = new Date(filters.dateTo);
  }
  const rows = await prisma.aiMessage.findMany({
    where,
    orderBy: { id: "desc" },
    take: 20000,
    select: {
      id: true,
      user_id: true,
      created_at: true,
      content: true,
      route_code: true,
      model_row_id: true,
      tokens_in: true,
      tokens_out: true,
      tokens_cached: true,
      cost: true,
      latency_ms: true,
      tool_calls: true,
      verified: true,
      error: true,
      escalations: true,
      cache_hit_of: true,
      batched: true,
      feedback: { select: { rating: true } },
    },
  });
  const [users, models] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.user_id))] } }, select: { id: true, name: true, email: true } }),
    prisma.aiModel.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.model_row_id).filter(Boolean))] } }, include: { provider: { select: { name: true } } } }),
  ]);
  const userName = new Map(users.map((u) => [u.id, u.name || u.email]));
  const modelOf = new Map(models.map((m) => [m.id, m]));

  const detail = rows.map((r) => {
    const m = modelOf.get(r.model_row_id);
    const up = r.feedback.filter((f) => f.rating > 0).length;
    const down = r.feedback.filter((f) => f.rating < 0).length;
    return {
      id: r.id,
      dated: r.created_at,
      user_name: userName.get(r.user_id) || r.user_id,
      route_code: r.route_code || "",
      model_label: m?.label || (r.model_row_id ? `#${r.model_row_id}` : ""),
      provider: m?.provider?.name || "",
      question: String(r.content?.question || "").slice(0, 200),
      tools: Array.isArray(r.tool_calls) ? [...new Set(r.tool_calls.map((t) => t.name))].join(", ") : "",
      tokens_in: r.tokens_in,
      tokens_out: r.tokens_out,
      tokens_cached: r.tokens_cached,
      cost: round(r.cost),
      latency_s: r.latency_ms != null ? round(r.latency_ms / 1000, 1) : null,
      verified: r.error ? "Failed" : r.verified === false ? "No" : r.verified ? "Yes" : "",
      rating: up ? "Good" : down ? "Bad" : "",
      thumbs_up: up,
      thumbs_down: down,
      error: r.error ? String(r.error).slice(0, 200) : "",
      // Phase 4: why earlier models of the chain were passed over, answered from the repeat-answer cache, written through a batch.
      escalated: Array.isArray(r.escalations) ? r.escalations.map((e) => `${e.model}: ${e.reason}`).join(" · ").slice(0, 400) : "",
      how: r.cache_hit_of ? "Repeat (no AI call)" : r.batched ? "Batch" : "",
      cache_hits: r.cache_hit_of ? 1 : 0,
      escalations: Array.isArray(r.escalations) ? r.escalations.length : 0,
    };
  });
  if (view === "detail") return detail;

  const keyOf = { user: (r) => r.user_name, model: (r) => r.model_label || "(none)", route: (r) => r.route_code || "(none)" }[view] || ((r) => r.user_name);
  const groups = new Map();
  for (const r of detail) {
    const k = keyOf(r);
    const g = groups.get(k) || { name: k, answers: 0, tokens_in: 0, tokens_out: 0, tokens_cached: 0, cost: 0, latency_total: 0, latency_n: 0, unverified: 0, failed: 0, thumbs_up: 0, thumbs_down: 0, cache_hits: 0, escalated: 0 };
    g.answers += 1;
    g.tokens_in += r.tokens_in;
    g.tokens_out += r.tokens_out;
    g.tokens_cached += r.tokens_cached;
    g.cost += r.cost;
    if (r.latency_s != null) {
      g.latency_total += r.latency_s;
      g.latency_n += 1;
    }
    if (r.verified === "No") g.unverified += 1;
    if (r.verified === "Failed") g.failed += 1;
    g.thumbs_up += r.thumbs_up;
    g.thumbs_down += r.thumbs_down;
    g.cache_hits += r.cache_hits;
    if (r.escalations) g.escalated += 1;
    groups.set(k, g);
  }
  return [...groups.values()]
    .map(({ latency_total, latency_n, ...g }) => ({ ...g, cost: round(g.cost), avg_latency_s: latency_n ? round(latency_total / latency_n, 1) : null }))
    .sort((a, b) => b.cost - a.cost);
}

export function aiUsageSummary(data) {
  const sum = (f) => data.reduce((s, r) => s + (Number(r[f]) || 0), 0);
  const answers = data.length && "answers" in data[0] ? sum("answers") : data.length;
  return {
    answers,
    totalCost: round(sum("cost")),
    tokensIn: sum("tokens_in"),
    tokensOut: sum("tokens_out"),
    tokensCached: sum("tokens_cached"),
    cacheHits: sum("cache_hits"),
  };
}
