// lib/reports/aiWhatIf.js — What-if Estimate report (/accounting/reports/aiWhatIf,
// feature ai.whatIf, right report.aiWhatIf.view): base month vs scenario per
// item (or per customer for payment days), worked out by lib/ai/whatIf.js — no
// AI. The customer filter carries the person's data scope.
import { getAiSettings } from "@/lib/ai/settings";
import { whatIfRows } from "@/lib/ai/whatIf";

const val = (v) => (v && typeof v === "object" && !(v instanceof Date) ? v.value : v);
const ids = (v) =>
  String(val(v) ?? "")
    .split(",")
    .map((x) => Number(String(x).trim()))
    .filter((n) => Number.isInteger(n) && n > 0);

/** → { data, summary } */
export async function getAiWhatIfReport(filters = {}) {
  const s = (await getAiSettings()).whatIf;
  const months = Math.round(Number(val(filters.months)));
  const r = await whatIfRows({
    kind: String(val(filters.kind) || "price"),
    percent: Number(val(filters.percent)) || 0,
    days: Number(val(filters.days)) || 0,
    months: Number.isFinite(months) && months >= 1 && months <= 12 ? months : s.months,
    item: ids(filters.item)[0] || null,
    category: Number(val(filters.category)) || null,
    customers: ids(filters.customer),
  });
  return { data: r.rows, summary: r.summary };
}
