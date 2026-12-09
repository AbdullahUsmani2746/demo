// lib/ai/drafts/prepare.js — SERVER ONLY. Turns what was read from a scanned
// document or asked for in the chat (a "spec": names, numbers, words) into a
// draft payload the ERP stands behind: every party / item / service / account
// matched to a record (with how sure, and the next-best ones), rates from the
// company's own rules, and every doubt listed as a check. Shared by the bill
// scan (lib/ai/scan.js) and the chat's prepare_draft tool (lib/ai/tools/drafts.js).
//
// spec = { form, header: { party: { name, code, ntn }, cashBank: { name, code },
//          docNo, docDate, narration, chequeNo, total },
//          lines: [{ description, code, account: { name, code }, qty, unit, rate,
//          amount, taxRate, debit, credit, narration }],
//          rates: "document" | "erp" }   // "erp": take the ERP's rate when it has one
import { DRAFT_FORMS } from "@/lib/ai/drafts/forms";
import { findDuplicates, matchAccount, matchItem, matchService, rateFor } from "@/lib/ai/drafts/match";
import { usualGodown } from "@/lib/ai/suggest";

const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const fmt = (v) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 4 });
const HISTORY = { grn: { tranCodes: [4] }, saleOrder: { orderCategory: 6 }, purchaseOrder: { orderCategory: 4 } };

/** A match → what the draft keeps of it (ref, score, how, other candidates). */
const kept = (m) => (m ? { ref: m.ref, score: m.score, how: m.how, candidates: m.candidates || [] } : null);

