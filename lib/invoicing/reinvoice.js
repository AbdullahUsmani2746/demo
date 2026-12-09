// lib/invoicing/reinvoice.js
// ============================================================
// SERVER ONLY — editing an INVOICED GRN / dispatch / return directly
// (Settings → Features → "Edit invoiced documents directly", INVOICED_EDIT_FEATURE).
//
// Only the godown changed (godownOnlyEdit below) while Settings → Features
// "Change only the godown of an invoiced document" (INVOICED_GODOWN_EDIT_FEATURE)
// is on: saved with this switch on or off, without Unlock and without
// invoicing again — the invoice stays as it is.
//
// Off (default): an invoiced document is locked until Invoicing reverses it.
// On: the normal edit (PUT /api/voucher/[type]) is allowed and, in the SAME
// transaction as the edit, the document is invoiced again under its own
// invoice number (repriceInTransaction in lib/invoicing/core.js — the very
// pricing and posting Generate uses):
//   - each edited line takes the rate / GST % (and the KG / LTR billing unit)
//     the old invoice had for that item — matched item by item, in order;
//     an acknowledged qty carries over only while the qty is unchanged;
//   - a new item takes its default rate (Sale Order / price list / last
//     purchase …); no rate → the whole save is refused;
//   - the vendor bill no / bill date stay.
// Refused up front: payments / receipts matched to the invoice (undo them on
// the Reverse dialog first — their amounts would no longer fit), and imported
// old-ERP invoices (series 'L'). Deleting stays behind Unlock in Invoicing.
// ============================================================
import prisma from "@/lib/prisma";
import { feature } from "@/lib/features/server";
import { activeKnockoffWhere, InvoicingError, repriceInTransaction } from "@/lib/invoicing/core";
import { INVOICED_EDIT_FEATURE, INVOICED_GODOWN_EDIT_FEATURE, isInvoicedMaster, kindConfig, kindForTranCode, LEGACY_SERIES } from "@/lib/invoicing/kinds";
import { isLitreUnit } from "@/lib/units/litres";
import { headerEditFields } from "@/lib/vouchers/headerEdit";

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const fail = (message) => new InvoicingError(message, 422);

/**
 * May this stored document be edited although it is invoiced?
 * → null when it is not invoiced (the normal edit), else a plan for
 *   reinvoiceAfterEdit. Throws InvoicingError (422) with the reason when not.
 * `stored` needs tran_id, tran_code, invoice_no, invoice_series, pycd.
 */
export async function planInvoicedEdit(stored) {
  const kind = kindForTranCode(stored?.tran_code);
  if (!kind || !isInvoicedMaster(stored)) return null;
  const invoiceNo = String(stored.invoice_no ?? "").trim();
  const godownEdit = await feature(INVOICED_GODOWN_EDIT_FEATURE);
  if (!(await feature(INVOICED_EDIT_FEATURE))) {
    throw fail(
      godownEdit
        ? `This document is invoiced as ${invoiceNo || "imported history"} — only its godown can be changed without unlocking; for anything else unlock it in Invoicing first.`
        : `This document is invoiced as ${invoiceNo || "imported history"} — unlock it in Invoicing first.`,
    );
  }
  if (stored.invoice_series === LEGACY_SERIES || !invoiceNo) {
    throw fail(
      godownEdit
        ? "This is an imported invoice — only its godown can be changed."
        : "This is an imported invoice — it cannot be edited.",
    );
  }
  const matched = await prisma.invoiceKnockoff.count({ where: activeKnockoffWhere(stored) });
  if (matched) {
    throw fail(
      `Invoice ${invoiceNo} has ${matched} payment${matched === 1 ? "" : "s"} matched to it — undo the match first ` +
        "(Invoicing → Reverse on this invoice → Undo match), then edit.",
    );
  }
  const lines = await prisma.transactions.findMany({
    where: { tran_id: stored.tran_id, sub_tran_id: 1, itcd: { not: null } },
    orderBy: { id: "asc" },
    select: { itcd: true, rate: true, st_rate: true, unit: true, qty: true, qty_ltr: true, ack_qty: true, gross_amount: true, st_amount: true },
  });
  return {
    kind: kind.kind,
    tran_id: stored.tran_id,
    invoiceNo,
    lines,
    total: round2(lines.reduce((s, l) => s + num(l.gross_amount) + num(l.st_amount), 0)),
  };
}

