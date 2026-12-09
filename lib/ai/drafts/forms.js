// lib/ai/drafts/forms.js — which ERP forms an AI draft may open, and how a
// draft fills them. Pure and client-safe (the scan dialog, the drafts page and
// the server read the same list).
//
// A draft is NEVER saved by the AI: it becomes the form's own unsaved state —
// the same { masterData, mainLines, deductionLines } the form keeps in the
// browser (hooks/useFormCookies.js) and that Approvals → "Edit" re-opens a held
// request with — and the person checks it and presses Save. Every normal check
// (permission <type>.create, period lock, approval rules, stock policy, scope,
// audit, user_id from the session) applies to that save unchanged.
//
// Draft payload (ai_drafts.payload, written by lib/ai/drafts/service.js):
//   header { party: {code, name}, cashBank: {code, name}, docNo, docDate, narration, chequeNo }
//   lines  [{ item | service | account: {code, name}, qty, unit, rate, amount, taxRate, debit, credit, narration }]
//   checks [{ level: "ok" | "warn" | "error", field, message }]
// Field names below are the forms' own (components/Category/constants.js,
// VOUCHER_CONFIG[type].masterFields / lineFields, keyed by formName || name);
// a picker's value is { value: "<id>", label }.

/**
 * type (VOUCHER_CONFIG key) → how a draft fills it.
 *   path       the list page whose "Create" opens the form (as the menus have it)
 *   partyField header field of the party, partyKind its find_records kind
 *   lineKind   item | service | account
 *   scan       documents a scan may turn into it; chat: prepare_draft may make it
 */
export const DRAFT_FORMS = {
  grn: {
    label: "GRN (goods received)",
    tranCode: 4,
    path: "/accounting/report/grn",
    partyField: "pycd",
    partyKind: "vendor",
    lineKind: "item",
    scan: ["vendor_bill"],
    chat: false,
  },
  serviceInvoice: {
    label: "Service Invoice",
    tranCode: 21,
    path: "/accounting/report/serviceInvoice",
    partyField: "pycd",
    partyKind: "vendor",
    lineKind: "service",
    scan: ["vendor_bill"],
    chat: false,
  },
  payment: {
    label: "Payment Voucher",
    tranCode: 2,
    path: "/accounting/voucher/payment",
    partyField: null,
    partyKind: "vendor",
    lineKind: "account",
    scan: ["vendor_bill", "payment_slip"],
    chat: true,
  },
  receipt: {
    label: "Receipt Voucher",
    tranCode: 1,
    path: "/accounting/voucher/receipt",
    partyField: null,
    partyKind: "customer",
    lineKind: "account",
    scan: ["payment_slip"],
    chat: true,
  },
  journal: {
    label: "Journal Voucher",
    tranCode: 3,
    path: "/accounting/voucher/journal",
    partyField: null,
    partyKind: "account",
    lineKind: "account",
    scan: [],
    chat: true,
  },
  saleOrder: {
    label: "Sale Order",
    tranCode: 600,
    path: "/accounting/order/saleOrder",
    partyField: "party_code",
    partyKind: "customer",
    lineKind: "item",
    scan: ["customer_po"],
    chat: true,
  },
  purchaseOrder: {
    label: "Purchase Order",
    tranCode: 400,
    path: "/accounting/order/purchaseOrder",
    partyField: "party_code",
    partyKind: "vendor",
    lineKind: "item",
    scan: [],
    chat: true,
  },
};

export const DRAFT_FORM_KEYS = Object.keys(DRAFT_FORMS);
export const SCAN_FORM_KEYS = DRAFT_FORM_KEYS.filter((k) => DRAFT_FORMS[k].scan.length);
export const CHAT_FORM_KEYS = DRAFT_FORM_KEYS.filter((k) => DRAFT_FORMS[k].chat);

/** The permission a draft of this form needs: the same as saving it. */
export const draftPermission = (form) => `${form}.create`;

/** The URL that opens a draft (the opener page writes it into the form, then goes to the form). */
export const draftHref = (id) => `/accounting/ai/drafts/${id}`;

/** The form page the opener goes to, with the draft's id. */
export const draftFormHref = (form, id) => `${DRAFT_FORMS[form]?.path || "/"}?aiDraft=${id}`;

/** The form's browser draft slot (hooks/useFormCookies.js). */
export const formStorageKey = (form) => `voucherForm_${form}`;

