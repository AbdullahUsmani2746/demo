// lib/ai/settingsDefs.js — the AI assistant's company settings: defaults and
// shape. Pure (no Prisma) so the Admin → AI screen shows the same defaults the
// server uses. Stored as one Settings row, key "aiSettings" (JSON, only what
// differs from the defaults is needed); read on the server ONLY through
// lib/ai/settings.js.

export const AI_SETTINGS_KEY = "aiSettings";

export const AI_SETTINGS_DEFAULTS = {
  // Earlier questions + answers of the conversation sent with a new question.
  historyTurns: 6,
  // Rows of a report a tool hands the model (the rest stay on the report page, linked).
  maxRowsPerTool: 25,
  // Conversations not touched for this many days are deleted (0 = keep).
  retentionDays: 180,
  // Fields whose values never leave the server: a row key containing one of
  // these (case / underscores ignored) is masked in every tool result.
  maskFields: ["phone", "mobile", "fax", "cnic", "ntn", "strn", "salary", "basic_pay", "gross_pay", "net_pay", "password", "bank_account", "iban", "email"],
  // Provider codes the assistant may use; empty = every active provider.
  allowedProviders: [],
  // Appended to the assistant's instructions (company wording, tone …).
  extraInstructions: "",
  // Longest question accepted (characters).
  maxQuestionChars: 4000,
  // Suggested questions by page: the longest matching prefix wins, "*" = anywhere else.
  suggestions: {
    "*": [
      "What were our total sales this month?",
      "Which customers owe us the most?",
      "How do I enter a payment voucher?",
    ],
    "/accounting/reports": [
      "Explain what this report shows",
      "Summarise this report for this month",
      "Which rows stand out in this report?",
    ],
    "/accounting/hr": [
      "How do I apply for leave?",
      "How is the payroll run and posted?",
    ],
    "/accounting/invoicing": [
      "How do I generate sale invoices from dispatches?",
      "Which dispatches are not invoiced yet?",
    ],
    "/dashboard/approvals": [
      "How do approval chains work?",
    ],
  },
  // Every figure in an answer must be found in this turn's tool results.
  grounding: {
    enabled: true,
    // Relative tolerance for a rounded figure (0.005 = 0.5 %).
    tolerance: 0.005,
  },
};

const asInt = (v, d, min, max) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};
const asList = (v, d) =>
  Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 100) : d;

/** Stored JSON (or nothing) → the complete settings, every value checked. */
export function resolveAiSettings(raw) {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      v = null;
    }
  }
  v = v && typeof v === "object" ? v : {};
  const d = AI_SETTINGS_DEFAULTS;
  const suggestions = {};
  const src = v.suggestions && typeof v.suggestions === "object" && !Array.isArray(v.suggestions) ? v.suggestions : d.suggestions;
  for (const [prefix, list] of Object.entries(src)) {
    const items = asList(list, []).slice(0, 8);
    if (prefix && items.length) suggestions[String(prefix).slice(0, 200)] = items;
  }
  const g = v.grounding && typeof v.grounding === "object" ? v.grounding : {};
  const tol = Number(g.tolerance);
  return {
    historyTurns: asInt(v.historyTurns, d.historyTurns, 0, 30),
    maxRowsPerTool: asInt(v.maxRowsPerTool, d.maxRowsPerTool, 1, 200),
    retentionDays: asInt(v.retentionDays, d.retentionDays, 0, 3650),
    maskFields: asList(v.maskFields, d.maskFields).map((s) => s.toLowerCase()),
    allowedProviders: asList(v.allowedProviders, d.allowedProviders),
    extraInstructions: typeof v.extraInstructions === "string" ? v.extraInstructions.slice(0, 4000) : d.extraInstructions,
    maxQuestionChars: asInt(v.maxQuestionChars, d.maxQuestionChars, 200, 20000),
    suggestions: Object.keys(suggestions).length ? suggestions : d.suggestions,
    grounding: {
      enabled: typeof g.enabled === "boolean" ? g.enabled : d.grounding.enabled,
      tolerance: Number.isFinite(tol) && tol >= 0 && tol <= 0.2 ? tol : d.grounding.tolerance,
    },
  };
}

/** The suggested questions for a page: the longest matching prefix, else "*". */
export function suggestionsFor(settings, page) {
  const map = settings?.suggestions || {};
  const path = String(page || "");
  let best = null;
  for (const prefix of Object.keys(map)) {
    if (prefix !== "*" && path.startsWith(prefix) && (!best || prefix.length > best.length)) best = prefix;
  }
  return map[best ?? "*"] || [];
}