// ── Godown-only change ──────────────────────────────────────────────────────
// Moving an invoiced document to another godown changes WHERE its stock is, not
// what was billed: same party, date, links, items, quantities and packs. Such
// a save needs neither Unlock nor a new invoice (re-invoice switch on or off,
// matched payments or not; only while INVOICED_GODOWN_EDIT_FEATURE is on): only the godown is written — on the header and/or the
// lines that changed — and the invoice, its rates, its posting and its
// matches stay as they are. The edit's own checks still apply (right, period
// lock, data scope of both godowns, closed godowns, stock policy), and the
// dispatch's automatic packing issue / produce-on-dispatch vouchers follow the
// new godown. Header details that may change after invoicing
// (lib/vouchers/headerEdit.js) may change in the same save.
// Anything else changed → the normal invoiced edit (planInvoicedEdit).

// Header columns the form cannot meaningfully change, or that Invoicing owns.
const MASTER_IGNORED = new Set([
  "tran_id", "time", "check_date", "created_at", "updated_at", "user_id",
  "tr_amount", "invoice_no", "invoice_series", "bill_date", "vendor_bill_no",
]);
// Line columns Invoicing writes (writeInvoice in lib/invoicing/core.js) or that
// are worked out from the item; the godown is compared on its own.
const LINE_IGNORED = new Set([
  "id", "tran_id", "sub_tran_id", "godown", "created_at", "updated_at", "invoice_no",
  "rate", "st_rate", "additional_tax", "ack_qty", "unit", "qty_ltr",
  "gross_amount", "st_amount", "damt", "camt", "acno",
]);

const unwrap = (v) => (v && typeof v === "object" && !(v instanceof Date) && !Array.isArray(v) && "value" in v ? v.value : v);
const blank = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

function sameValue(key, a, b) {
  a = unwrap(a);
  b = unwrap(b);
  if (blank(a) || blank(b)) return blank(a) && blank(b);
  if (a instanceof Date || b instanceof Date) {
    const da = new Date(a), db = new Date(b);
    if (Number.isNaN(da.getTime()) || Number.isNaN(db.getTime())) return false;
    return key === "dated" ? dayKey(da) === dayKey(db) : da.getTime() === db.getTime();
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    const aa = Array.isArray(a) ? a : [], bb = Array.isArray(b) ? b : [];
    return aa.length === bb.length && aa.every((x, i) => sameValue(key, x, bb[i]));
  }
  if (typeof a === "boolean" || typeof b === "boolean") return Boolean(a) === Boolean(b);
  const na = Number(a), nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && String(a).trim() !== "" && String(b).trim() !== "") {
    return Math.abs(na - nb) < 1e-6;
  }
  return String(a).trim() === String(b).trim();
}