export async function prepareDraft(spec, { session, settings }) {
  const form = spec.form;
  const def = DRAFT_FORMS[form];
  if (!def) throw Object.assign(new Error(`An AI draft cannot be made for "${form}".`), { status: 400 });
  const minScore = settings.scan.minMatchScore;
  const h = spec.header || {};
  const checks = [];
  const flag = (m, what, value) => {
    if (!value && !m?.ref) return;
    if (!m?.ref) checks.push({ level: "error", field: what, message: `${what} “${value}” was not found — pick it yourself on the form.` });
    else if (m.score < minScore) checks.push({ level: "warn", field: what, message: `${what} “${value}” matched “${m.ref.name}” only loosely (${Math.round(m.score * 100)}%) — please check.` });
  };

  // ── Header party (the form's party field, or the line account of a payment / receipt) ──
  let party = null;
  const partyName = h.party?.name || null;
  if (partyName || h.party?.code || h.party?.ntn) {
    party = await matchAccount({ name: partyName, ntn: h.party?.ntn, code: h.party?.code, kind: def.partyKind, session });
    flag(party, def.partyKind === "customer" ? "Customer" : def.partyKind === "vendor" ? "Vendor" : "Account", partyName || h.party?.code || h.party?.ntn);
  } else if (def.partyField) {
    checks.push({ level: "error", field: "party", message: `No ${def.partyKind} named — pick one on the form.` });
  }
  let cashBank = null;
  if ((form === "payment" || form === "receipt") && (h.cashBank?.name || h.cashBank?.code)) {
    cashBank = await matchAccount({ name: h.cashBank.name, code: h.cashBank.code, kind: "cashBank", session });
    flag(cashBank, "Cash / bank account", h.cashBank.name || h.cashBank.code);
  }
  if (form === "payment" || form === "receipt") {
    if (!cashBank?.ref) checks.push({ level: "warn", field: "cashBank", message: `Pick the cash / bank account the money is ${form === "payment" ? "paid from" : "received in"}.` });
  }

  // ── Lines ──
  const lines = [];
  const specLines = Array.isArray(spec.lines) ? spec.lines.slice(0, 60) : [];
  for (const [i, l] of specLines.entries()) {
    const label = `Line ${i + 1}`;
    const out = {
      description: l.description || l.account?.name || null,
      qty: num(l.qty),
      unit: l.unit || null,
      rate: num(l.rate),
      amount: num(l.amount),
      taxRate: num(l.taxRate),
      debit: num(l.debit),
      credit: num(l.credit),
      narration: l.narration ? String(l.narration).slice(0, 240) : null,
      invoiceNo: form === "payment" ? h.docNo || null : null,
    };
    if (def.lineKind === "item") {
      const m = await matchItem({ description: l.description, code: l.code, partyCode: party?.ref?.code, history: HISTORY[form] || null });
      out.item = m.ref;
      out.match = kept(m);
      flag(m, `${label} item`, l.description || l.code);
      if ((form === "saleOrder" || form === "purchaseOrder") && m.ref && party?.ref) {
        const erp = await rateFor(form, party.ref.code, m.ref.code);
        if (erp) {
          out.erpRate = erp;
          if (out.rate == null || spec.rates === "erp") {
            out.rate = erp.rate;
            if (out.taxRate == null && erp.taxRate != null) out.taxRate = erp.taxRate;
          } else if (Math.abs(out.rate - erp.rate) > 0.0001) {
            checks.push({ level: "warn", field: `${label} rate`, message: `${label}: the document's rate ${fmt(out.rate)} differs from the ${erp.how} rate ${fmt(erp.rate)}.` });
          }
        } else if (out.rate == null) {
          checks.push({ level: "warn", field: `${label} rate`, message: `${label}: no rate on record for this ${def.partyKind} and item — enter it on the form.` });
        }
      }
      if (out.qty == null && def.lineKind === "item") checks.push({ level: "warn", field: `${label} qty`, message: `${label}: no quantity — enter it on the form.` });
    } else if (def.lineKind === "service") {
      const m = await matchService({ description: l.description });
      out.service = m.ref;
      out.match = kept(m);
      flag(m, `${label} service`, l.description);
      if (out.qty == null) out.qty = 1;
    } else {
      // Accounts: the line's own account, else (payment / receipt) the document's party.
      let m = null;
      if (l.account?.name || l.account?.code) {
        m = await matchAccount({ name: l.account.name, code: l.account.code, kind: "account", session });
        flag(m, `${label} account`, l.account.name || l.account.code);
      } else if (party) {
        m = party;
      } else {
        checks.push({ level: "error", field: `${label} account`, message: `${label}: no account named — pick it on the form.` });
      }
      out.account = m?.ref || null;
      out.match = kept(m);
      if (form !== "journal" && out.amount == null) out.amount = num(h.total);
      if (form !== "journal" && out.amount == null) checks.push({ level: "warn", field: `${label} amount`, message: `${label}: no amount — enter it on the form.` });
    }
    lines.push(out);
  }
  if ((form === "payment" || form === "receipt") && !lines.length && (party?.ref || num(h.total) != null)) {
    lines.push({ account: party?.ref || null, match: kept(party), amount: num(h.total), invoiceNo: form === "payment" ? h.docNo || null : null, narration: null });
  }
  if (!lines.length) checks.push({ level: "error", field: "lines", message: "No lines — add them on the form." });

  if (form === "journal") {
    const dr = lines.reduce((s, l) => s + (l.debit || 0), 0);
    const cr = lines.reduce((s, l) => s + (l.credit || 0), 0);
    if (Math.abs(dr - cr) > 0.005) checks.push({ level: "error", field: "balance", message: `Debits ${fmt(dr)} and credits ${fmt(cr)} do not balance — the form will not save until they do.` });
  }

  // ── Godown: the document's own, else this party's usual one on this form ──
  let godown = null;
  if (["grn", "serviceInvoice", "saleOrder", "purchaseOrder"].includes(form) && party?.ref) {
    godown = await usualGodown({ session, form, party: party.ref.code, settings: settings.formSuggest }).catch(() => null);
    if (godown) checks.push({ level: "ok", field: "godown", message: `Godown ${godown.name} — the one this ${def.partyKind} usually uses on this form; change it if needed.` });
  }

  // ── Entered before? ──
  if (h.docNo && party?.ref && ["grn", "serviceInvoice", "payment", "saleOrder"].includes(form)) {
    const dups = await findDuplicates(form, party.ref.code, h.docNo);
    for (const d of dups) checks.push({ level: "error", field: "duplicate", message: `No. ${h.docNo} of this ${def.partyKind} is already entered: ${d.label}.`, href: d.href });
  }

  return {
    form,
    header: {
      party: party?.ref || null,
      partyMatch: kept(party),
      cashBank: cashBank?.ref || null,
      godown,
      docNo: h.docNo ? String(h.docNo).slice(0, 100) : null,
      docDate: h.docDate || null,
      narration: h.narration ? String(h.narration).slice(0, 400) : null,
      chequeNo: h.chequeNo ? String(h.chequeNo).slice(0, 60) : null,
      total: num(h.total),
    },
    lines,
    checks,
  };
}
