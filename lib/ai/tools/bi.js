// lib/ai/tools/bi.js — bi_why: "Why did it change?" of one dashboard figure,
// read-only, through the dashboard's own API (/api/bi/my/[id]/why, as the
// person: only a dashboard assigned to them, only data their department may
// see, under their own scope — lib/bi/access.js). The ERP works the split out
// (lib/bi/engine.js breakdownChange); the tool only shapes it.
import { z } from "zod";
import { internalFetch, mask, ToolError } from "@/lib/ai/tools/shared";
import { isValidPeriod } from "@/lib/bi/periods";

const WhyInput = z
  .object({
    dashboard_id: z.number().int().positive(),
    question_id: z.number().int().positive(),
    period: z.string().min(2).max(40),
    field: z.string().max(80).optional(),
    filters: z.array(z.object({ field: z.string().max(80), op: z.string().max(20).optional(), value: z.any() }).passthrough()).max(20).optional(),
  })
  .strict();

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const pct = (a, b) => (b ? r2(((a - b) / Math.abs(b)) * 100) : null);

/** The split of one figure by one field, this period against the one before. */
export async function biWhy(ctx, { dashboard_id, question_id, period, field, filters = [], top = 8 }) {
  if (!isValidPeriod(period) || period === "all") throw new ToolError("Give a dashboard period such as mtd, pm, w7, ytd or custom:YYYY-MM-DD:YYYY-MM-DD.");
  const base = `/api/bi/my/${dashboard_id}/why`;
  const meta = await internalFetch(ctx, `${base}?questionId=${question_id}`);
  const fields = Array.isArray(meta?.fields) ? meta.fields : [];
  if (!fields.length) throw new ToolError("This figure cannot be broken down.");
  const chosen = fields.find((f) => f.key === field) || fields[0];
  const r = await internalFetch(ctx, base, { method: "POST", body: { questionId: question_id, period, field: chosen.key, filters } });
  const rows = Array.isArray(r?.rows) ? r.rows : [];
  const total = r?.total || { cur: 0, prev: 0 };
  ctx.sources?.push({ type: "dashboard", label: "Dashboard", href: `/dashboard/insights?id=${dashboard_id}&period=${encodeURIComponent(period)}` });
  return mask(
    {
      measure: r?.measure?.label || null,
      by: chosen.label,
      by_key: chosen.key,
      other_fields: fields.filter((f) => f.key !== chosen.key).map((f) => ({ key: f.key, label: f.label })).slice(0, 8),
      period: r?.range ? { from: r.range.from, to: r.range.to } : null,
      previous: r?.range ? { from: r.range.prevFrom, to: r.range.prevTo } : null,
      total: { current: r2(total.cur), previous: r2(total.prev), change: r2(total.cur - total.prev), change_pct: pct(total.cur, total.prev) },
      rises: rows.filter((x) => x.diff > 0).slice(0, top).map((x) => ({ name: x.name, current: r2(x.cur), previous: r2(x.prev), change: r2(x.diff) })),
      falls: rows
        .filter((x) => x.diff < 0)
        .sort((a, b) => a.diff - b.diff)
        .slice(0, top)
        .map((x) => ({ name: x.name, current: r2(x.cur), previous: r2(x.prev), change: r2(x.diff) })),
    },
    ctx.settings?.maskFields,
  );
}

export const biWhyTool = {
  name: "bi_why",
  description:
    "Why did a dashboard figure change? Splits one figure of one of the person's dashboards by a field (customer, item, sales person …) for the period " +
    "and the period before it, and returns the biggest rises and falls. Read-only; only dashboards assigned to this person. " +
    "Give dashboard_id, question_id, the period (today, yday, w7, mtd, pm, ytd, m3, m6, m12 or custom:YYYY-MM-DD:YYYY-MM-DD) and optionally the field key.",
  input_schema: {
    type: "object",
    properties: {
      dashboard_id: { type: "integer" },
      question_id: { type: "integer" },
      period: { type: "string" },
      field: { type: "string", description: "Field key to break down by (optional — the first available otherwise)" },
      filters: { type: "array", description: "The dashboard filters in use (as the dashboard sends them)", items: { type: "object" } },
    },
    required: ["dashboard_id", "question_id", "period"],
    additionalProperties: false,
  },
  validate: (input) => WhyInput.parse(input ?? {}),
  run: (input, ctx) => biWhy(ctx, input),
};