const godownOf = (v) => {
  const n = Number(unwrap(v));
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * Is this edit of an invoiced document a godown-only change?
 * `master` / `lines` = what the edit would write (normalized header, mapped
 * sub_tran_id=1 lines). → null when anything else changed, else
 * { master: header columns to write, lines: [{ id, godown }], fromGodown }.
 */
export async function godownOnlyEdit({ tranId, tranCode, master, lines, deductions = [] }) {
  if (!(await feature(INVOICED_GODOWN_EDIT_FEATURE))) return null;
  if ((deductions ?? []).length) return null;
  const [stored, storedLines] = await Promise.all([
    prisma.transactionsMaster.findUnique({ where: { tran_id: tranId } }),
    prisma.transactions.findMany({ where: { tran_id: tranId, sub_tran_id: 1 }, orderBy: { id: "asc" } }),
  ]);
  if (!stored || storedLines.length !== lines.length) return null;

  const headerFree = new Set(headerEditFields(tranCode).map((f) => f.name));
  const masterData = {};
  for (const [key, value] of Object.entries(master)) {
    if (MASTER_IGNORED.has(key) || !(key in stored)) continue;
    if (key === "godown") {
      if (godownOf(value) !== godownOf(stored.godown)) masterData.godown = godownOf(value);
      continue;
    }
    if (sameValue(key, value, stored[key])) continue;
    if (!headerFree.has(key)) return null;
    masterData[key] = value;
  }

  const lineGodowns = [];
  for (let i = 0; i < lines.length; i++) {
    const next = lines[i], old = storedLines[i];
    for (const [key, value] of Object.entries(next)) {
      if (LINE_IGNORED.has(key) || !(key in old)) continue;
      if (!sameValue(key, value, old[key])) return null;
    }
    // As the normal save would store it: the line's godown as the form sends it.
    const g = godownOf(next.godown);
    if (g !== godownOf(old.godown)) lineGodowns.push({ id: old.id, godown: g });
  }

  return { master: masterData, lines: lineGodowns, fromGodown: godownOf(stored.godown) };
}

/** Writes a godown-only change (inside the edit's transaction). → the updated header. */
export async function applyGodownOnlyEdit(tx, tranId, plan) {
  const updated = Object.keys(plan.master).length
    ? await tx.transactionsMaster.update({ where: { tran_id: tranId }, data: plan.master })
    : await tx.transactionsMaster.findUnique({ where: { tran_id: tranId } });
  for (const { id, godown } of plan.lines) {
    await tx.transactions.update({ where: { id }, data: { godown } });
  }
  // The document's other rows that carried the old header godown follow it.
  if (plan.master.godown !== undefined && plan.fromGodown != null) {
    await tx.transactions.updateMany({
      where: { tran_id: tranId, sub_tran_id: { not: 1 }, godown: plan.fromGodown },
      data: { godown: plan.master.godown },
    });
  }
  return updated;
}

/** Old invoice line → what the new line with the same item carries over. */
function carryOver(old, line, kind) {
  const out = { line_id: line.id, rate: num(old.rate), st_rate: num(old.st_rate) };
  // The KG / LTR billing unit chosen on the invoice — only where the invoice may choose it.
  if (kindConfig(kind)?.unitSwitch) {
    const oldLtr = isLitreUnit(old.unit);
    out.unit = oldLtr ? "LTR" : "KG";
    if (oldLtr && num(old.qty) > 0 && num(old.qty_ltr) > 0) out.density = num(old.qty) / num(old.qty_ltr);
  }
  // Acknowledged qty: only while the physical qty is the same.
  if (old.ack_qty != null && Math.abs(num(old.qty) - num(line.qty)) < 1e-6) out.ack_qty = num(old.ack_qty);
  return out;
}

/**
 * Inside the edit's transaction, after its lines were written: re-check under
 * the row lock (still the same invoice, still nothing matched), then price and
 * post the document again. Returns a line for the save's warnings.
 */
export async function reinvoiceAfterEdit(tx, plan, session) {
  const [row] = await tx.$queryRaw`
    SELECT tran_id, invoice_no, pycd FROM "TRANSACTIONS_MASTER" WHERE tran_id = ${plan.tran_id} FOR UPDATE`;
  if (String(row?.invoice_no ?? "").trim() !== plan.invoiceNo) {
    throw fail("The invoice changed while you were editing — open the document again.");
  }
  const matched = await tx.invoiceKnockoff.count({ where: activeKnockoffWhere({ ...row, tran_id: plan.tran_id }) });
  if (matched) throw fail(`A payment was matched to invoice ${plan.invoiceNo} meanwhile — undo the match first.`);

  const newLines = await tx.transactions.findMany({
    where: { tran_id: plan.tran_id, sub_tran_id: 1, itcd: { not: null } },
    orderBy: { id: "asc" },
    select: { id: true, itcd: true, qty: true },
  });
  const pool = new Map();
  for (const old of plan.lines) {
    if (!pool.has(old.itcd)) pool.set(old.itcd, []);
    pool.get(old.itcd).push(old);
  }
  const lines = [];
  for (const line of newLines) {
    const old = pool.get(line.itcd)?.shift();
    if (old) lines.push(carryOver(old, line, plan.kind));
  }

  let totals;
  try {
    totals = await repriceInTransaction(tx, plan.kind, plan.tran_id, { invoiceNo: plan.invoiceNo, lines }, session);
  } catch (err) {
    if (err instanceof InvoicingError && /^No rate for/.test(err.message)) {
      throw fail(`${err.message.replace(/ — enter one$/, "")} on invoice ${plan.invoiceNo} — reverse it in Invoicing and invoice it again with the rate.`);
    }
    throw err;
  }
  const after = round2(totals.total);
  return after === plan.total
    ? `Invoice ${plan.invoiceNo} kept its total ${after.toLocaleString("en-US")}.`
    : `Invoice ${plan.invoiceNo} re-priced: ${plan.total.toLocaleString("en-US")} → ${after.toLocaleString("en-US")}.`;
}
