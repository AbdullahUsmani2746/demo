import prisma from "@/lib/prisma";
import { docNoOf, kindForTranCode } from "@/lib/invoicing/kinds";

// ============================================================
// Account Ledger Summary — the Account Ledger with the items of every Sale /
// Purchase Invoice and Return shown as columns (Code, Item, Rate, Qty, Unit,
// ST, Amount), plus the voucher's narration and its total ST Amount.
// Summary (default): one row per voucher; Detailed: one row per voucher line
// (the Account Ledger's "Detail" option, lib/reports/ledgerDetail.js).
// Same report as Eastland's, laid out for the wide report engine:
//
//   · a voucher split per invoice (a receipt paying three invoices) shows
//     once per account — Debit / Credit added up, invoice numbers listed
//     together, the balance of its last line (mergeVoucherLines);
//   · an invoice with several items: its own row carries the first item and
//     the Debit / Credit / Balance, each further item is a row under it with
//     only the item columns (expandItemRows). Every row keeps tran_id +
//     tran_code, so each one opens the voucher.
//
// Item figures match the Account Ledger's item narration: a LTR line's qty is
// its litres; Ack Qty = the acknowledged qty billed (else the qty);
// Amount = gross (else rate × qty) + ST. GRN / DC No = the invoiced
// document's own number (GRN no, dispatch no, return no — docNoOf), Manual
// No = its paper-book number (Manual GRN No / Manual DC No); packs =
// the line's No of Pack × Qty per Pack in its Packing Material.
// ============================================================

const ITEM_TYPES = new Set(["Sale Invoice", "Purchase Invoice", "Sale Return", "Purchase Return"]);

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Item lines of the invoice / return rows, keyed by tran_id (one query). */
async function itemLinesByTran(rows) {
  const tranIds = [
    ...new Set(rows.filter((r) => ITEM_TYPES.has(r.tran_type) && r.tran_id).map((r) => Number(r.tran_id))),
  ];
  if (!tranIds.length) return new Map();
  const masters = await prisma.transactionsMaster.findMany({
    where: { tran_id: { in: tranIds } },
    select: { tran_id: true, tran_code: true, grn_no: true, dispatch_no: true, dispatch_part: true, vr_no: true, manual_no: true },
  });
  const docNo = new Map(masters.map((m) => [m.tran_id, docNoOf(m, kindForTranCode(m.tran_code)?.kind)]));
  // The paper-book number (Manual GRN No / Manual DC No — TransactionsMaster.manual_no)
  const manualNo = new Map(masters.map((m) => [m.tran_id, String(m.manual_no ?? "").trim() || null]));
  const lines = await prisma.transactions.findMany({
    where: { tran_id: { in: tranIds }, sub_tran_id: 1, itcd: { not: null } },
    select: {
      tran_id: true,
      invoice_no: true,
      qty: true,
      qty_ltr: true,
      ack_qty: true,
      unit: true,
      rate: true,
      st_amount: true,
      gross_amount: true,
      no_of_pack: true,
      qty_per_pack: true,
      itemDetails: { select: { code: true, item: true } },
      packingDetails: { select: { item: true } },
    },
    orderBy: { id: "asc" },
  });
  const byTran = new Map();
  for (const l of lines) {
    const isLtr = String(l.unit || "").toUpperCase() === "LTR";
    const qty = Number(isLtr ? l.qty_ltr : l.qty) || 0;
    const st = Number(l.st_amount) || 0;
    const gross = l.gross_amount != null ? Number(l.gross_amount) : (Number(l.rate) || 0) * qty;
    const item = {
      item_code: l.itemDetails?.code ?? "",
      item_name: l.itemDetails?.item ?? "",
      item_doc_no: docNo.get(l.tran_id) ?? null,
      item_manual_no: manualNo.get(l.tran_id) ?? null,
      item_no_of_pack: l.no_of_pack == null ? null : round2(l.no_of_pack),
      item_packing: l.packingDetails?.item ?? "",
      item_qty_per_pack: l.qty_per_pack == null ? null : round2(l.qty_per_pack),
      item_rate: l.rate == null ? null : round2(l.rate),
      item_qty: round2(qty),
      // Acknowledged qty the invoice was billed on (Invoicing; same unit as
      // Qty) — none entered = the qty itself.
      item_ack_qty: round2(l.ack_qty != null ? Number(l.ack_qty) : qty),
      item_unit: isLtr ? "LTR" : "KG",
      item_st: round2(st),
      item_amount: round2(gross + st),
      // internal: which invoice of a split voucher this line was billed on
      // (expandItemRows pairs it with that invoice's ledger row; not shown)
      _inv: String(l.invoice_no ?? "").trim() || null,
    };
    if (!byTran.has(l.tran_id)) byTran.set(l.tran_id, []);
    byTran.get(l.tran_id).push(item);
  }
  return byTran;
}

