// lib/ai/drafts/match.js — SERVER ONLY. The ERP's half of a draft: what the AI
// read (or the person asked for in the chat) is matched to the company's own
// records, priced from the company's own rules and checked — by code, never by
// the model.
//   matchParty / matchItem / matchService / matchAccount  → { ref: {code, name}, score, how, candidates }
//   rateFor(form, partyCode, itcd)                        → { rate, taxRate, how, dated } | null
//   checkArithmetic(extracted, tolerance)                 → checks[]
//   findDuplicates(form, partyCode, docNo)                → [{ label, href }]
// Reads go through `prisma` (lib/prisma.js), so "Hide off books" applies, and
// party pickers apply the person's data scope exactly as the form's picker does.
import prisma from "@/lib/prisma";
import { getAccountGroup } from "@/lib/accounts/accountSettings";
import { pickerScopeWhere } from "@/lib/auth/documentScope";
import { voucherHref } from "@/lib/vouchers/voucherLink";

// ── Text similarity ──────────────────────────────────────────────────────────
const STOP = new Set(["the", "and", "of", "pvt", "private", "ltd", "limited", "co", "company", "m/s", "ms", "mr", "traders", "trading", "&"]);
export const normText = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9؀-ۿ]+/g, " ")
    .trim();
const tokens = (s) => normText(s).split(" ").filter((t) => t && !STOP.has(t));
const digits = (s) => String(s ?? "").replace(/\D/g, "");

/** 0–1: shared words (Dice), with a bonus when one name contains the other. */
export function similarity(a, b) {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  const sb = new Set(tb);
  const common = ta.filter((t) => sb.has(t)).length;
  let score = (2 * common) / (ta.length + tb.length);
  const na = normText(a);
  const nb = normText(b);
  if (na && nb && (na.includes(nb) || nb.includes(na))) score = Math.max(score, 0.85);
  if (na === nb) score = 1;
  return Math.round(score * 100) / 100;
}

/** Search words for a `contains` query: the two longest meaningful words. */
const searchWords = (s) =>
  [...new Set(tokens(s))]
    .filter((t) => t.length >= 3)
    .sort((x, y) => y.length - x.length)
    .slice(0, 2);

function best(list, scoreOf) {
  const scored = list.map((x) => ({ x, score: scoreOf(x) })).sort((p, q) => q.score - p.score);
  return scored;
}

// Discarded items are never offered (discard is NULL on most rows — "not true" in SQL would drop those).
const LIVE_ITEM = { OR: [{ discard: false }, { discard: null }] };

const ACCOUNT_GROUP = { customer: "customers", vendor: "vendors", cashBank: "cash_bank" };

// ── Accounts / parties ──────────────────────────────────────────────────────
/**
 * kind: customer | vendor | cashBank | account (any). By NTN / STRN first
 * (digits only), then by code, then by name.
 */
export async function matchAccount({ name, ntn, code, kind = "account", session } = {}) {
  const groupKey = ACCOUNT_GROUP[kind] || null;
  const macnos = groupKey ? await getAccountGroup(groupKey) : null;
  if (groupKey && !macnos?.length) return { ref: null, score: 0, how: `no ${kind} group in Account Settings`, candidates: [] };
  const and = [];
  if (macnos) and.push({ macno: { in: macnos } });
  if (groupKey && session) and.push(...(await pickerScopeWhere(session, [groupKey], getAccountGroup)));
  const base = and.length ? { AND: and } : {};
  const select = { acno: true, acname: true, ntnNo: true, stRegNo: true, city: true };
  const toRef = (a) => ({ code: a.acno, name: a.acname });

  const n = digits(ntn);
  if (n.length >= 6) {
    const hits = await prisma.aCNO.findMany({ where: { ...base, OR: [{ ntnNo: { contains: n.slice(0, 7) } }, { stRegNo: { contains: n.slice(0, 7) } }] }, select, take: 20 });
    const exact = hits.find((a) => digits(a.ntnNo) === n || digits(a.stRegNo) === n);
    if (exact) return { ref: toRef(exact), score: 1, how: "NTN / STRN", candidates: [] };
  }
  const c = Number(code);
  if (Number.isInteger(c) && c > 0) {
    const hit = await prisma.aCNO.findFirst({ where: { ...base, acno: c }, select });
    if (hit) return { ref: toRef(hit), score: 1, how: "code", candidates: [] };
  }
  const words = searchWords(name);
  if (!words.length) return { ref: null, score: 0, how: "no name", candidates: [] };
  const rows = await prisma.aCNO.findMany({
    where: { ...base, OR: words.map((w) => ({ acname: { contains: w, mode: "insensitive" } })) },
    select,
    take: 60,
  });
  const ranked = best(rows, (a) => similarity(name, a.acname));
  const top = ranked[0];
  return {
    ref: top && top.score > 0 ? toRef(top.x) : null,
    score: top?.score || 0,
    how: "name",
    candidates: ranked.slice(1, 4).filter((r) => r.score > 0).map((r) => ({ ...toRef(r.x), score: r.score })),
  };
}

