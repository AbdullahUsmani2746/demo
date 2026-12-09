// lib/ai/watch/kinds.js — the KINDS of watch rule (feature ai.watch). Pure and
// client-safe: Admin → AI → Watch rules builds its form from it, the server
// checks a rule's parameters with it. A kind is code (its detector in
// lib/ai/watch/detectors.js); every number it uses is a parameter stored on the
// rule (ai_watch_rules.params) — data, changed on the screen, never in code.
//
// param types: number · codes (voucher types, tran_code list) · choice

export const WATCH_TRAN_CODES = [
  { value: 1, label: "Receipt" },
  { value: 2, label: "Payment" },
  { value: 3, label: "Journal" },
  { value: 4, label: "Purchase / GRN" },
  { value: 5, label: "POS" },
  { value: 6, label: "Sale / Dispatch" },
  { value: 7, label: "Material issue" },
  { value: 8, label: "Production" },
  { value: 9, label: "Purchase return" },
  { value: 10, label: "Sale return" },
  { value: 11, label: "Stock transfer" },
  { value: 12, label: "Misc. IN" },
  { value: 21, label: "Service invoice" },
];

export const WATCH_KINDS = [
  {
    kind: "rate_jump",
    label: "Rate far from the item's average",
    description: "A purchase or sale line whose rate differs from the item's average rate on the same kind of voucher over the last days by more than the percentage.",
    params: [
      { key: "tranCodes", label: "Voucher types", type: "codes", default: [4, 6] },
      { key: "days", label: "Average over the last … days", type: "number", default: 90, min: 1, max: 730 },
      { key: "percent", label: "More than … % away from the average", type: "number", default: 25, min: 1, max: 1000 },
      { key: "minLines", label: "Only when the average has at least … lines", type: "number", default: 3, min: 1, max: 1000 },
    ],
  },
  {
    kind: "duplicate_bill",
    label: "Same bill twice",
    description: "Two vouchers of the same kind for the same party within the days, with the same vendor bill no. and / or the same amount.",
    params: [
      { key: "tranCodes", label: "Voucher types", type: "codes", default: [4, 21] },
      { key: "days", label: "Within … days of each other", type: "number", default: 30, min: 1, max: 365 },
      {
        key: "matchBy",
        label: "Same",
        type: "choice",
        default: "either",
        options: [
          { value: "billNo", label: "Vendor bill no." },
          { value: "amount", label: "Amount" },
          { value: "either", label: "Bill no. or amount" },
          { value: "both", label: "Bill no. and amount" },
        ],
      },
    ],
  },
  {
    kind: "odd_hours",
    label: "Entered outside working hours",
    description: "A voucher entered by a person (not by the system) outside the working hours and days set under Watch settings.",
    params: [{ key: "tranCodes", label: "Voucher types (none = all)", type: "codes", default: [] }],
  },
  {
    kind: "big_amount",
    label: "Unusually large amount",
    description: "A voucher above a fixed amount, or more than … times the party's usual voucher of the same kind over the last days.",
    params: [
      { key: "tranCodes", label: "Voucher types", type: "codes", default: [1, 2, 3, 4, 6] },
      { key: "amount", label: "Above this amount (0 = do not use)", type: "number", default: 0, min: 0, max: 1e13 },
      { key: "times", label: "More than … × the party's usual (0 = do not use)", type: "number", default: 5, min: 0, max: 1000 },
      { key: "days", label: "Usual = average of the last … days", type: "number", default: 180, min: 7, max: 1460 },
      { key: "minHistory", label: "Only when the party has at least … earlier vouchers", type: "number", default: 3, min: 1, max: 1000 },
    ],
  },
  {
    kind: "wastage_jump",
    label: "Material issued above the plan",
    description: "On a process order, a material issued (material issue vouchers) more than the percentage above the quantity its plan lists.",
    params: [{ key: "percent", label: "More than … % above the plan", type: "number", default: 10, min: 0, max: 1000 }],
  },
];

const BY_KIND = new Map(WATCH_KINDS.map((k) => [k.kind, k]));
export const watchKind = (kind) => BY_KIND.get(kind) || null;

const CODE_SET = new Set(WATCH_TRAN_CODES.map((c) => c.value));

/** A rule's stored params → complete, checked params of its kind (unknown keys dropped). */
export function resolveWatchParams(kind, raw) {
  const def = watchKind(kind);
  if (!def) return {};
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const p of def.params) {
    const v = src[p.key];
    if (p.type === "number") {
      const n = Number(v);
      out[p.key] = Number.isFinite(n) && v !== "" && v !== null ? Math.min(p.max ?? Infinity, Math.max(p.min ?? -Infinity, n)) : p.default;
    } else if (p.type === "codes") {
      out[p.key] = Array.isArray(v) ? [...new Set(v.map(Number).filter((c) => CODE_SET.has(c)))] : p.default;
    } else if (p.type === "choice") {
      out[p.key] = p.options.some((o) => o.value === v) ? v : p.default;
    }
  }
  return out;
}

export const tranCodeLabel = (code) => WATCH_TRAN_CODES.find((c) => c.value === Number(code))?.label || `Type ${code}`;
