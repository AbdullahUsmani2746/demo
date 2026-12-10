// lib/ai/providers/index.js — the adapter for a provider row (ai_providers.kind).
// Every adapter has one method:
//   chat({ model, system, messages, tools, maxTokens, onText, signal })
//     → { text, toolCalls: [{ id, name, input }], usage: { in, out, cachedIn, cacheWrite },
//         stopReason: "end" | "tool_use" | "max_tokens" | "refusal" | "pause", stopDetail, native }
// and throws AiProviderError (lib/ai/providers/errors.js). A new kind of
// provider = one adapter file + one line here + one entry in AI_PROVIDER_KINDS.
import { anthropicAdapter } from "@/lib/ai/providers/anthropic";
import { openaiAdapter } from "@/lib/ai/providers/openai";
import { AiProviderError } from "@/lib/ai/providers/errors";
import { providerKeyStatus } from "@/lib/ai/registry";

export { AiProviderError };

const ADAPTERS = {
  anthropic: anthropicAdapter,
  openai_compatible: openaiAdapter,
};

export function adapterFor(provider) {
  const make = ADAPTERS[provider?.kind];
  if (!make) throw new AiProviderError(`Unknown provider kind "${provider?.kind}".`, { kind: "config" });
  const status = providerKeyStatus(provider);
  if (!status.ready) throw new AiProviderError(`${provider.name}: ${status.reason}.`, { kind: "no_key" });
  return make(provider);
}

/**
 * The batch API of a provider (phase 4, lib/ai/batch.js): { createBatch,
 * batchStatus, batchResults, cancelBatch } — null when its kind has none
 * (OpenAI-compatible servers here) or its key is not set.
 */
export function batchAdapterFor(provider) {
  try {
    return adapterFor(provider).batch || null;
  } catch {
    return null;
  }
}

/**
 * Cost in USD of one call, from the model's prices per 1M tokens. batch: the
 * call went through the provider's batch API — its price cut is data
 * (Providers → batch discount, e.g. 0.5 = half price).
 */
export function costOf(model, usage, { batch = false } = {}) {
  const cut = batch ? Math.min(1, Math.max(0, Number(model.provider?.batch_discount) || 0)) : 0;
  return costFull(model, usage) * (1 - cut);
}

function costFull(model, usage) {
  const inP = Number(model.input_cost_per_m) || 0;
  const outP = Number(model.output_cost_per_m) || 0;
  const cacheP = Number(model.cached_input_cost_per_m) || 0;
  // Writing the prompt cache is billed at 1.25 × input (5-minute cache).
  const plainIn = Math.max(0, (usage.in || 0) - (usage.cacheWrite || 0));
  return (plainIn * inP + (usage.cacheWrite || 0) * inP * 1.25 + (usage.cachedIn || 0) * cacheP + (usage.out || 0) * outP) / 1e6;
}
