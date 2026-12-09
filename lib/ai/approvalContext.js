// lib/ai/approvalContext.js — the facts box on an approval (feature
// ai.approvalSummary). SERVER ONLY. Worked out by the ERP, shown without AI;
// the AI may only put them into two lines ("Summarise", lib/ai/write.js).
//
// Access: the request is first opened through the Approvals API AS THE PERSON
// (/api/approvals/requests/[id] — only approvers, the requester or chain
// watchers may see it); a customer's figures come from getAccountPosition()
// under the person's own sales scope; everything is read through `prisma`
// (Hide off books applies). Nothing is written.
//
//   customer (sale order / voucher with a customer)
//     balance · overdue · oldest open invoice (days past due) · credit limit /
//     left · average days to pay (knock-offs in the look-back) · this
//     document against the party's usual size of the same kind
//   vendor (purchase documents)
//     balance · per item: this rate against the vendor's own average rate and
//     every vendor's average in the look-back
//   HR advance / loan
//     amount / instalment asked · the employee's other open advances / loans
//     and what is left on them · repayments made so far · loans settled
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { getAccountPosition } from "@/lib/accounts/position";
import { internalGet, ToolError } from "@/lib/ai/tools/shared";

const val = (v) => (v && typeof v === "object" && !(v instanceof Date) ? v.value ?? v.label ?? null : v);
const num = (v) => {
  const n = Number(val(v));
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const ratio = (a, b) => (b ? r2(a / b) : null);

function lineValue(l) {
  const amount = num(l?.amount) || num(l?.gross_amount) || num(l?.damt) || num(l?.camt);
  return amount || num(l?.qty) * num(l?.rate);
}

/** The party's usual voucher size of one kind in the look-back (sub_tran_id 3 control rows left out). */
async function usualVoucherSize(acno, tranCode, since, excludeTranId) {
  const [r] = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS n, AVG(x.amt)::float8 AS avg, MAX(x.amt)::float8 AS max
      FROM (
        SELECT tm.tran_id, GREATEST(SUM(COALESCE(t.damt, 0)), SUM(COALESCE(t.camt, 0))) AS amt
          FROM "TRANSACTIONS_MASTER" tm
          JOIN "Transactions" t ON t.tran_id = tm.tran_id
         WHERE tm.pycd = ${acno} AND tm.tran_code = ${tranCode} AND tm.dated >= ${since}
           AND COALESCE(t.sub_tran_id, 1) <> 3
           ${excludeTranId ? Prisma.sql`AND tm.tran_id <> ${excludeTranId}` : Prisma.empty}
         GROUP BY tm.tran_id
      ) x`;
  return { count: Number(r?.n) || 0, average: r2(r?.avg), largest: r2(r?.max) };
}

/** The customer's usual order size of one category in the look-back. */
async function usualOrderSize(acno, category, since, excludeOrderNo) {
  const [r] = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS n, AVG(x.amt)::float8 AS avg, MAX(x.amt)::float8 AS max
      FROM (
        SELECT o.order_no, SUM(COALESCE(d.amount, COALESCE(d.qty, 0) * COALESCE(d.rate, 0))) AS amt
          FROM "OrderMaster" o
          JOIN "OrderDetail" d ON d.order_no = o.order_no
         WHERE o.party_code = ${acno} AND o.order_catagory = ${category} AND o.dated >= ${since}
           ${excludeOrderNo ? Prisma.sql`AND o.order_no <> ${excludeOrderNo}` : Prisma.empty}
         GROUP BY o.order_no
      ) x`;
  return { count: Number(r?.n) || 0, average: r2(r?.avg), largest: r2(r?.max) };
}

/** Weighted average days from invoice to the receipt that settled it (knock-offs). */
async function averageDaysToPay(acno, since) {
  const [r] = await prisma.$queryRaw`
    SELECT (SUM(k.allocated_amount * GREATEST(0, src.dated::date - inv.dated::date)) / NULLIF(SUM(k.allocated_amount), 0))::float8 AS days,
           COUNT(*)::int AS n
      FROM "INVOICE_KNOCKOFF" k
      JOIN "TRANSACTIONS_MASTER" src ON src.tran_id = k.source_tran_id
      JOIN "TRANSACTIONS_MASTER" inv ON inv.tran_id = k.invoice_tran_id
     WHERE k.invoice_party_acno = ${acno} AND k.reversed_at IS NULL AND src.dated >= ${since}`;
  return { days: r?.days == null ? null : Math.round(Number(r.days)), matches: Number(r?.n) || 0 };
}

/** Average purchase rate of items (tran_code 4), this vendor and every vendor. */
async function purchaseRates(itcds, vendor, since) {
  if (!itcds.length) return new Map();
  const rows = await prisma.$queryRaw`
    SELECT t.itcd,
           (SUM(CASE WHEN tm.pycd = ${vendor} THEN t.rate * t.qty END) / NULLIF(SUM(CASE WHEN tm.pycd = ${vendor} THEN t.qty END), 0))::float8 AS vendor_avg,
           COUNT(CASE WHEN tm.pycd = ${vendor} THEN 1 END)::int AS vendor_lines,
           (SUM(t.rate * t.qty) / NULLIF(SUM(t.qty), 0))::float8 AS all_avg,
           COUNT(*)::int AS all_lines
      FROM "Transactions" t
      JOIN "TRANSACTIONS_MASTER" tm ON tm.tran_id = t.tran_id
     WHERE tm.tran_code = 4 AND tm.dated >= ${since} AND t.itcd IN (${Prisma.join(itcds)})
       AND COALESCE(t.sub_tran_id, 1) <> 3 AND COALESCE(t.rate, 0) > 0 AND COALESCE(t.qty, 0) > 0
     GROUP BY t.itcd`;
  return new Map(rows.map((r) => [Number(r.itcd), r]));
}

async function itemNames(itcds) {
  if (!itcds.length) return new Map();
  const items = await prisma.item.findMany({ where: { itcd: { in: itcds } }, select: { itcd: true, item: true, code: true } });
  return new Map(items.map((i) => [i.itcd, `${i.code ? `${i.code} · ` : ""}${i.item || i.itcd}`]));
}

const PURCHASE_CODES = new Set([4, 9]);
const isPurchaseDoc = (docType, tranCode) => PURCHASE_CODES.has(Number(tranCode)) || /purchase|grn|po\b/i.test(String(docType || ""));

/** The document behind a request id: { party, tranCode, category, value, lines, ownId, label } or an HR loan. */
async function loadDocument(id) {
  const so = /^so-(\d+)$/i.exec(String(id));
  if (so) {
    const order = await prisma.orderMaster.findUnique({ where: { order_no: Number(so[1]) }, include: { orderDetails: true } });
    if (!order) throw new ToolError("Sale order not found.");
    const lines = order.orderDetails.map((d) => ({ itcd: d.itcd, qty: d.qty, rate: d.rate, amount: d.amount }));
    return { kind: "order", party: order.party_code, category: order.order_catagory, value: lines.reduce((s, l) => s + lineValue(l), 0), lines, ownOrder: order.order_no, docType: "saleOrder" };
  }
  const req = await prisma.approvalRequest.findUnique({ where: { id: Number(id) } });
  if (!req) throw new ToolError("Approval request not found.");
  if (req.kind === "hr") return { kind: "hr", request: req };
  const payload = req.payload || {};
  const master = payload.master || {};
  const lines = (payload.lines || []).filter((l) => l && typeof l === "object");
  const tranCode = Number(val(master.tran_code)) || req.tran_code || null;
  const party = Number(val(master.pycd) ?? val(master.party_code)) || null;
  const category = Number(val(master.order_catagory)) || null;
  return {
    kind: req.kind === "order" ? "order" : "voucher",
    party,
    tranCode,
    category,
    docType: req.doc_type,
    value: lines.reduce((s, l) => s + lineValue(l), 0),
    lines: lines.map((l) => ({ itcd: Number(val(l.itcd)) || null, qty: num(l.qty), rate: num(l.rate), amount: lineValue(l) })),
    ownTran: req.action === "update" ? Number(req.target_id) || null : null,
    ownOrder: req.kind === "order" && req.action === "update" ? Number(req.target_id) || null : null,
  };
}

async function hrFacts(req) {
  const loan = await prisma.hrLoan.findFirst({ where: { approval_request_id: req.id }, include: { employee: { select: { id: true, firstName: true, surname: true } } } });
  if (!loan) return { supported: false, title: "No figures for this kind of request", items: [] };
  const others = await prisma.hrLoan.findMany({
    where: { employee_id: loan.employee_id, id: { not: loan.id } },
    select: { id: true, kind: true, amount: true, status: true, disbursed_on: true, recoveries: { select: { amount: true } } },
  });
  const open = others.filter((l) => l.status === "active");
  const repaid = (l) => l.recoveries.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const outstanding = open.filter((l) => l.disbursed_on).reduce((s, l) => s + Math.max(0, (Number(l.amount) || 0) - repaid(l)), 0);
  const repayments = others.flatMap((l) => l.recoveries);
  const name = `${loan.employee?.firstName || ""} ${loan.employee?.surname || ""}`.trim();
  const items = [
    { label: `${loan.kind === "ADVANCE" ? "Advance" : "Loan"} asked`, value: r2(loan.amount) },
    { label: "Instalment", value: r2(loan.installment) },
    { label: "Months to repay", value: loan.installment ? Math.ceil(loan.amount / loan.installment) : null },
    { label: "Other open advances / loans", value: open.length },
    { label: "Still to repay on them", value: r2(outstanding), tone: outstanding > 0 ? "warn" : null },
    { label: "Repayments made so far", value: repayments.length },
    { label: "Amount repaid so far", value: r2(repayments.reduce((s, r) => s + (Number(r.amount) || 0), 0)) },
    { label: "Loans settled", value: others.filter((l) => l.status === "settled").length },
  ];
  return { supported: true, title: `${name || "Employee"} — advances and loans`, items };
}

/**
 * The facts of one approval request, as the person may see them.
 *   ctx = { session, cookie, origin, settings } (lib/ai/tools/shared.js)
 *   id  = the Approvals id (a number, or "so-<order no>")
 * → { id, supported, title, items: [{ label, value, tone? }], rows?: [...] }
 */
export async function approvalContext(ctx, id) {
  // The Approvals API decides who may see the request (403 → refused).
  await internalGet(ctx, `/api/approvals/requests/${encodeURIComponent(String(id))}`);
  const lookback = ctx.settings.approvalSummary.lookbackDays;
  const since = new Date(Date.now() - lookback * 86_400_000);
  const doc = await loadDocument(id);

  if (doc.kind === "hr") return { id: String(id), lookbackDays: lookback, ...(await hrFacts(doc.request)) };
  if (!doc.party) return { id: String(id), supported: false, title: "This request has no customer or vendor", items: [{ label: "Document value", value: r2(doc.value) }] };

  const pos = await getAccountPosition(doc.party, ctx.session);
  if (!pos) return { id: String(id), supported: false, title: "The party's figures are not available to you", items: [] };

  const items = [];
  const rows = [];
  items.push({ label: "This document", value: r2(doc.value) });
  if (pos.kind === "customer" || (!isPurchaseDoc(doc.docType, doc.tranCode) && pos.kind !== "vendor")) {
    const [usual, pay] = await Promise.all([
      doc.kind === "order" && doc.category ? usualOrderSize(doc.party, doc.category, since, doc.ownOrder) : doc.tranCode ? usualVoucherSize(doc.party, doc.tranCode, since, doc.ownTran) : null,
      averageDaysToPay(doc.party, since),
    ]);
    items.push({ label: "Balance now", value: r2(pos.balance) });
    if (pos.overdue != null) items.push({ label: "Overdue", value: r2(pos.overdue), tone: pos.overdue > 0.5 ? "bad" : null });
    if (pos.open?.oldestDays) items.push({ label: "Oldest open invoice (days)", value: pos.open.oldestDays, tone: pos.crDays != null && pos.open.oldestDays > pos.crDays ? "bad" : null });
    if (pos.crDays != null) items.push({ label: "Credit days", value: pos.crDays });
    if (pos.crLimit != null) {
      items.push({ label: "Credit limit", value: r2(pos.crLimit) });
      items.push({ label: "Credit left before this", value: r2(pos.creditLeft), tone: pos.creditLeft < doc.value ? "bad" : null });
    }
    if (pay.days != null) items.push({ label: "Usually pays in (days)", value: pay.days });
    if (usual?.count) {
      items.push({ label: `Usual size (${usual.count} in ${lookback} days)`, value: usual.average });
      items.push({ label: "This against usual", value: ratio(doc.value, usual.average) == null ? null : `${ratio(doc.value, usual.average)}×`, tone: ratio(doc.value, usual.average) > 2 ? "warn" : null });
    }
    return { id: String(id), supported: true, title: `${pos.acname} — customer`, party: { acno: pos.acno, name: pos.acname }, lookbackDays: lookback, items, rows };
  }

  // Vendor / purchase
  items.push({ label: "Balance now", value: r2(pos.balance) });
  const itcds = [...new Set(doc.lines.map((l) => l.itcd).filter(Boolean))];
  const [rates, names] = await Promise.all([purchaseRates(itcds, doc.party, since), itemNames(itcds)]);
  for (const l of doc.lines) {
    if (!l.itcd || !l.rate) continue;
    const r = rates.get(l.itcd);
    const vAvg = r?.vendor_avg == null ? null : r2(r.vendor_avg);
    const aAvg = r?.all_avg == null ? null : r2(r.all_avg);
    rows.push({
      item: names.get(l.itcd) || String(l.itcd),
      rate: r2(l.rate),
      vendor_average: vAvg,
      vendor_lines: Number(r?.vendor_lines) || 0,
      all_vendors_average: aAvg,
      vs_vendor_pct: vAvg ? r2(((l.rate - vAvg) / vAvg) * 100) : null,
      vs_all_pct: aAvg ? r2(((l.rate - aAvg) / aAvg) * 100) : null,
    });
  }
  return { id: String(id), supported: true, title: `${pos.acname} — vendor`, party: { acno: pos.acno, name: pos.acname }, lookbackDays: lookback, items, rows };
}
