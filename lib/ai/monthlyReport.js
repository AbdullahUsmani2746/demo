// lib/ai/monthlyReport.js — the monthly management report (phase 4, feature
// ai.monthlyReport). The ERP gathers the FACTS; the AI only writes them up
// through aiWrite() (route "monthly", figure-checked); without a key, budget
// or a text that checks out, the report is the facts alone.
//
// Facts for a month M — against the month before and the same month last year:
//   sales, cost, gross margin, margin %  Customer Based Gross Margin's own
//                                        figures (lib/reports/customerMargin.js)
//   production qty                       Production vouchers (8), item lines
//   receivables, overdue (month end)     getCustomerOverdueTotals (the aging rules)
//   payables (month end)                 vendor ledger balances (Account Settings groups)
//   stock value (month end)              the next month's Monthly Opening Stock
//                                        (lib/openingStock.js) — "not yet" until
//                                        that period is locked / calculated
//   biggest movers                       customers and items by sales change
//   watch findings                       counted by severity (ai_findings)
// Read through `prisma` NOT as a system job, so "Hide off books" applies as on
// every screen. DECISION: the figures are company-wide (not per person's data
// scope) — the report is shown only to holders of ai.monthlyReport.view.
//
// One row per month (ai_monthly_reports, audited). Made on the configured day /
// hour by the cron (runMonthlyReportIfDue) — with batching on, its text comes
// from a batch (lib/ai/batch.js) — or on demand (POST /api/ai/monthly-reports,
// right ai.monthlyReport.run, always the normal call). Ready → event
// "aiMonthlyReport" (Admin → Notifications).
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { emit } from "@/lib/notifications/emit";
import { runAsSystem } from "@/lib/audit/context";
import { getCustomerMarginReport } from "@/lib/reports/customerMargin";
import { getCustomerOverdueTotals } from "@/lib/reports/customerAging";
import { getCustomerMacnos, getVendorMacnos } from "@/lib/accounts/partyMacnos";
import { getOpening } from "@/lib/openingStock";
import { aiFeature } from "@/lib/ai/features";
import { AI_EVENTS, AI_PHASE4_FEATURES, MONTHLY_ROUTE } from "@/lib/ai/catalog";
import { getAiSettings, zonedParts } from "@/lib/ai/settings";
import { aiWrite, systemSubject, SYSTEM_AI_USER } from "@/lib/ai/write";
import { batchWanted, drainBatchResults, submitBatch } from "@/lib/ai/batch";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-11" ↔ { y, m } and month arithmetic. */
const parse = (ym) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ""));
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw Object.assign(new Error("The month must be written YYYY-MM."), { status: 400 });
  return { y: Number(m[1]), m: Number(m[2]) };
};
const shift = (ym, k) => {
  const { y, m } = parse(ym);
  const d = new Date(y, m - 1 + k, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
export const monthName = (ym) => {
  const { y, m } = parse(ym);
  return `${MONTH_NAMES[m - 1]} ${y}`;
};
const range = (ym) => {
  const { y, m } = parse(ym);
  return { from: new Date(y, m - 1, 1, 0, 0, 0, 0), to: new Date(y, m, 0, 23, 59, 59, 999) };
};
/** Last full month in the AI settings' time zone. */
export const lastMonth = (timeZone, now = new Date()) => shift(zonedParts(now, timeZone).dateKey.slice(0, 7), -1);

const change = (cur, prev) => ({ change: r2(cur - prev), change_pct: prev ? r2(((cur - prev) / Math.abs(prev)) * 100) : null });

async function salesOf(ym) {
  const { from, to } = range(ym);
  const { data, summary } = await getCustomerMarginReport({ dateFrom: from, dateTo: to });
  return { lines: data || [], sales: r2(summary.totalSales), cost: r2(summary.totalCost), margin: r2(summary.totalMargin), margin_pct_on_cost: r2(summary.marginPercent), qty: r2(summary.totalQty) };
}

async function productionOf(ym) {
  const { from, to } = range(ym);
  const [r] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(t.qty), 0)::float8 AS qty, COUNT(DISTINCT tm.tran_id)::int AS vouchers
      FROM "TRANSACTIONS_MASTER" tm
      JOIN "Transactions" t ON t.tran_id = tm.tran_id
     WHERE tm.tran_code = 8 AND t.itcd IS NOT NULL AND COALESCE(t.sub_tran_id, 1) <> 3
       AND tm.dated >= ${from} AND tm.dated <= ${to}`;
  return { qty: r2(r?.qty), vouchers: Number(r?.vouchers) || 0 };
}

async function receivablesAt(ym) {
  const macnos = await getCustomerMacnos();
  if (!macnos.length) return null;
  const accounts = await prisma.aCNO.findMany({ where: { macno: { in: macnos } }, select: { acno: true } });
  if (!accounts.length) return { total: 0, overdue: 0 };
  const rows = await getCustomerOverdueTotals({ acnos: accounts.map((a) => a.acno), asOfDate: range(ym).to });
  return { total: r2(rows.reduce((s, r) => s + r.totalOutstanding, 0)), overdue: r2(rows.reduce((s, r) => s + Math.max(0, r.overdueAmount), 0)) };
}

/** Vendor balances (credit − debit) at month end — the ledger's Dr / Cr rules. */
async function payablesAt(ym) {
  const macnos = await getVendorMacnos();
  if (!macnos.length) return null;
  const { to } = range(ym);
  const [r] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(
             CASE WHEN tm.tran_code = 1 AND t.sub_tran_id = 1 THEN COALESCE(t.camt, 0)
                  WHEN tm.tran_code = 2 AND t.sub_tran_id IN (2,3) THEN COALESCE(t.camt, 0)
                  WHEN tm.tran_code IN (3,4,5,6,9,10,12,21) THEN COALESCE(t.camt, 0) ELSE 0 END
           - CASE WHEN tm.tran_code = 1 AND t.sub_tran_id IN (2,3) THEN COALESCE(t.damt, 0)
                  WHEN tm.tran_code = 2 AND t.sub_tran_id = 1 THEN COALESCE(t.damt, 0)
                  WHEN tm.tran_code IN (3,4,5,6,9,10,12,21) THEN COALESCE(t.damt, 0) ELSE 0 END), 0)::float8 AS balance
      FROM "Transactions" t
      JOIN "TRANSACTIONS_MASTER" tm ON tm.tran_id = t.tran_id
      JOIN "acno" a ON a.acno = t.acno
     WHERE a.macno IN (${Prisma.join(macnos)}) AND tm.dated <= ${to}`;
  return { total: r2(r?.balance) };
}

/** Stock value at month end = the next month's opening (qty × rate), when it exists. */
async function stockValueAt(ym) {
  const next = parse(shift(ym, 1));
  const rows = await getOpening(next.m, next.y);
  if (!rows.length) return { value: null, note: `the opening stock of ${monthName(shift(ym, 1))} is not calculated yet (period lock / Calculate)` };
  return { value: r2(rows.reduce((s, r) => s + (Number(r.opening_qty) || 0) * (Number(r.opening_rate) || 0), 0)) };
}

/** The biggest changes between two months' sales lines, per customer and per item. */
function movers(cur, prev, n = 5) {
  const sum = (lines, keyOf, nameOf) => {
    const m = new Map();
    for (const l of lines) {
      const k = keyOf(l);
      const e = m.get(k) || { name: nameOf(l), sales: 0 };
      e.sales += Number(l.sales_value) || 0;
      m.set(k, e);
    }
    return m;
  };
  const pick = (keyOf, nameOf) => {
    const a = sum(cur, keyOf, nameOf);
    const b = sum(prev, keyOf, nameOf);
    const list = [...new Set([...a.keys(), ...b.keys()])].map((k) => {
      const now = a.get(k)?.sales || 0;
      const before = b.get(k)?.sales || 0;
      return { name: (a.get(k) || b.get(k)).name, sales: r2(now), sales_before: r2(before), change: r2(now - before) };
    });
    return {
      up: list.filter((x) => x.change > 0).sort((x, y) => y.change - x.change).slice(0, n),
      down: list.filter((x) => x.change < 0).sort((x, y) => x.change - y.change).slice(0, n),
    };
  };
  return {
    customers: pick((l) => l.customer_acno, (l) => l.customer || String(l.customer_acno)),
    items: pick((l) => l.itcd, (l) => l.item_name || l.product || String(l.itcd)),
  };
}

async function findingsOf(ym) {
  const { from, to } = range(ym);
  try {
    const rows = await prisma.aiFinding.groupBy({ by: ["severity"], where: { found_at: { gte: from, lte: to } }, _count: { _all: true } });
    const by = Object.fromEntries(rows.map((r) => [r.severity, r._count._all]));
    return { total: rows.reduce((s, r) => s + r._count._all, 0), high: by.high || 0, medium: by.medium || 0, low: by.low || 0 };
  } catch {
    return null;
  }
}

/** Every figure of the report for month `ym` (YYYY-MM). */
export async function monthlyFacts(ym) {
  const prevM = shift(ym, -1);
  const lyM = shift(ym, -12);
  const [cur, prev, ly] = await Promise.all([salesOf(ym), salesOf(prevM), salesOf(lyM)]);
  const [prodCur, prodPrev, prodLy] = await Promise.all([productionOf(ym), productionOf(prevM), productionOf(lyM)]);
  const [recCur, recPrev, payCur, payPrev, stockCur, stockPrev, findings] = await Promise.all([
    receivablesAt(ym),
    receivablesAt(prevM),
    payablesAt(ym),
    payablesAt(prevM),
    stockValueAt(ym),
    stockValueAt(prevM),
    findingsOf(ym),
  ]);
  const { lines: curLines, ...sales } = cur;
  const { lines: prevLines, ...salesPrev } = prev;
  const salesLy = { ...ly };
  delete salesLy.lines;
  return {
    month: monthName(ym),
    compared_with: { month_before: monthName(prevM), same_month_last_year: monthName(lyM) },
    sales: {
      this_month: sales,
      month_before: salesPrev,
      same_month_last_year: salesLy,
      vs_month_before: change(sales.sales, salesPrev.sales),
      vs_last_year: change(sales.sales, salesLy.sales),
      margin_vs_month_before: change(sales.margin, salesPrev.margin),
      note: "Sales = sale invoices + POS less sale returns; cost and margin as Customer Based Gross Margin costs them (margin % on cost).",
    },
    production: { this_month: prodCur, month_before: prodPrev, same_month_last_year: prodLy, qty_vs_month_before: change(prodCur.qty, prodPrev.qty) },
    receivables: recCur ? { month_end: recCur, month_before_end: recPrev, total_change: change(recCur.total, recPrev?.total || 0), overdue_change: change(recCur.overdue, recPrev?.overdue || 0) } : { note: "No customer account group is set in Account Settings." },
    payables: payCur ? { month_end: payCur.total, month_before_end: payPrev?.total ?? null, change: change(payCur.total, payPrev?.total || 0) } : { note: "No vendor account group is set in Account Settings." },
    stock_value: { month_end: stockCur.value, month_before_end: stockPrev.value, ...(stockCur.value != null && stockPrev.value != null ? { change: change(stockCur.value, stockPrev.value) } : {}), ...(stockCur.note ? { note: stockCur.note } : {}) },
    biggest_movers_vs_month_before: movers(curLines, prevLines),
    watch_findings: findings,
  };
}

const TASK =
  "Write the monthly management report for the company's managers from these figures. Start with a two-sentence overview, then short " +
  "sections with a bold heading each: Sales and margin, Receivables and payables, Stock and production, Biggest movers, Watch list. " +
  "Compare with the month before and the same month last year where the figures allow; name the biggest movers with their figures; " +
  "end with up to three points that need attention. Use '- ' bullets, no tables, no greeting. Leave out a section whose figures are missing.";

async function write(facts, settings) {
  const s = settings.monthlyReport;
  return aiWrite({ route: MONTHLY_ROUTE, subject: systemSubject(), task: TASK, facts, maxWords: s.maxWords, maxCap: 1200, language: s.language, title: "Monthly report" });
}

async function notifyReady(row) {
  if (row.notified_at) return;
  const headline = String(row.text || "").split("\n").find((l) => l.trim()) || "The figures are ready.";
  await emit(prisma, AI_EVENTS.monthlyReport, {
    title: `Monthly report — ${monthName(row.month)}`,
    message: headline.replace(/[*#_]/g, "").slice(0, 300),
    entity: "aiMonthlyReport",
    entityId: row.id,
    vars: { month: monthName(row.month), headline: headline.slice(0, 300) },
  });
  await prisma.aiMonthlyReport.update({ where: { id: row.id }, data: { notified_at: new Date() } });
}

/**
 * Make (or make again) the report of month `ym`.
 * @param {{ ym: string, userId?: string, useBatch?: boolean }} a
 * @returns the saved row
 */
export async function generateMonthlyReport({ ym, userId = SYSTEM_AI_USER, useBatch = false }) {
  parse(ym);
  const settings = await getAiSettings({ fresh: true });
  const facts = await monthlyFacts(ym); // not a system job: Hide off books applies
  const save = (data) =>
    runAsSystem("AI monthly report", () =>
      prisma.aiMonthlyReport.upsert({
        where: { month: ym },
        update: { ...data, generated_by: userId, notified_at: null },
        create: { month: ym, ...data, generated_by: userId },
      }),
    );
  if (useBatch && batchWanted(settings, "monthly")) {
    const r = await submitBatch({
      job: "monthly",
      route: MONTHLY_ROUTE,
      items: [{ key: ym, task: TASK, facts, maxWords: settings.monthlyReport.maxWords, maxCap: 1200, language: settings.monthlyReport.language, title: "Monthly report" }],
    });
    if (!r.skipped) return save({ status: "pending", facts, text: null, verified: null, model: null, via_batch: true });
  }
  const w = await write(facts, settings);
  const row = await save({ status: "ready", facts, text: w.text && w.verified ? w.text : null, verified: w.text ? Boolean(w.verified) : null, model: w.model || null, via_batch: false });
  await runAsSystem("AI monthly report", () => notifyReady(row));
  return row;
}

/**
 * Cron tick (every 5 minutes): make last month's report once on the day /
 * hour set on Admin → AI → Monthly report, and finish reports whose text came
 * back from a batch (or whose batch was given up — then the normal call).
 */
export async function runMonthlyReportIfDue({ now = new Date() } = {}) {
  if (!(await aiFeature(AI_PHASE4_FEATURES.monthlyReport))) return null;
  const settings = await getAiSettings({ fresh: true });
  await drainBatchResults("monthly", async (ym, r) => {
    const row = await prisma.aiMonthlyReport.findUnique({ where: { month: ym } });
    if (!row || row.status !== "pending") return;
    let text = r.text && r.verified ? r.text : null;
    let model = text ? r.model : null;
    if (!text) {
      const w = await write(row.facts, settings);
      text = w.text && w.verified ? w.text : null;
      model = w.model || null;
    }
    const saved = await runAsSystem("AI monthly report", () =>
      prisma.aiMonthlyReport.update({ where: { id: row.id }, data: { status: "ready", text, verified: text ? true : null, model } }),
    );
    await runAsSystem("AI monthly report", () => notifyReady(saved));
  });
  const p = zonedParts(now, settings.timeZone);
  const day = Number(p.dateKey.slice(8, 10));
  if (day < settings.monthlyReport.day || (day === settings.monthlyReport.day && p.hour < settings.monthlyReport.hour)) return null;
  const ym = lastMonth(settings.timeZone, now);
  if (await prisma.aiMonthlyReport.findUnique({ where: { month: ym }, select: { id: true } })) return null;
  const row = await generateMonthlyReport({ ym, useBatch: true });
  return { month: ym, status: row.status };
}

/** The list (no facts) for the page. */
export async function listMonthlyReports() {
  return prisma.aiMonthlyReport.findMany({
    orderBy: { month: "desc" },
    take: 36,
    select: { id: true, month: true, status: true, verified: true, model: true, via_batch: true, generated_by: true, created_at: true, updated_at: true },
  });
}
