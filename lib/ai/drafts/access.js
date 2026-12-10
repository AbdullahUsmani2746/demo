// lib/ai/drafts/access.js — SERVER ONLY. The drafts list / opener answer while
// either phase-3 feature that makes drafts is on (with ai.assistant).
import { aiFeature, aiFeatureOffText } from "@/lib/ai/features";
import { AI_PHASE3_FEATURES } from "@/lib/ai/catalog";

/** null when drafts may be read, else the refusal text. */
export async function draftsFeatureOff() {
  if ((await aiFeature(AI_PHASE3_FEATURES.billScan)) || (await aiFeature(AI_PHASE3_FEATURES.draftFromChat))) return null;
  return `${aiFeatureOffText(AI_PHASE3_FEATURES.billScan)} ${aiFeatureOffText(AI_PHASE3_FEATURES.draftFromChat)}`;
}
