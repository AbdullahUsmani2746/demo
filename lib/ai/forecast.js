// lib/ai/forecast.js — sales forecast (feature ai.forecast). Worked out by the
// ERP, never by the AI: the Sales Forecast report (lib/reports/aiForecast.js)
// and the chat tool "forecast" (which runs that report as the person) read it.
//
// History: the last N full months (Admin → AI → Forecast, 12–36; the month in
// progress is left out) of sales — Sale Invoice (6) + POS (5) less Sale
// Return (10), item lines only (sub_tran_id 3 control / tax rows left out) —
// the same definition as Customer Based Gross Margin:
//   per item      quantity sold
//   per customer  sales amount (invoice camt, POS gross amount, return damt)
// Read through `prisma` (Hide off books applies); the report's own customer /
// item filters carry the person's data scope (lib/auth/reportScope.js).
//
// Method (forecastSeries, pure — the same figures every time):
//   seasonal index  only with ≥ 24 months: a calendar month's average ÷ the
//                   average of every month (kept within 0.5–2); else 1
//   level           average of the last 3 months, seasonally adjusted
//   trend           least-squares slope over the last 12 months (adjusted),
//                   only with ≥ 6 months of history; else 0
//   forecast        (level + trend × (months ahead + 1)) × that month's index
//   range (≈80 %)   ± 1.28 × the typical error of this method on the history
//                   (one month ahead) × √(months ahead); never below 0
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-03" → { y, m (1–12) }; and back. */
export const ymOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const addMonths = (ym, k) => {
  const [y, m] = ym.split("-").map(Number);
  return ymOf(new Date(y, m - 1 + k, 1));
};
const monthNo = (ym) => Number(ym.slice(5, 7));
export const monthLabel = (ym) => `${MONTHS[monthNo(ym) - 1]} ${ym.slice(0, 4)}`;

/** The full months of history ending with last month: ["2024-12", …, "2026-11"]. */
export function historyMonths(count, asOf = new Date()) {
  const last = ymOf(new Date(asOf.getFullYear(), asOf.getMonth() - 1, 1));
  return Array.from({ length: count }, (_, i) => addMonths(last, i - count + 1));
}

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

/**
 * One series → its forecast. Pure.
 * @param {Array<{ ym: string, value: number }>} history  oldest → newest, every month present (0 when nothing sold)
 * @param {number} ahead  months ahead (1–3)
 * @returns {{ level, trend, seasonal: boolean, forecast: Array<{ ym, value, low, high, index }>, rmse, method }}
 */
export function forecastSeries(history, ahead = 3) {
  const v = history.map((h) => Math.max(0, Number(h.value) || 0));
  const n = v.length;
  const overall = mean(v);
  const seasonal = n >= 24 && overall > 0;
  const index = new Map();
  for (let m = 1; m <= 12; m++) {
    const same = history.filter((h) => monthNo(h.ym) === m).map((h) => Math.max(0, Number(h.value) || 0));
    const idx = seasonal && same.length ? mean(same) / overall : 1;
    index.set(m, Math.min(2, Math.max(0.5, idx || 1)));
  }
  const ix = (ym) => (seasonal ? index.get(monthNo(ym)) : 1);
  const adj = v.map((x, i) => x / ix(history[i].ym));

  const lastN = Math.min(3, n);
  const level = mean(adj.slice(n - lastN));
  let trend = 0;
  if (n >= 6) {
    const w = adj.slice(Math.max(0, n - 12));
    const k = w.length;
    const xm = (k - 1) / 2;
    const ym = mean(w);
    let num = 0;
    let den = 0;
    w.forEach((y, x) => {
      num += (x - xm) * (y - ym);
      den += (x - xm) ** 2;
    });
    trend = den ? num / den : 0;
  }

  // The method's own one-month-ahead error on the history (no trend: the level alone).
  const errs = [];
  for (let t = 3; t < n; t++) errs.push(v[t] - mean(adj.slice(t - 3, t)) * ix(history[t].ym));
  const rmse = errs.length ? Math.sqrt(mean(errs.map((e) => e * e))) : level * 0.25;

  const lastYm = n ? history[n - 1].ym : ymOf(new Date());
  const forecast = [];
  for (let h = 1; h <= ahead; h++) {
    const ym = addMonths(lastYm, h);
    const value = Math.max(0, (level + trend * (h + 1)) * ix(ym));
    const spread = 1.28 * rmse * Math.sqrt(h);
    forecast.push({ ym, value: r2(value), low: r2(Math.max(0, value - spread)), high: r2(value + spread), index: Math.round(ix(ym) * 100) / 100 });
  }
  const method =
    `3-month average ${r2(level)}${seasonal ? " (seasonally adjusted)" : ""}` +
    (trend ? `, trend ${trend > 0 ? "+" : ""}${r2(trend)} a month` : ", no trend (under 6 months)") +
    (seasonal ? `, seasonal index ${forecast.map((f) => `${MONTHS[monthNo(f.ym) - 1]} ${f.index}`).join(" / ")} from ${n} months` : n < 24 ? ", no seasonal pattern (needs 24 months)" : ", no seasonal pattern");
  return { level: r2(level), trend: r2(trend), seasonal, forecast, rmse: r2(rmse), method };
}

/**
 * The report's rows.
 * @param {object} o
 *   by            "item" (quantity) | "customer" (amount)
 *   months        history length (12–36)
 *   ahead         months ahead (1–3)
 *   items         itcd list (optional)
 *   customers     acno list (optional — also the person's data scope)
 *   category      ItemCategory id (optional, per item)
 *   asOf          today (tests)
 */
