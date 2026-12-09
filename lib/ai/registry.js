// lib/ai/registry.js — providers, models, routes and budgets as the assistant
// uses them: active rows only, models only of providers whose key is set in
// the server environment (and allowed in Settings → aiSettings), cached 30 s.
// Admin → AI edits the tables; nothing here is configured in code.
import prisma from "@/lib/prisma";
import { keyEnvError, tierRank } from "@/lib/ai/catalog";
import { getAiSettings } from "@/lib/ai/settings";

const CACHE_MS = 30_000;
let cache = { at: 0, value: null, loading: null };

const num = (v) => (v == null ? 0 : Number(v));

/** Is the provider's key present (never returns or logs the key itself)? */
export function providerKeyStatus(provider) {
  const envError = keyEnvError(provider?.api_key_env);
  if (envError) return { ready: false, keySet: false, reason: envError };
  const keySet = Boolean(process.env[provider.api_key_env]);
  return { ready: keySet, keySet, reason: keySet ? null : `key not set (env ${provider.api_key_env})` };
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
    providerById.set(p.id, { ...p, ...status, permitted, usable: status.ready && permitted });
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

/** The route's usable model chain (its order), without models above maxTier. */
export function routeChain(registry, route, { maxTier = null, needTools = true } = {}) {
  const cap = maxTier ? tierRank(maxTier) : Infinity;
  return (route?.model_ids || [])
    .map((id) => registry.modelById.get(id))
    .filter((m) => m && tierRank(m.tier) <= cap && (!needTools || m.supports_tools));
}

/** Is at least one model usable at all? */
export const anyModelReady = (registry) => registry.modelById.size > 0;
