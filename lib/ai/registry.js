// lib/ai/registry.js — providers, models, routes and budgets as the assistant
// uses them: active rows only, models only of providers whose key resolves
// (and allowed in Settings → aiSettings), cached 30 s.
// Admin → AI edits the tables; nothing here is configured in code.
//
// A provider's key (resolveProviderKey), by its key_source:
//   auto      the key saved on Admin → AI (encrypted, lib/ai/secrets.js) when
//             there is one, else the env variable named in api_key_env
//   database  only the saved key
//   env       only the env variable
// A decrypted key lives only in this process's memory (≤ 5 min) and is handed
// to the provider SDK — never returned, logged or put in a response.
import prisma from "@/lib/prisma";
import { keyEnvError, tierRank } from "@/lib/ai/catalog";
import { getAiSettings } from "@/lib/ai/settings";
import { decryptSecret, masterKeyStatus } from "@/lib/ai/secrets";

const CACHE_MS = 30_000;
let cache = { at: 0, value: null, loading: null };

const num = (v) => (v == null ? 0 : Number(v));

export const KEY_SOURCES = ["auto", "database", "env"];
const KEY_CACHE_MS = 5 * 60_000;
const keyCache = new Map(); // provider id → { at, stamp, key }

function savedKey(provider) {
  if (!provider?.api_key_enc) return null;
  const stamp = provider.api_key_enc;
  const hit = keyCache.get(provider.id);
  if (hit && hit.stamp === stamp && Date.now() - hit.at < KEY_CACHE_MS) return hit.key;
  const key = decryptSecret(provider.api_key_enc);
  if (key) keyCache.set(provider.id, { at: Date.now(), stamp, key });
  else keyCache.delete(provider.id);
  return key;
}

/**
 * SERVER ONLY — the key to call the provider with: { key, source, reason }.
 * key is null (with the reason) when none resolves. Never send it anywhere
 * but the provider SDK.
 */
export function resolveProviderKey(provider) {
  const src = KEY_SOURCES.includes(provider?.key_source) ? provider.key_source : "auto";
  if (src !== "env" && provider?.api_key_enc) {
    const key = savedKey(provider);
    if (key) return { key, source: "database", reason: null };
    const why = masterKeyStatus().reason || "it was saved with another AI_SECRETS_KEY";
    if (src === "database") return { key: null, source: "database", reason: `the saved key cannot be read (${why})` };
  }
  if (src === "database") return { key: null, source: "database", reason: "no key saved on Admin → AI → Providers" };
  const envError = keyEnvError(provider?.api_key_env);
  if (envError) return { key: null, source: "env", reason: provider?.api_key_enc ? `the saved key cannot be read and ${envError}` : envError };
  const key = process.env[provider.api_key_env] || null;
  return { key, source: "env", reason: key ? null : `key not set (env ${provider.api_key_env}, or save one on Admin → AI → Providers)` };
}

/** Is a key there (never returns or logs the key itself)? { ready, keySet, source, reason } */
export function providerKeyStatus(provider) {
  const r = resolveProviderKey(provider);
  return { ready: Boolean(r.key), keySet: Boolean(r.key), source: r.source, reason: r.reason };
}

/** A provider row as any API may show it: never api_key_enc. */
export function providerPublic(p) {
  if (!p) return p;
  const { api_key_enc, ...rest } = p;
  return { ...rest, key_saved: Boolean(api_key_enc) };
}

/** After a key is saved / removed: forget the decrypted copy. */
export function forgetProviderKey(id) {
  keyCache.delete(id);
}

export const modelView = (m) => ({
  ...m,
  input_cost_per_m: num(m.input_cost_per_m),
  output_cost_per_m: num(m.output_cost_per_m),
  cached_input_cost_per_m: num(m.cached_input_cost_per_m),
});

async function load() {
  const [settings, providers, models, routes, budgets] = await Promise.all([
    getAiSettings(),
    prisma.aiProvider.findMany({ where: { is_active: true }, orderBy: { id: "asc" } }),
    prisma.aiModel.findMany({ where: { is_active: true }, orderBy: [{ sort_order: "asc" }, { id: "asc" }] }),
    prisma.aiRoute.findMany({ where: { is_active: true }, orderBy: [{ priority: "asc" }, { id: "asc" }] }),
    prisma.aiBudget.findMany({ where: { is_active: true }, orderBy: { id: "asc" } }),
  ]);
  const allowed = settings.allowedProviders.length ? new Set(settings.allowedProviders) : null;
  const providerById = new Map();
  for (const p of providers) {
    const status = providerKeyStatus(p);
    const permitted = !allowed || allowed.has(p.code);
    providerById.set(p.id, { ...p, batch_discount: num(p.batch_discount), ...status, permitted, usable: status.ready && permitted });
  }
  const modelById = new Map();
  for (const m of models) {
    const provider = providerById.get(m.provider_id);
    if (!provider?.usable) continue;
    modelById.set(m.id, { ...modelView(m), provider });
  }
  return { settings, providers: [...providerById.values()], providerById, modelById, routes, budgets };
}

/** { settings, providers, providerById, modelById (usable models only), routes, budgets } */
export async function getRegistry({ fresh = false } = {}) {
  if (!fresh && cache.value && Date.now() - cache.at < CACHE_MS) return cache.value;
  if (!cache.loading) {
    cache.loading = load()
      .then((value) => {
        cache = { at: Date.now(), value, loading: null };
        return value;
      })
      .catch((error) => {
        cache.loading = null;
        throw error;
      });
  }
  return cache.loading;
}

/** After an Admin → AI save: the next request reads the tables again. */
export function clearRegistry() {
  cache = { at: 0, value: null, loading: null };
}

/**
 * The route's usable model chain (its order), without models above maxTier.
 * A route marked "private only" (phase 4) uses only models of providers marked
 * local / private (Ollama, vLLM on the company's own server) — none = no chain.
 */
export function routeChain(registry, route, { maxTier = null, needTools = true } = {}) {
  const cap = maxTier ? tierRank(maxTier) : Infinity;
  return (route?.model_ids || [])
    .map((id) => registry.modelById.get(id))
    .filter((m) => m && tierRank(m.tier) <= cap && (!needTools || m.supports_tools) && (!route.private_only || m.provider?.is_local));
}

/** Is at least one model usable at all? */
export const anyModelReady = (registry) => registry.modelById.size > 0;
