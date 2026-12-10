// lib/ai/whatIf.js — what-if estimates (feature ai.whatIf). Worked out by the
// ERP, never by the AI: the What-if Estimate report (lib/reports/aiWhatIf.js)
// and the chat tool "what_if" (which runs that report as the person) read it.
//
// Base = the average month of the last N full months (Admin → AI → What-if)
// of the Customer Based Gross Margin figures (lib/reports/customerMargin.js —
// sales, sales qty and cost per customer × item, the ERP's own cost rates).
// Each scenario kind below says what changes and what is assumed; nothing
// else moves. An estimate — nothing is saved or posted.
import { getCustomerMarginReport } from "@/lib/reports/customerMargin";
import prisma from "@/lib/prisma";
import { historyMonths } from "@/lib/ai/forecast";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** The scenario kinds — the one list (report filter, tool input, Admin text). */
export const WHAT_IF_KINDS = [
  {
    kind: "price",
    label: "Selling price changes by %",
    input: "percent",
    assumption: "The quantity sold and the cost stay as they were; only the selling price moves by the percent.",
  },
  {
    kind: "purchase_rate",
    label: "Purchase / cost rate changes by %",
    input: "percent",
    assumption: "The whole cost rate of the items (as Customer Based Gross Margin costs them) moves by the percent; selling prices and quantities stay as they were.",
  },
  {
    kind: "sales_qty",
    label: "Sales quantity changes by %",
    input: "percent",
    assumption: "Selling price and cost rate per unit stay as they were; sales and cost move with the quantity.",
  },
  {
    kind: "payment_days",
    label: "Customers pay N days later (minus = earlier)",
    input: "days",
    assumption: "Sales stay as they were; each day customers pay later ties up one day of their average sales in receivables (cash effect = average daily sales × days).",
  },
];
export const whatIfKind = (k) => WHAT_IF_KINDS.find((x) => x.kind === k) || null;

/**
 * @param {object} o
 *   kind       one of WHAT_IF_KINDS
 *   percent    for price / purchase_rate / sales_qty (−90 … 500)
 *   days       for payment_days (−365 … 365)
 *   months     base period (1–12 full months)
 *   item       one itcd (optional) · category ItemCategory id (optional)
 *   customers  acno list (optional — also the person's data scope)
 * @returns {{ rows: object[], summary: object }}
 */
export async function whatIfRows({ kind, percent = 0, days = 0, months = 3, item = null, category = null, customers = null, asOf = new Date() } = {}) {
  const def = whatIfKind(kind);
  if (!def) throw Object.assign(new Error(`Unknown scenario "${kind}". Use one of: ${WHAT_IF_KINDS.map((k) => k.kind).join(", ")}.`), { status: 400 });
  const pct = Math.max(-90, Math.min(500, Number(percent) || 0));
  const dd = Math.max(-365, Math.min(365, Math.round(Number(days) || 0)));
  const hist = historyMonths(months, asOf);
  const dateFrom = new Date(Number(hist[0].slice(0, 4)), Number(hist[0].slice(5, 7)) - 1, 1, 0, 0, 0, 0);
  const last = hist[hist.length - 1];
  const dateTo = new Date(Number(last.slice(0, 4)), Number(last.slice(5, 7)), 0, 23, 59, 59, 999);
  const periodDays = Math.round((dateTo - dateFrom) / 86_400_000);

  const { data } = await getCustomerMarginReport({ dateFrom, dateTo, ...(item ? { item: String(item) } : {}) });
  let lines = data || [];
  if (customers?.length) {
    const allow = new Set(customers.map(Number));
    lines = lines.filter((l) => allow.has(Number(l.customer_acno)));
  }
  if (category) {
    const ids = lines.map((l) => Number(l.itcd)).filter(Boolean);
    const inCat = new Set(
      (await prisma.item.findMany({ where: { itcd: { in: [...new Set(ids)] }, ic_id: Number(category) }, select: { itcd: true } })).map((i) => i.itcd),
    );
    lines = lines.filter((l) => inCat.has(Number(l.itcd)));
  }

  const per = months; // to an average month
  const byKey = new Map();
  const customerView = kind === "payment_days";
  for (const l of lines) {
    const key = customerView ? Number(l.customer_acno) : Number(l.itcd);
    const e = byKey.get(key) || { key, code: customerView ? String(l.customer_acno) : l.product, name: customerView ? l.customer : l.item_name || "", qty: 0, sales: 0, cost: 0 };
    e.qty += Number(l.qty) || 0;
    e.sales += Number(l.sales_value) || 0;
    e.cost += Number(l.cost_value) || 0;
    byKey.set(key, e);
  }

  const f = 1 + pct / 100;
  const rows = [];
  const tot = { qty: 0, qty_new: 0, sales: 0, sales_new: 0, cost: 0, cost_new: 0, cash_effect: 0 };
  for (const e of byKey.values()) {
    const qty = e.qty / per;
    const sales = e.sales / per;
    const cost = e.cost / per;
    let qtyNew = qty;
    let salesNew = sales;
    let costNew = cost;
    let cash = 0;
    if (kind === "price") salesNew = sales * f;
    else if (kind === "purchase_rate") costNew = cost * f;
    else if (kind === "sales_qty") {
      qtyNew = qty * f;
      salesNew = sales * f;
      costNew = cost * f;
    } else if (kind === "payment_days") cash = (e.sales / periodDays) * dd;
    const margin = sales - cost;
    const marginNew = salesNew - costNew;
    rows.push({
      ...(customerView ? { acno: e.key } : { itcd: e.key }),
      code: e.code,
      name: e.name,
      qty: r2(qty),
      qty_new: r2(qtyNew),
      sales: r2(sales),
      sales_new: r2(salesNew),
      cost: r2(cost),
      cost_new: r2(costNew),
      margin: r2(margin),
      margin_new: r2(marginNew),
      margin_change: r2(marginNew - margin),
      margin_pct: cost ? r2((margin / cost) * 100) : null,
      margin_pct_new: costNew ? r2((marginNew / costNew) * 100) : null,
      daily_sales: r2(e.sales / periodDays),
      cash_effect: r2(cash),
    });
    tot.qty += qty;
    tot.qty_new += qtyNew;
    tot.sales += sales;
    tot.sales_new += salesNew;
    tot.cost += cost;
    tot.cost_new += costNew;
    tot.cash_effect += cash;
  }
  rows.sort((a, b) => (customerView ? Math.abs(b.cash_effect) - Math.abs(a.cash_effect) : Math.abs(b.margin_change) - Math.abs(a.margin_change)));
  const margin = tot.sales - tot.cost;
  const marginNew = tot.sales_new - tot.cost_new;
  return {
    rows,
    summary: {
      scenario: def.label,
      change: def.input === "days" ? `${dd} days` : `${pct}%`,
      assumption: def.assumption,
      basePeriod: `${hist[0]} to ${last} (average month of ${months})`,
      salesBase: r2(tot.sales),
      salesNew: r2(tot.sales_new),
      costBase: r2(tot.cost),
      costNew: r2(tot.cost_new),
      marginBase: r2(margin),
      marginNew: r2(marginNew),
      marginChange: r2(marginNew - margin),
      marginPctBase: tot.cost ? r2((margin / tot.cost) * 100) : 0,
      marginPctNew: tot.cost_new ? r2((marginNew / tot.cost_new) * 100) : 0,
      cashEffect: r2(tot.cash_effect),
    },
  };
}