// ── Items ────────────────────────────────────────────────────────────────────
/**
 * By the item code printed, then among the items this party dealt in before
 * (a small bonus — the same vendor's usual items), then by name.
 *   history: tranCodes / order category of the party's earlier documents.
 */
export async function matchItem({ description, code, partyCode, history = null } = {}) {
  const select = { itcd: true, item: true, code: true, unit: true };
  const toRef = (i) => ({ code: i.itcd, name: i.code ? `${i.code} ${i.item || ""}`.trim() : i.item || String(i.itcd) });
  const printed = String(code || "").trim();
  if (printed) {
    const hit = await prisma.item.findFirst({ where: { AND: [LIVE_ITEM, { code: { equals: printed, mode: "insensitive" } }] }, select });
    if (hit) return { ref: toRef(hit), score: 1, how: "item code", unit: hit.unit || null, candidates: [] };
  }
  const text = String(description || "").trim();
  if (!text) return { ref: null, score: 0, how: "no description", candidates: [] };

  let usual = [];
  if (partyCode && history) usual = await usualItems(partyCode, history);
  const usualSet = new Set(usual.map((i) => i.itcd));
  const words = searchWords(text);
  const rows = words.length
    ? await prisma.item.findMany({
        where: { AND: [LIVE_ITEM, { OR: words.flatMap((w) => [{ item: { contains: w, mode: "insensitive" } }, { code: { contains: w, mode: "insensitive" } }]) }] },
        select,
        take: 80,
      })
    : [];
  const all = new Map([...usual, ...rows].map((i) => [i.itcd, i]));
  const ranked = best([...all.values()], (i) => {
    const s = Math.max(similarity(text, i.item), i.code ? similarity(text, i.code) : 0);
    return Math.min(1, s + (usualSet.has(i.itcd) && s > 0 ? 0.1 : 0));
  });
  const top = ranked[0];
  return {
    ref: top && top.score > 0 ? toRef(top.x) : null,
    score: Math.round((top?.score || 0) * 100) / 100,
    how: top && usualSet.has(top.x.itcd) ? "name (bought from / sold to this party before)" : "name",
    unit: top?.x.unit || null,
    candidates: ranked.slice(1, 4).filter((r) => r.score > 0).map((r) => ({ ...toRef(r.x), score: Math.round(r.score * 100) / 100 })),
  };
}

/** Items on the party's documents of the last year (vouchers or orders). */
async function usualItems(partyCode, { tranCodes = [], orderCategory = null }) {
  const since = new Date(Date.now() - 365 * 86_400_000);
  let ids = [];
  if (orderCategory) {
    const rows = await prisma.orderDetail.findMany({
      where: { itcd: { not: null }, orderMaster: { party_code: Number(partyCode), order_catagory: orderCategory, dated: { gte: since } } },
      select: { itcd: true },
      distinct: ["itcd"],
      take: 200,
    });
    ids = rows.map((r) => r.itcd);
  } else if (tranCodes.length) {
    const rows = await prisma.transactions.findMany({
      where: { itcd: { not: null }, OR: [{ sub_tran_id: 1 }, { sub_tran_id: null }], transactionsMaster: { pycd: Number(partyCode), tran_code: { in: tranCodes }, dated: { gte: since } } },
      select: { itcd: true },
      distinct: ["itcd"],
      take: 200,
    });
    ids = rows.map((r) => r.itcd);
  }
  if (!ids.length) return [];
  return prisma.item.findMany({ where: { itcd: { in: ids } }, select: { itcd: true, item: true, code: true, unit: true } });
}

