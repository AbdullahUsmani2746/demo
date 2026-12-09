// lib/ai/settings.js — the ONE reader / writer of the AI assistant's company
// settings (Settings key "aiSettings", defaults in lib/ai/settingsDefs.js).
// Cached 30 s like the rest of the AI registry.
import prisma from "@/lib/prisma";
import { AI_SETTINGS_KEY, resolveAiSettings } from "@/lib/ai/settingsDefs";

export * from "@/lib/ai/settingsDefs";

const CACHE_MS = 30_000;
let cache = { at: 0, value: null };

export async function getAiSettings({ fresh = false } = {}) {
  if (!fresh && cache.value && Date.now() - cache.at < CACHE_MS) return cache.value;
  let raw = null;
  try {
    raw = (await prisma.settings.findUnique({ where: { key: AI_SETTINGS_KEY }, select: { value: true } }))?.value ?? null;
  } catch (error) {
    console.error("[ai] settings read failed, using defaults:", error?.message);
  }
  const value = resolveAiSettings(raw);
  cache = { at: Date.now(), value };
  return value;
}

/** Save (audited through lib/prisma.js); returns the resolved settings. */
export async function saveAiSettings(values) {
  const value = resolveAiSettings(values);
  await prisma.settings.upsert({
    where: { key: AI_SETTINGS_KEY },
    update: { value: JSON.stringify(value) },
    create: { key: AI_SETTINGS_KEY, value: JSON.stringify(value), description: "AI assistant settings (Admin → AI)" },
  });
  cache = { at: Date.now(), value };
  return value;
}