export async function forecastRows({ by = "item", months = 24, ahead = 3, items = null, customers = null, category = null, asOf = new Date() } = {}) {
  const hist = historyMonths(months, asOf);
  const from = new Date(Number(hist[0].slice(0, 4)), monthNo(hist[0]) - 1, 1, 0, 0, 0, 0);
  const lastYm = hist[hist.length - 1];
  const to = new Date(Number(lastYm.slice(0, 4)), monthNo(lastYm), 0, 23, 59, 59, 999);
  const custFilter = customers?.length ? Prisma.sql`AND tm.pycd IN (${Prisma.join(customers.map(Number))})` : Prisma.empty;
  const itemFilter = items?.length ? Prisma.sql`AND t.itcd IN (${Prisma.join(items.map(Number))})` : Prisma.empty;
  const catFilter = category ? Prisma.sql`AND t.itcd IN (SELECT itcd FROM "Item" WHERE ic_id = ${Number(category)})` : Prisma.empty;
  const keyCol = by === "customer" ? Prisma.sql`tm.pycd` : Prisma.sql`t.itcd`;

  const rows = await prisma.$queryRaw`
    SELECT ${keyCol}::int AS key, to_char(date_trunc('month', tm.dated), 'YYYY-MM') AS ym,
           SUM(CASE WHEN tm.tran_code = 10 THEN -COALESCE(t.qty, 0) ELSE COALESCE(t.qty, 0) END)::float8 AS qty,
           SUM(CASE WHEN tm.tran_code = 10 THEN -COALESCE(t.damt, 0)
                    WHEN tm.tran_code = 5 THEN COALESCE(t.gross_amount, t.camt, 0)
                    ELSE COALESCE(t.camt, 0) END)::float8 AS amount
      FROM "TRANSACTIONS_MASTER" tm
      JOIN "Transactions" t ON t.tran_id = tm.tran_id
     WHERE tm.tran_code IN (5, 6, 10)
       AND t.itcd IS NOT NULL AND COALESCE(t.sub_tran_id, 1) <> 3
       AND tm.dated >= ${from} AND tm.dated <= ${to}
       AND ${keyCol} IS NOT NULL
       ${custFilter} ${itemFilter} ${catFilter}
     GROUP BY 1, 2`;

  const series = new Map();
  for (const r of rows) {
    const k = Number(r.key);
    if (!series.has(k)) series.set(k, new Map());
    series.get(k).set(r.ym, by === "customer" ? Number(r.amount) || 0 : Number(r.qty) || 0);
  }
  const keys = [...series.keys()];
  if (!keys.length) return [];
  const recent = new Set(hist.slice(-12));
  const names = new Map();
  if (by === "customer") {
    const acs = await prisma.$queryRaw`SELECT a.acno, a.acname FROM "acno" a WHERE a.acno IN (${Prisma.join(keys)})`;
    for (const a of acs) names.set(Number(a.acno), { code: String(a.acno), name: a.acname || "", unit: "", category: "" });
  } else {
    const its = await prisma.item.findMany({ where: { itcd: { in: keys } }, select: { itcd: true, code: true, item: true, unit: true, itemCategories: { select: { ic_name: true } } } });
    for (const i of its) names.set(i.itcd, { code: i.code || String(i.itcd), name: i.item || "", unit: i.unit || "", category: i.itemCategories?.ic_name || "" });
  }

  const out = [];
  for (const [k, byMonth] of series) {
    if (![...byMonth.entries()].some(([ym, x]) => recent.has(ym) && x > 0)) continue; // nothing sold in the last 12 months
    const history = hist.map((ym) => ({ ym, value: byMonth.get(ym) || 0 }));
    const f = forecastSeries(history, ahead);
    const nm = names.get(k) || { code: String(k), name: "", unit: "", category: "" };
    const lastYear = f.forecast.map((x) => byMonth.get(addMonths(x.ym, -12)) || 0);
    const row = {
      key: k,
      ...(by === "customer" ? { acno: k } : { itcd: k }),
      code: nm.code,
      name: nm.name,
      unit: by === "customer" ? "" : nm.unit,
      category: nm.category,
      measure: by === "customer" ? "Sales amount" : "Sales qty",
      history_months: hist.length,
      months_with_sales: history.filter((h) => h.value > 0).length,
      last_month: r2(history[history.length - 1].value),
      avg_last3: r2(mean(history.slice(-3).map((h) => h.value))),
      avg_last12: r2(mean(history.slice(-12).map((h) => h.value))),
      level: f.level,
      trend: f.trend,
      seasonal: f.seasonal ? "Yes" : "No",
      method: f.method,
      history_from: hist[0],
      history_to: lastYm,
      total_next: r2(f.forecast.reduce((s, x) => s + x.value, 0)),
      last_year_same: r2(lastYear.reduce((s, x) => s + x, 0)),
    };
    f.forecast.forEach((x, i) => {
      row[`m${i + 1}_month`] = monthLabel(x.ym);
      row[`m${i + 1}`] = x.value;
      row[`m${i + 1}_low`] = x.low;
      row[`m${i + 1}_high`] = x.high;
    });
    out.push(row);
  }
  return out.sort((a, b) => b.total_next - a.total_next);
}

export function forecastSummary(rows) {
  const sum = (f) => r2(rows.reduce((s, r) => s + (Number(r[f]) || 0), 0));
  return { rows: rows.length, next1: sum("m1"), totalNext: sum("total_next"), lastYearSame: sum("last_year_same") };
}
