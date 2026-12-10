// lib/reports/aiForecast.js — Sales Forecast report (/accounting/reports/aiForecast,
// feature ai.forecast, right report.aiForecast.view): the next 1–3 months per
// item (quantity) or per customer (amount), worked out by lib/ai/forecast.js —
// no AI. The customer filter carries the person's data scope; history length
// and months ahead default to Admin → AI → Forecast.
import { getAiSettings } from "@/lib/ai/settings";
import { forecastRows, forecastSummary } from "@/lib/ai/forecast";

const val = (v) => (v && typeof v === "object" && !(v instanceof Date) ? v.value : v);
const ids = (v) =>
  String(val(v) ?? "")
    .split(",")
    .map((x) => Number(String(x).trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
const int = (v, d, min, max) => {
  const n = Math.round(Number(val(v)));
  return val(v) !== "" && val(v) != null && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};

export async function getAiForecastReport(filters = {}) {
  const s = (await getAiSettings()).forecast;
  return forecastRows({
    by: String(val(filters.by) || "item") === "customer" ? "customer" : "item",
    months: int(filters.historyMonths, s.historyMonths, 12, 36),
    ahead: int(filters.ahead, s.months, 1, 3),
    items: ids(filters.item),
    customers: ids(filters.customer),
    category: Number(val(filters.category)) || null,
  });
}

export const aiForecastSummary = forecastSummary;
