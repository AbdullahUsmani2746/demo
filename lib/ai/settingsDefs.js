// lib/ai/settingsDefs.js — the AI assistant's company settings: defaults and
// shape. Pure (no Prisma) so the Admin → AI screen shows the same defaults the
// server uses. Stored as one Settings row, key "aiSettings" (JSON, only what
// differs from the defaults is needed); read on the server ONLY through
// lib/ai/settings.js.

export const AI_SETTINGS_KEY = "aiSettings";

export const AI_SETTINGS_DEFAULTS = {
  // Earlier questions + answers of the conversation sent with a new question.
  // 4 keeps follow-ups ("and last month?") working without re-sending a long chat each time.
  historyTurns: 4,
  // Rows of a report a tool hands the model (the rest stay on the report page, linked);
  // the summary / totals always go too, so totals stay exact with fewer rows.
  maxRowsPerTool: 15,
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

  // ── Phase 2 (each behind its own feature, lib/ai/features.js) ──────────────
  // Explain button (ai.explain, lib/ai/explain.js)
  explain: {
    // Rows of the report (this period and the one before) compared for the biggest movers.
    maxRows: 500,
    // How many contributors are named.
    topContributors: 5,
  },
  // Morning summary written by the AI (ai.morningSummary, lib/bi/morning.js)
  morningSummary: {
    // Hour of the day it is sent (company time zone below), unless a person has their own.
    hour: 8,
    language: "English",
    maxWords: 120,
    // Per person (user id → { off, hour, language, maxWords }).
    people: {},
  },
  // Watch rules (ai.watch, lib/ai/watch/*)
  watch: {
    // Minutes between runs of the active rules.
    everyMinutes: 60,
    // Working hours for "entered outside working hours" (24 h clock, company time zone).
    workStart: "08:00",
    workEnd: "20:00",
    // Working days, 0 = Sunday … 6 = Saturday.
    workDays: [1, 2, 3, 4, 5, 6],
    // Most findings one rule may raise in one run (the rest wait for the next run).
    maxFindingsPerRun: 100,
    // Ask the AI for a one-paragraph explanation of each new finding (needs a key).
    aiExplain: true,
  },
  // Stock-out warning (ai.stockCover, lib/ai/stockCover.js)
  stockCover: {
    // Average daily use over the last … days.
    lookbackDays: 30,
    // Items with fewer days of cover than this are warned about.
    warnDays: 7,
    // Daily warning time (HH:MM, company time zone).
    dailyAt: "07:30",
    // Warn per godown as well as for the item in all godowns.
    byGodown: false,
    // Most items named in one warning.
    maxItemsInWarning: 15,
  },
  // Facts box on approvals (ai.approvalSummary, lib/ai/approvalContext.js)
  approvalSummary: {
    // History looked at for "usual" size / rate / days to pay.
    lookbackDays: 365,
  },
  // Time zone the schedules and working hours are read in.
  timeZone: "Asia/Karachi",

  // ── Phase 3 ("Prepare", lib/ai/drafts/*) ───────────────────────────────────
  // Bill scan (ai.billScan, lib/ai/scan.js). The file is read and dropped, never kept.
  scan: {
    // Largest file accepted (MB).
    maxFileMb: 8,
    // File kinds accepted (PDF needs a provider that reads documents — Anthropic).
    types: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
    // A line / total that differs by more than this (amount) is flagged.
    amountTolerance: 1,
    // A matched name below this similarity (0–1) is shown as "please check".
    minMatchScore: 0.6,
  },
  // Drafts (ai.billScan, ai.draftFromChat, lib/ai/drafts/service.js)
  drafts: {
    // Open drafts not used for this many days are dropped.
    keepDays: 7,
  },
  // Suggestions on forms (ai.formSuggest, lib/ai/suggest.js) — no AI, history only.
  formSuggest: {
    // History looked at (days).
    lookbackDays: 365,
    // Most recent documents of the party used for "usual" qty / godown.
    documents: 10,
  },
  // Writing help (ai.writingHelp, lib/ai/writing.js)
  writing: {
    // Longest text the helper takes (characters).
    maxChars: 2000,
  },

  // ── Phase 4 ("Extra" + cost savings) ───────────────────────────────────────
  // Answers stay short: "at most N words unless a table is needed" goes with
  // every question (0 = no limit). The model's max output is data (Models).
  answerWords: 150,
  // Repeat-answer cache (lib/ai/answerCache.js): the same person asking the same
  // question on the same page within this many minutes gets the verified answer
  // again, with no AI call (0 = off). "Ask again fresh" always asks the AI.
  answerCache: {
    minutes: 30,
  },
  // Background texts through the provider's batch API (lib/ai/batch.js) at its
  // batch price (Providers → batch discount); only providers with a batch API
  // (Anthropic). Off, or no batch API: the normal call, as before.
  batch: {
    enabled: false,
    morningSummary: true,
    monthlyReport: true,
    watch: true,
    // A batch not back after this long is given up and the normal call is made.
    maxWaitMinutes: 90,
  },
  // Daily AI spend alert (event aiDailyCost, lib/ai/dailyCost.js): USD per day
  // for the whole company (0 = off) and an early warning at this percent (0 = none).
  dailyCost: {
    limit: 0,
    warnPercent: 80,
  },
  // Sales forecast (ai.forecast, lib/ai/forecast.js)
  forecast: {
    // Months of history read (12–36); seasonal patterns need 24.
    historyMonths: 24,
    // Months ahead shown by default (1–3).
    months: 3,
  },
  // What-if estimates (ai.whatIf, lib/ai/whatIf.js): base = the average month of the last … months.
  whatIf: {
    months: 3,
  },
  // Monthly management report (ai.monthlyReport, lib/ai/monthlyReport.js)
  monthlyReport: {
    // Day of the month and hour (company time zone) last month's report is made.
    day: 1,
    hour: 7,
    language: "English",
    maxWords: 450,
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
  const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
  const ex = obj(v.explain);
  const ms = obj(v.morningSummary);
  const w = obj(v.watch);
  const sc = obj(v.stockCover);
  const ap = obj(v.approvalSummary);
  const scn = obj(v.scan);
  const dr = obj(v.drafts);
  const fs = obj(v.formSuggest);
  const wr = obj(v.writing);
  const ac = obj(v.answerCache);
  const bt = obj(v.batch);
  const dc = obj(v.dailyCost);
  const fc = obj(v.forecast);
  const wi = obj(v.whatIf);
  const mr = obj(v.monthlyReport);
  const bool = (x, dflt) => (typeof x === "boolean" ? x : dflt);
  const dcLimit = Number(dc.limit);
  const mms = Number(scn.minMatchScore);
  const tolAmt = Number(scn.amountTolerance);
  const scanTypes = asList(scn.types, d.scan.types).map((t) => t.toLowerCase()).filter((t) => SCAN_FILE_TYPES.includes(t));
  const people = {};
  for (const [uid, p] of Object.entries(obj(ms.people)).slice(0, 500)) {
    const o = obj(p);
    const entry = {};
    if (o.off === true) entry.off = true;
    if (o.hour !== undefined && o.hour !== null && o.hour !== "") entry.hour = asInt(o.hour, d.morningSummary.hour, 0, 23);
    if (typeof o.language === "string" && o.language.trim()) entry.language = o.language.trim().slice(0, 40);
    if (o.maxWords !== undefined && o.maxWords !== null && o.maxWords !== "") entry.maxWords = asInt(o.maxWords, d.morningSummary.maxWords, 30, 400);
    if (uid && Object.keys(entry).length) people[String(uid).slice(0, 50)] = entry;
  }
  const days = Array.isArray(w.workDays) ? [...new Set(w.workDays.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort() : d.watch.workDays;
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
    explain: {
      maxRows: asInt(ex.maxRows, d.explain.maxRows, 20, 5000),
      topContributors: asInt(ex.topContributors, d.explain.topContributors, 1, 20),
    },
    morningSummary: {
      hour: asInt(ms.hour, d.morningSummary.hour, 0, 23),
      language: typeof ms.language === "string" && ms.language.trim() ? ms.language.trim().slice(0, 40) : d.morningSummary.language,
      maxWords: asInt(ms.maxWords, d.morningSummary.maxWords, 30, 400),
      people,
    },
    watch: {
      everyMinutes: asInt(w.everyMinutes, d.watch.everyMinutes, 5, 1440),
      workStart: asHm(w.workStart, d.watch.workStart),
      workEnd: asHm(w.workEnd, d.watch.workEnd),
      workDays: days.length ? days : d.watch.workDays,
      maxFindingsPerRun: asInt(w.maxFindingsPerRun, d.watch.maxFindingsPerRun, 1, 1000),
      aiExplain: typeof w.aiExplain === "boolean" ? w.aiExplain : d.watch.aiExplain,
    },
    stockCover: {
      lookbackDays: asInt(sc.lookbackDays, d.stockCover.lookbackDays, 1, 730),
      warnDays: asInt(sc.warnDays, d.stockCover.warnDays, 0, 365),
      dailyAt: asHm(sc.dailyAt, d.stockCover.dailyAt),
      byGodown: typeof sc.byGodown === "boolean" ? sc.byGodown : d.stockCover.byGodown,
      maxItemsInWarning: asInt(sc.maxItemsInWarning, d.stockCover.maxItemsInWarning, 1, 100),
    },
    approvalSummary: {
      lookbackDays: asInt(ap.lookbackDays, d.approvalSummary.lookbackDays, 30, 3650),
    },
    timeZone: validZone(v.timeZone) ? v.timeZone : d.timeZone,
    scan: {
      maxFileMb: asInt(scn.maxFileMb, d.scan.maxFileMb, 1, 20),
      types: scanTypes.length ? scanTypes : d.scan.types,
      amountTolerance: Number.isFinite(tolAmt) && tolAmt >= 0 && tolAmt <= 100000 ? tolAmt : d.scan.amountTolerance,
      minMatchScore: Number.isFinite(mms) && mms >= 0 && mms <= 1 ? mms : d.scan.minMatchScore,
    },
    drafts: {
      keepDays: asInt(dr.keepDays, d.drafts.keepDays, 1, 90),
    },
    formSuggest: {
      lookbackDays: asInt(fs.lookbackDays, d.formSuggest.lookbackDays, 7, 3650),
      documents: asInt(fs.documents, d.formSuggest.documents, 1, 50),
    },
    writing: {
      maxChars: asInt(wr.maxChars, d.writing.maxChars, 100, 10000),
    },
    answerWords: asInt(v.answerWords, d.answerWords, 0, 2000),
    answerCache: {
      minutes: asInt(ac.minutes, d.answerCache.minutes, 0, 1440),
    },
    batch: {
      enabled: bool(bt.enabled, d.batch.enabled),
      morningSummary: bool(bt.morningSummary, d.batch.morningSummary),
      monthlyReport: bool(bt.monthlyReport, d.batch.monthlyReport),
      watch: bool(bt.watch, d.batch.watch),
      maxWaitMinutes: asInt(bt.maxWaitMinutes, d.batch.maxWaitMinutes, 15, 1440),
    },
    dailyCost: {
      limit: Number.isFinite(dcLimit) && dcLimit >= 0 && dcLimit <= 100000 ? Math.round(dcLimit * 100) / 100 : d.dailyCost.limit,
      warnPercent: asInt(dc.warnPercent, d.dailyCost.warnPercent, 0, 99),
    },
    forecast: {
      historyMonths: asInt(fc.historyMonths, d.forecast.historyMonths, 12, 36),
      months: asInt(fc.months, d.forecast.months, 1, 3),
    },
    whatIf: {
      months: asInt(wi.months, d.whatIf.months, 1, 12),
    },
    monthlyReport: {
      day: asInt(mr.day, d.monthlyReport.day, 1, 28),
      hour: asInt(mr.hour, d.monthlyReport.hour, 0, 23),
      language: typeof mr.language === "string" && mr.language.trim() ? mr.language.trim().slice(0, 40) : d.monthlyReport.language,
      maxWords: asInt(mr.maxWords, d.monthlyReport.maxWords, 100, 1200),
    },
  };
}

/** Every file kind a scan may ever take (the setting picks among these). */
export const SCAN_FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];

/** "HH:MM" (24 h) or the default. */
function asHm(v, dflt) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? "").trim());
  if (!m) return dflt;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h <= 23 && mi <= 59 ? `${String(h).padStart(2, "0")}:${m[2]}` : dflt;
}

function validZone(z) {
  if (typeof z !== "string" || !z) return false;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: z });
    return true;
  } catch {
    return false;
  }
}

/** Minutes after midnight of "HH:MM". */
export const hmMinutes = (hm) => {
  const [h, m] = String(hm || "0:0").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** { day (0 = Sunday), minutes, dateKey "YYYY-MM-DD", hour } of a moment in a time zone. */
export function zonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  })
    .formatToParts(date)
    .reduce((o, p) => ({ ...o, [p.type]: p.value }), {});
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { day, hour, minute, minutes: hour * 60 + minute, dateKey: `${parts.year}-${parts.month}-${parts.day}` };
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
