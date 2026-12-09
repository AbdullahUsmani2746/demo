// lib/ai/explainClient.js — open the AI assistant with an Explain context
// (feature ai.explain). Client-safe: any screen calls openExplain({...}); the
// panel (components/ai/AssistantPanel.jsx) listens, shows the facts the ERP
// works out (POST /api/ai/explain) and — with a provider key — asks the
// assistant to explain them (POST /api/ai/chat with `explain`).
//   context: { kind: "report", report, title?, filters?, row? }
//          | { kind: "bi", dashboardId, questionId, period, name?, filters? }
export const EXPLAIN_EVENT = "bizlogist:ai-explain";

export function openExplain(context) {
  if (typeof window === "undefined" || !context) return;
  window.dispatchEvent(new CustomEvent(EXPLAIN_EVENT, { detail: context }));
}

const pad = (n) => String(n).padStart(2, "0");
const isDmy = (s) => /^\d{2}-\d{2}-\d{4}$/.test(s);

/** One report filter value → plain text the server reads (dates YYYY-MM-DD). */
export function plainFilterValue(v) {
  if (v == null || v === "") return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  if (Array.isArray(v)) {
    const list = v.map(plainFilterValue).filter((x) => x != null && x !== "");
    return list.length ? list.join(",") : null;
  }
  if (typeof v === "object") return "value" in v ? plainFilterValue(v.value) : null;
  if (typeof v === "boolean") return v ? "true" : "false";
  const s = String(v);
  if (isDmy(s)) return `${s.slice(6)}-${s.slice(3, 5)}-${s.slice(0, 2)}`;
  return s.slice(0, 500);
}

/** A report's filter state → { name: text }. */
export function plainFilters(filters) {
  const out = {};
  for (const [k, v] of Object.entries(filters || {})) {
    const x = plainFilterValue(v);
    if (x != null && x !== "") out[k] = x;
  }
  return out;
}

/** A report row → at most 30 plain fields (no nested objects, no long texts). */
export function plainRow(row) {
  const out = {};
  for (const [k, v] of Object.entries(row || {})) {
    if (Object.keys(out).length >= 30) break;
    if (k.startsWith("_") || k === "children") continue;
    if (v == null || typeof v === "number" || typeof v === "boolean") out[k] = v ?? null;
    else if (typeof v === "string") out[k] = v.slice(0, 300);
    else if (v instanceof Date) out[k] = plainFilterValue(v);
  }
  return out;
}
