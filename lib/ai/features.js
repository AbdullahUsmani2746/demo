// lib/ai/features.js — the AI's switches on the server. A phase-2 feature
// (ai.explain, ai.morningSummary, ai.watch, ai.stockCover, ai.approvalSummary)
// counts only while "ai.assistant" is on too: switching the assistant off
// closes everything AI at once. Screens: aiFeatureOn() in lib/ai/catalog.js.
import { feature, featureDef } from "@/lib/features/server";
import { AI_FEATURE } from "@/lib/ai/catalog";

/** true when "ai.assistant" AND `key` are on. */
export async function aiFeature(key) {
  if (!(await feature(AI_FEATURE))) return false;
  return key === AI_FEATURE ? true : Boolean(await feature(key));
}

/** The refusal text for a switched-off AI feature (403 body). */
export function aiFeatureOffText(key) {
  const def = featureDef(key);
  return `“${def?.label || key}” is switched off (Settings → Features → AI).`;
}
