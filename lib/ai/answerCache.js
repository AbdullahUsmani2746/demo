// lib/ai/answerCache.js — the repeat-answer cache (phase 4, cost saving).
// The same person asking the same question (case, spaces and punctuation
// ignored) on the same page, as the first question of a chat, within
// aiSettings.answerCache.minutes (default 30; 0 = off) gets the answer they
// were given then — no AI call, cost 0, saved as its own ai_messages row with
// cache_hit_of = the answer it repeats (the AI Usage report counts them).
// Only verified answers are kept for this, never one that prepared a draft,
// never an Explain answer, never a follow-up (the earlier turns change its
// meaning). Same person = same access, so nobody sees another's figures.
// "Ask again fresh" in the panel (fresh: true), or words like "refresh" /
// "again" / "latest" in the question, always ask the AI.
import { createHash } from "node:crypto";
import prisma from "@/lib/prisma";

/** Lower case, letters / digits only, single spaces (any script). */
export const normaliseQuestion = (q) =>
  String(q || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const FRESH_WORDS = /(^|\s)(refresh|fresh|again|latest|now|current|update|updated|dobara|abhi|taza)(\s|$)/;
const FRESH_URDU = /(دوبارہ|تازہ|ابھی)/;

/** The person asks for an up-to-date answer in the question itself. */
export const wantsFresh = (q) => {
  const n = normaliseQuestion(q);
  return FRESH_WORDS.test(n) || FRESH_URDU.test(n);
};

/** The key an answer is kept under: question + page (its filters are in the URL) + the reply language when one is forced (Urdu). */
export const answerCacheKey = ({ question, page, language = null }) =>
  createHash("sha256").update(`${normaliseQuestion(question)}|${String(page || "").slice(0, 300)}${language ? `|${language}` : ""}`).digest("hex").slice(0, 40);

/** The newest verified answer of this person under this key within the window, or null. */
export async function findCachedAnswer({ userId, key, minutes }) {
  if (!minutes || !key) return null;
  return prisma.aiMessage.findFirst({
    where: {
      user_id: userId,
      role: "assistant",
      error: null,
      verified: true,
      created_at: { gte: new Date(Date.now() - minutes * 60_000) },
      content: { path: ["cacheKey"], equals: key },
    },
    orderBy: { id: "desc" },
    select: { id: true, content: true, sources: true, route_code: true, model_row_id: true, created_at: true, cache_hit_of: true },
  });
}