const pick = (ref) => (ref?.code != null && ref.code !== "" ? { value: String(ref.code), label: ref.name ? `${ref.code} - ${ref.name}` : String(ref.code) } : null);
const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ""));

/** "Bill 123 of 2026-12-01 (scanned: bill.jpg)" — what the document was, for the narration. */
export function draftNarration(header = {}, source = null) {
  const parts = [];
  if (header.narration) parts.push(String(header.narration));
  const ref = [header.docNo ? `Bill / ref ${header.docNo}` : header.docDate ? "Document" : null, header.docDate ? `of ${header.docDate}` : null].filter(Boolean).join(" ");
  if (ref && (!header.docNo || !parts.some((p) => p.includes(String(header.docNo))))) parts.push(ref);
  if (source?.name) parts.push(`(from ${source.name})`);
  return parts.join(" ").slice(0, 480);
}

/**
 * Draft payload → the form's unsaved state { masterData, mainLines, deductionLines }.
 * Only values the ERP matched go in; what it could not match stays empty for
 * the person to pick (the review lists it).
 */
export function buildUiState(form, payload, { source = null } = {}) {
  const def = DRAFT_FORMS[form];
  if (!def) throw new Error(`No AI draft for form "${form}".`);
  const h = payload?.header || {};
  const lines = Array.isArray(payload?.lines) ? payload.lines : [];
  const narration = draftNarration(h, source);
  const master = {};
  const main = [];
  let deductions = [{}];

  if (form === "grn") {
    Object.assign(master, clean({ pycd: pick(h.party), rmk3: h.docNo ? String(h.docNo).slice(0, 100) : undefined, rmk: narration, godown: pick(h.godown) }));
    for (const l of lines) {
      const qty = num(l.qty);
      main.push(clean({ itcd: pick(l.item), no_of_pack: qty != null ? 1 : undefined, qty_per_pack: qty, qty, narration1: l.narration || (l.item ? undefined : l.description) }));
    }
  } else if (form === "serviceInvoice") {
    Object.assign(master, clean({ pycd: pick(h.party), invoice_no: h.docNo ? String(h.docNo).slice(0, 100) : undefined, godown: pick(h.godown) }));
    for (const l of lines) {
      const qty = num(l.qty) ?? 1;
      const amount = num(l.amount);
      const rate = num(l.rate) ?? (amount != null && qty ? Math.round((amount / qty) * 10000) / 10000 : undefined);
      main.push(clean({ service_id: pick(l.service), qty, rate, st_rate: num(l.taxRate) }));
    }
  } else if (form === "payment" || form === "receipt") {
    const amountField = form === "payment" ? "damt" : "camt";
    Object.assign(master, clean({ pycd: pick(h.cashBank), check_no: h.chequeNo, rmk: narration }));
    for (const l of lines) {
      main.push(clean({ acno: pick(l.account), [amountField]: num(l.amount), invoice_no: form === "payment" && l.invoiceNo ? String(l.invoiceNo) : undefined, narration1: l.narration }));
    }
  } else if (form === "journal") {
    Object.assign(master, clean({ rmk: narration }));
    for (const l of lines) main.push(clean({ acno: pick(l.account), damt: num(l.debit), camt: num(l.credit), narration1: l.narration }));
  } else if (form === "saleOrder") {
    Object.assign(master, clean({ party_code: pick(h.party), sale_po: h.docNo ? String(h.docNo).slice(0, 100) : undefined, godown: pick(h.godown), additional_instructions: narration || undefined }));
    for (const l of lines) {
      main.push(clean({ itcd: pick(l.item), qty: num(l.qty), unit: "KG", rate: num(l.rate), original_rate: num(l.rate), st_rate: num(l.taxRate), item_name: l.item?.name }));
    }
  } else if (form === "purchaseOrder") {
    Object.assign(master, clean({ party_code: pick(h.party), godown: pick(h.godown), additional_instructions: narration || undefined }));
    for (const l of lines) {
      const qty = num(l.qty);
      main.push(clean({ itcd: pick(l.item), no_of_packs: qty != null ? 1 : undefined, qty_per_pack: qty, qty, unit: l.unit || undefined, rate: num(l.rate) }));
    }
  }
  if (!main.length) main.push({});
  return { masterData: master, mainLines: main, deductionLines: deductions };
}