// ── Services ─────────────────────────────────────────────────────────────────
export async function matchService({ description } = {}) {
  const text = String(description || "").trim();
  if (!text) return { ref: null, score: 0, how: "no description", candidates: [] };
  const words = searchWords(text);
  const rows = await prisma.service.findMany({
    where: { is_active: true, ...(words.length ? { OR: words.map((w) => ({ service_name: { contains: w, mode: "insensitive" } })) } : {}) },
    select: { id: true, service_name: true },
    take: 60,
  });
  const ranked = best(rows, (s) => similarity(text, s.service_name));
  const top = ranked[0];
  const toRef = (s) => ({ code: s.id, name: s.service_name || String(s.id) });
  return {
    ref: top && top.score > 0 ? toRef(top.x) : null,
    score: top?.score || 0,
    how: "name",
    candidates: ranked.slice(1, 4).filter((r) => r.score > 0).map((r) => ({ ...toRef(r.x), score: r.score })),
  };
}

// ── Rates (the ERP's rules, not the model's) ─────────────────────────────────
/**
 * Sale Order: the customer's price list (SALES_ITEM_CUST — what the form itself
 * fills in), else the last Sale Order rate. Purchase Order: the vendor's last
 * PO rate, else the last GRN rate (when the GRN carried one).
 */
export async function rateFor(form, partyCode, itcd) {
  const acno = Number(partyCode);
  const item = Number(itcd);
  if (!acno || !item) return null;
  if (form === "saleOrder") {
    const pl = await prisma.sALES_ITEM_CUST.findFirst({ where: { acno, itcd: item }, select: { rate: true, gst_rate: true, dated: true } });
    if (pl && Number(pl.rate) > 0) return { rate: Number(pl.rate), taxRate: pl.gst_rate != null ? Number(pl.gst_rate) : null, how: "customer price list", dated: pl.dated };
    return lastOrderRate(6, acno, item);
  }
  if (form === "purchaseOrder") {
    const last = await lastOrderRate(4, acno, item);
    if (last) return last;
    const grn = await prisma.transactions.findFirst({
      where: { itcd: item, rate: { gt: 0 }, transactionsMaster: { pycd: acno, tran_code: 4 } },
      orderBy: { tran_id: "desc" },
      select: { rate: true, transactionsMaster: { select: { dated: true } } },
    });
    if (grn) return { rate: Number(grn.rate), taxRate: null, how: "last GRN rate", dated: grn.transactionsMaster?.dated || null };
  }
  return null;
}

async function lastOrderRate(category, acno, itcd) {
  const row = await prisma.orderDetail.findFirst({
    where: { itcd, rate: { gt: 0 }, orderMaster: { party_code: acno, order_catagory: category } },
    orderBy: { order_no: "desc" },
    select: { rate: true, st_rate: true, orderMaster: { select: { dated: true, order_no: true } } },
  });
  if (!row) return null;
  return { rate: Number(row.rate), taxRate: row.st_rate != null ? Number(row.st_rate) : null, how: `last ${category === 6 ? "Sale" : "Purchase"} Order (#${row.orderMaster.order_no})`, dated: row.orderMaster.dated };
}

// ── Arithmetic ───────────────────────────────────────────────────────────────
const n = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const fmt = (v) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 4 });

