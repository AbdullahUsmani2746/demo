// lib/ai/catalog.js — fixed vocabulary of the AI assistant. Pure, client-safe
// (Admin → AI reads it too). Everything else — providers, models, prices,
// routes, budgets, settings — is data (prisma/sql/2026-12-09_ai_assistant.sql).

export const AI_FEATURE = "ai.assistant";

export const AI_PERMS = {
  chat: "ai.chat",
  manage: "ai.manage",
  usage: "ai.usage.view",
};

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