/**
 * One row per voucher and account: the lines of a voucher split per invoice
 * are added up and sit where the voucher's last line was (its balance).
 */
export function mergeVoucherLines(rows) {
  const lastIndex = new Map();
  rows.forEach((r, i) => {
    if (!r.isOpening && r.tran_id) lastIndex.set(`${r.acno}|${r.tran_id}`, i);
  });

  const merged = new Map();
  rows.forEach((r) => {
    if (r.isOpening || !r.tran_id) return;
    const key = `${r.acno}|${r.tran_id}`;
    const m = merged.get(key);
    if (!m) {
      merged.set(key, { ...r, _invoices: [r.detail_invoice_no].filter(Boolean), _narrations: [r.narration].filter(Boolean) });
      return;
    }
    if (r.narration && !m._narrations.includes(r.narration)) m._narrations.push(r.narration);
    m.debit = round2((Number(m.debit) || 0) + (Number(r.debit) || 0));
    m.credit = round2((Number(m.credit) || 0) + (Number(r.credit) || 0));
    if (r.detail_invoice_no && !m._invoices.includes(r.detail_invoice_no)) m._invoices.push(r.detail_invoice_no);
  });

  const out = [];
  rows.forEach((r, i) => {
    if (r.isOpening || !r.tran_id) return out.push(r);
    const key = `${r.acno}|${r.tran_id}`;
    if (lastIndex.get(key) !== i) return; // folded into this voucher's row
    const { _invoices, _narrations, ...m } = merged.get(key);
    out.push({ ...m, detail_invoice_no: _invoices.join(", ") || null, narration: _narrations.join(" · "), balance: r.balance });
  });
  return out;
}

/**
 * Item columns on invoice / return rows; one extra row per further item. The
 * voucher row also carries st_amount = the invoice's total ST. In the
 * Detailed view a voucher may have several rows per account: only its first
 * carries the items and the ST.
 */