/** Lines × rate = amount, Σ lines = subtotal, subtotal + tax + charges = total. */
export function checkArithmetic(x, tolerance = 1) {
  const out = [];
  const lines = Array.isArray(x?.lines) ? x.lines : [];
  const near = (a, b) => Math.abs(a - b) <= Math.max(tolerance, Math.abs(b) * 0.0005);
  let sumAmount = 0;
  let sumTax = 0;
  let allAmounts = lines.length > 0;
  lines.forEach((l, i) => {
    const qty = n(l.qty);
    const rate = n(l.rate);
    const amount = n(l.amount);
    if (amount == null) allAmounts = false;
    else sumAmount += amount;
    if (n(l.tax_amount) != null) sumTax += n(l.tax_amount);
    if (qty != null && rate != null && amount != null && !near(qty * rate, amount)) {
      out.push({ level: "warn", field: `line ${i + 1}`, message: `Line ${i + 1}: qty ${fmt(qty)} × rate ${fmt(rate)} = ${fmt(qty * rate)}, but the bill says ${fmt(amount)}.` });
    }
    const tr = n(l.tax_rate);
    const ta = n(l.tax_amount);
    if (tr != null && ta != null && amount != null && !near((amount * tr) / 100, ta)) {
      out.push({ level: "warn", field: `line ${i + 1}`, message: `Line ${i + 1}: tax ${fmt(tr)}% of ${fmt(amount)} = ${fmt((amount * tr) / 100)}, but the bill says ${fmt(ta)}.` });
    }
  });
  const subtotal = n(x?.subtotal);
  const taxTotal = n(x?.tax_total);
  const charges = n(x?.other_charges) || 0;
  const total = n(x?.total);
  if (allAmounts && subtotal != null && !near(sumAmount, subtotal)) {
    out.push({ level: "warn", field: "subtotal", message: `The lines add up to ${fmt(sumAmount)}, but the bill's subtotal is ${fmt(subtotal)} — a line may be missing or misread.` });
  }
  if (total != null) {
    const base = subtotal ?? (allAmounts ? sumAmount : null);
    const tax = taxTotal ?? (sumTax || 0);
    if (base != null && !near(base + tax + charges, total)) {
      out.push({ level: "warn", field: "total", message: `Subtotal ${fmt(base)} + tax ${fmt(tax)}${charges ? ` + charges ${fmt(charges)}` : ""} = ${fmt(base + tax + charges)}, but the bill's total is ${fmt(total)}.` });
    }
  }
  const pay = n(x?.payment?.amount);
  if (pay != null && total != null && !near(pay, total)) {
    out.push({ level: "warn", field: "payment", message: `The amount paid (${fmt(pay)}) is not the bill total (${fmt(total)}).` });
  }
  if (!out.length && lines.length) out.push({ level: "ok", field: "arithmetic", message: "The bill's arithmetic checks out (lines, tax and total)." });
  return out;
}

// ── Already entered? ─────────────────────────────────────────────────────────
/** Documents of the same party with the same bill / PO number. */
export async function findDuplicates(form, partyCode, docNo) {
  const no = String(docNo || "").trim();
  const acno = Number(partyCode);
  if (!no || !acno) return [];
  const like = { equals: no, mode: "insensitive" };
  if (form === "saleOrder" || form === "purchaseOrder") {
    const rows = await prisma.orderMaster.findMany({
      where: { party_code: acno, order_catagory: form === "saleOrder" ? 6 : 4, sale_po: like },
      select: { order_no: true, dated: true },
      take: 5,
    });
    return rows.map((r) => ({ label: `${form === "saleOrder" ? "Sale" : "Purchase"} Order #${r.order_no}`, href: voucherHref({ tran_code: form === "saleOrder" ? 600 : 400, tran_id: r.order_no }), dated: r.dated }));
  }
  const rows = await prisma.transactionsMaster.findMany({
    where: {
      OR: [
        { pycd: acno, tran_code: { in: [4, 21] }, OR: [{ rmk3: like }, { invoice_no: like }] },
        { tran_code: 2, transactions: { some: { acno, invoice_no: like } } },
      ],
    },
    select: { tran_id: true, tran_code: true, vr_no: true, grn_no: true, dated: true },
    take: 5,
  });
  const name = { 2: "Payment", 4: "GRN", 21: "Service Invoice" };
  return rows.map((r) => ({ label: `${name[r.tran_code] || "Voucher"} ${r.grn_no || r.vr_no || r.tran_id}`, href: voucherHref(r), dated: r.dated }));
}
