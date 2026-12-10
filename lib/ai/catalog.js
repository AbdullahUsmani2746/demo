// lib/ai/catalog.js — fixed vocabulary of the AI assistant. Pure, client-safe
// (Admin → AI reads it too). Everything else — providers, models, prices,
// routes, budgets, settings — is data (prisma/sql/2026-12-09_ai_assistant.sql).

export const AI_FEATURE = "ai.assistant";

export const AI_PERMS = {
  chat: "ai.chat",
  manage: "ai.manage",
  usage: "ai.usage.view",
  // Phase 2: the watch list (lib/ai/watch/*)
  watchView: "ai.watch.view",
  watchDecide: "ai.watch.decide",
  // Phase 3: bill scan → draft, drafts from the chat (lib/ai/drafts/*)
  scan: "ai.scan",
  draft: "ai.draft",
  // Phase 4: the monthly management report, the company knowledge base
  monthlyReportView: "ai.monthlyReport.view",
  monthlyReportRun: "ai.monthlyReport.run",
  knowledge: "ai.knowledge.manage",
};

/**
 * Phase 2 features (Settings → Features, group "ai"). Each needs AI_FEATURE on
 * as well — read them through lib/ai/features.js (server) or
 * aiFeatureOn(features, key) (screens), never on their own.
 */
export const AI_PHASE2_FEATURES = {
  explain: "ai.explain",
  morningSummary: "ai.morningSummary",
  watch: "ai.watch",
  stockCover: "ai.stockCover",
  approvalSummary: "ai.approvalSummary",
};

/**
 * Phase 3 ("Prepare") features. The AI prepares DRAFTS a person opens in the
 * normal form and saves — it never writes business data. Same rule: each
 * needs AI_FEATURE too.
 */
export const AI_PHASE3_FEATURES = {
  billScan: "ai.billScan",
  draftFromChat: "ai.draftFromChat",
  formSuggest: "ai.formSuggest",
  writingHelp: "ai.writingHelp",
};

/**
 * Phase 4 ("Extra"). Same rule: each needs AI_FEATURE too. The numbers of a
 * forecast / what-if / monthly report are worked out by the ERP; the AI only
 * words them, through the figure check.
 */
export const AI_PHASE4_FEATURES = {
  voice: "ai.voice",
  forecast: "ai.forecast",
  whatIf: "ai.whatIf",
  monthlyReport: "ai.monthlyReport",
  knowledgeBase: "ai.knowledgeBase",
};

/** Route the monthly report is written on (system route, prisma/sql/2026-12-12_ai_phase4.sql). */
export const MONTHLY_ROUTE = "monthly";

/** Every tool a route may be limited to (Admin → AI → Routing), in the registry's fixed order. */
export const AI_TOOL_NAMES = [
  { name: "approval_context", label: "Approval facts" },
  { name: "bi_why", label: "Dashboard breakdown" },
  { name: "find_records", label: "Find a record (codes)" },
  { name: "forecast", label: "Forecast (ai.forecast)" },
  { name: "get_voucher", label: "Open one voucher" },
  { name: "list_reports", label: "List reports / their filters" },
  { name: "prepare_draft", label: "Prepare a draft (ai.draftFromChat)" },
  { name: "run_report", label: "Run a report" },
  { name: "search_help", label: "User guide + company documents" },
  { name: "what_if", label: "What-if estimate (ai.whatIf)" },
];

/** How run_report lists the reports: full = with each report's filters, compact = key and title only. */
export const AI_CATALOG_MODES = [
  { value: "full", label: "Full (each report with its filters)" },
  { value: "compact", label: "Compact (key and title only — fewer tokens; filters via list_reports)" },
];

/** Routes seeded for phase 3 (prisma/sql/2026-12-11_ai_phase3.sql) — picked only by the system. */
export const SCAN_ROUTE = "scan";
export const WRITING_ROUTE = "writing";

/** ai_drafts.status */
export const DRAFT_STATUSES = ["open", "used", "discarded"];

/** On a screen: useFeatures() result + a phase-2 key → both switches on. */
export const aiFeatureOn = (features, key) => Boolean(features?.on?.(AI_FEATURE) && features.on(key));

/** Routes seeded for phase 2 (prisma/sql/2026-12-10_ai_phase2.sql). */
export const EXPLAIN_ROUTE = "explain";
export const SUMMARY_ROUTE = "summary";

/** Notification events (lib/notifications/catalog.js). */
export const AI_EVENTS = { watchFinding: "aiWatchFinding", stockCover: "aiStockCover", dailyCost: "aiDailyCost", monthlyReport: "aiMonthlyReport" };

/** Watch findings: what a person may set them to (lib/ai/watch/findings.js). */
export const FINDING_STATUSES = ["open", "seen", "dismissed", "resolved"];
export const FINDING_SEVERITIES = ["low", "medium", "high"];

/** Model tiers, cheapest first. A budget's max_tier keeps models above it out. */
export const AI_TIERS = ["basic", "standard", "advanced"];
export const tierRank = (tier) => {
  const i = AI_TIERS.indexOf(String(tier || ""));
  return i < 0 ? AI_TIERS.length : i;
};

/** Provider kinds = the adapters in lib/ai/providers/. */
export const AI_PROVIDER_KINDS = [
  { value: "anthropic", label: "Anthropic (Claude)" },
  { value: "openai_compatible", label: "OpenAI or OpenAI-compatible (OpenRouter, Groq, Ollama, vLLM …)" },
];

export const AI_BUDGET_SCOPES = ["company", "role", "user"];

/** The route the router asks when no keyword fits, and the last resort. */
export const CLASSIFIER_ROUTE = "classifier";
export const DEFAULT_ROUTE = "default";

/** Effort values a model row may carry (sent only when set). */
export const AI_EFFORTS = ["low", "medium", "high", "xhigh", "max", "minimal"];

// The key of a provider is read from the server environment variable the
// provider row names. Only names that look like an API key may be used, and
// never one of the system's own secrets — otherwise an administrator could
// send the database password to a server of their choosing.
const KEY_ENV_PATTERN = /^[A-Z][A-Z0-9_]{0,70}_(API_KEY|KEY|TOKEN)$/;
const FORBIDDEN_KEY_ENVS = new Set(["VAPID_PRIVATE_KEY", "VAPID_PUBLIC_KEY", "NEXTAUTH_SECRET", "DATABASE_URL", "WOOCOMMERCE_CONSUMER_KEY", "WOOCOMMERCE_CONSUMER_SECRET"]);

/** null when the env variable name may hold a provider key, else why not. */
export function keyEnvError(name) {
  const n = String(name || "");
  if (!KEY_ENV_PATTERN.test(n)) return "Use an environment variable name in capitals ending in _API_KEY, _KEY or _TOKEN (e.g. OPENROUTER_API_KEY).";
  if (FORBIDDEN_KEY_ENVS.has(n)) return `${n} is one of the system's own secrets and cannot be used as an AI key.`;
  return null;
}

/** The plain message shown when no provider has its key yet. */
export const NOT_CONNECTED_MESSAGE =
  "The AI assistant is not connected yet — an administrator adds the API key on the server (Admin → AI shows which one).";