export async function expandItemRows(rows) {
  const byTran = await itemLinesByTran(rows);

  // A voucher billed as several invoices has one row per invoice for the
  // party (Detailed view): each item goes on the row of its own invoice —
  // by invoice no, else by the row's amount = the item's amount. Items that
  // match no row stay on the first row, as before.
  const rowsOf = new Map();
  rows.forEach((r, i) => {
    if (!ITEM_TYPES.has(r.tran_type) || !r.tran_id) return;
    const key = `${r.acno}|${r.tran_id}`;
    if (!rowsOf.has(key)) rowsOf.set(key, []);
    rowsOf.get(key).push(i);
  });
  const itemsAt = new Map(); // row index → its items (split vouchers only)
  for (const [key, idx] of rowsOf) {
    const all = byTran.get(Number(rows[idx[0]].tran_id));
    if (idx.length < 2 || !all?.length) continue;
    const left = [...all];
    const take = (i, pred) => {
      const got = left.filter(pred);
      if (!got.length) return;
      itemsAt.set(i, [...(itemsAt.get(i) || []), ...got]);
      got.forEach((g) => left.splice(left.indexOf(g), 1));
    };
    idx.forEach((i) => {
      const inv = String(rows[i].detail_invoice_no ?? "").trim();
      if (inv) take(i, (it) => it._inv === inv);
    });
    idx.forEach((i) => {
      if (itemsAt.has(i)) return;
      const amt = round2(Number(rows[i].debit) || Number(rows[i].credit) || 0);
      const one = left.find((it) => amt && it.item_amount === amt);
      if (one) take(i, (it) => it === one);
    });
    if (left.length) itemsAt.set(idx[0], [...left, ...(itemsAt.get(idx[0]) || [])]);
    idx.forEach((i) => { if (!itemsAt.has(i)) itemsAt.set(i, []); });
  }
  const strip = ({ _inv, ...item }) => item;

  const done = new Set();
  const out = [];
  for (const [ri, r] of rows.entries()) {
    const key = `${r.acno}|${r.tran_id}`;
    if (itemsAt.has(ri)) {
      const items = itemsAt.get(ri).map(strip);
      if (!items.length) { out.push(r); continue; }
      const st_amount = round2(items.reduce((s, i) => s + (Number(i.item_st) || 0), 0));
      out.push({ ...r, ...items[0], st_amount });
      for (const item of items.slice(1)) {
        out.push({ tran_id: r.tran_id, tran_code: r.tran_code, acno: r.acno, acname: r.acname, item_line: true, ...item });
      }
      continue;
    }
    const items = ITEM_TYPES.has(r.tran_type) && !done.has(key) ? byTran.get(Number(r.tran_id))?.map(strip) : null;
    if (!items?.length) {
      out.push(r);
      continue;
    }
    done.add(key);
    const st_amount = round2(items.reduce((s, i) => s + (Number(i.item_st) || 0), 0));
    out.push({ ...r, ...items[0], st_amount });
    for (const item of items.slice(1)) {
      // Continuation row: only the item; the amounts stay on the voucher row.
      out.push({
        tran_id: r.tran_id,
        tran_code: r.tran_code,
        acno: r.acno,
        acname: r.acname,
        item_line: true,
        ...item,
      });
    }
  }
  return out;
}

// Narration of each row. A line whose own narration is empty or only the
// system's "Auto Entry" / "ST Auto Entry" (the party / tax line of a voucher)
// takes its parent's: the voucher's other lines' narrations (the lines the
// user keyed), else the voucher header's remarks, else the document and the
// party it was with (e.g. "Sale Invoice 1305 — <customer>").
const AUTO_TEXT = /\b(?:ST\s+)?Auto\s+Entry\b/gi;
const ownText = (s) => String(s ?? "").replace(AUTO_TEXT, " ").replace(/\s+/g, " ").trim();

export async function fillParentNarrations(rows) {
  const needHeader = new Set();
  const fromLines = (r) =>
    [...new Set((r.transactions || []).map((c) => ownText(c.line_narration)).filter(Boolean))].join(" · ");
  for (const r of rows) {
    if (r.isOpening || !r.tran_id) continue;
    const own = ownText(r.narration);
    if (own) {
      r.narration = own;
      continue;
    }
    const parent = fromLines(r);
    if (parent) r.narration = parent;
    else {
      r.narration = "";
      needHeader.add(Number(r.tran_id));
    }
  }
  if (needHeader.size) {
    const masters = await prisma.transactionsMaster.findMany({
      where: { tran_id: { in: [...needHeader] } },
      select: { tran_id: true, rmk: true },
    });
    const text = new Map(masters.map((m) => [m.tran_id, [m.rmk].map(ownText).filter(Boolean).join(" · ")]));
    for (const r of rows) if (!r.isOpening && r.tran_id && !r.narration) r.narration = text.get(Number(r.tran_id)) || "";
  }
  // Nothing keyed anywhere on the voucher (e.g. the sales-tax line of a sale
  // invoice): name the document and the party it was with.
  for (const r of rows) {
    if (r.isOpening || !r.tran_id || r.narration) continue;
    const party = [...new Set((r.transactions || []).filter((c) => c.sub_tran_id === 3 || !c.sub_tran_id).map((c) => c.acname).filter(Boolean))]
      .slice(0, 2)
      .join(" · ");
    const doc = r.invoice_no ? `${r.tran_type || ""} ${r.invoice_no}`.trim() : r.tran_type || "";
    r.narration = [doc, party].filter(Boolean).join(" — ");
  }
  return rows;
}
