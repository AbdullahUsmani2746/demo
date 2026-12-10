// lib/ai/suggestForms.js — which forms get "Suggestions while filling forms"
// (feature ai.formSuggest) and where on the form the party and the line key
// are. Pure, client-safe: the strip on the form (components/ai/FormSuggestions.jsx)
// and the server (lib/ai/suggest.js) read the same list. No AI is used — the
// figures are the company's own history.
//   source     voucher (TRANSACTIONS_MASTER / Transactions) | order (OrderMaster / OrderDetail)
//   tranCodes  voucher types looked at · orderCategory  OrderMaster.order_catagory
//   partyField the form's header field of the party (null: the line account is the party)
//   lineKey    the line field suggestions are given for (item, service or account)
//   rateField / qtyField / amountField / lineNarrationField  the line fields "Use" copies into
//   godownField / narrationField  the header fields "Use" copies into
export const SUGGEST_FORMS = {
  grn: { source: "voucher", tranCodes: [4], partyField: "pycd", lineKey: "itcd", qtyField: "qty", godownField: "godown", narrationField: "rmk" },
  dispatch: { source: "voucher", tranCodes: [6], partyField: "pycd", lineKey: "itcd", qtyField: "qty", godownField: "godown", narrationField: "rmk" },
  serviceInvoice: { source: "voucher", tranCodes: [21], partyField: "pycd", lineKey: "service_id", rateField: "rate", qtyField: "qty", godownField: "godown" },
  payment: { source: "voucher", tranCodes: [2], partyField: null, lineKey: "acno", amountField: "damt", lineNarrationField: "narration1", narrationField: "rmk" },
  receipt: { source: "voucher", tranCodes: [1], partyField: null, lineKey: "acno", amountField: "camt", lineNarrationField: "narration1", narrationField: "rmk" },
  journal: { source: "voucher", tranCodes: [3], partyField: null, lineKey: "acno", lineNarrationField: "narration1" },
  saleOrder: { source: "order", orderCategory: 6, partyField: "party_code", lineKey: "itcd", rateField: "rate", qtyField: "qty", godownField: "godown", narrationField: "additional_instructions" },
  purchaseOrder: { source: "order", orderCategory: 4, partyField: "party_code", lineKey: "itcd", rateField: "rate", qtyField: "qty", godownField: "godown", narrationField: "additional_instructions" },
};

/** A picker's value ({ value, label } or a plain id) → its id, or null. */
export const pickedId = (v) => {
  const x = v && typeof v === "object" ? v.value : v;
  const n = Number(x);
  return Number.isInteger(n) && n > 0 ? n : null;
};
