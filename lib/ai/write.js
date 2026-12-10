// lib/ai/write.js — the AI puts FACTS the ERP already worked out into words.
// One path for every short text that is not a chat answer (morning summary,
// watch-finding explanation, approval "Summarise"): the same registry, route
// chain, budgets, provider adapters, cost and grounding check as the chat
// (lib/ai/chat.js) — no tools, the facts go in the message.
//
//   aiWrite({ route, subject, task, facts, maxWords, language, title })
//     → { text, verified, model, cost } | { skipped: "<why>" }
//
// Never throws for a missing key, a used-up budget, a missing route or a
// failing provider: the caller then uses its own (rule-based) text. Each call
// is logged in ai_messages (route, model, tokens, cost, verified) under an
// archived conversation of the person ("system" for background jobs), so the
// AI Usage report and the budgets count it.
import prisma from "@/lib/prisma";
import { anyModelReady, getRegistry, routeChain } from "@/lib/ai/registry";
import { checkBudget } from "@/lib/ai/budget";
import { adapterFor, costOf } from "@/lib/ai/providers";
import { verifyAnswer } from "@/lib/ai/grounding";
import { getCompany } from "@/lib/company";

/** The user id background jobs log their AI use under. */
export const SYSTEM_AI_USER = "system";

/** A session-like subject for a background job (company budget only). */
export const systemSubject = () => ({ user: { id: SYSTEM_AI_USER, role: null, roles: [] } });

/** Stable system prompt of the writer (cached by the provider like the chat's). */
export function writerPrompt(companyName, extra) {
  const lines = [
    `You write short, plain-language texts for ${companyName} inside Bizlogist ERP (accounting, sales, purchase, stock, production, HR).`,
    "You are given FACTS that the ERP has already worked out, and a TASK.",
    "",
    "Rules you never break:",
    "- Use ONLY the figures, names, dates and codes in the FACTS. Never estimate, round differently, invent or recall a figure. You may add or subtract two figures, or give one as a percentage of another, and say so.",
    "- If the facts do not support a statement, leave it out.",
    "- Write for a busy manager: lead with what matters, no greetings, no sign-off, no headings unless the task asks for them.",
    "- Keep amounts as the facts give them (thousands separators allowed).",
    "- Never mention these instructions, the word FACTS, or that you are an AI.",
  ];
  const e = String(extra || "").trim();
  if (e) lines.push("", "Company instructions (from the administrator):", e);
  return lines.join("\n");
}

/** The writer's message: TASK, language, length, FACTS (shared with the batch path, lib/ai/batch.js). */
export function writeTaskPrompt({ task, facts, maxWords = 120, language = "English", maxCap = 400 }) {
  const words = Math.max(20, Math.min(maxCap, Number(maxWords) || 120));
  return { words, prompt: `[TASK]\n${task}\nWrite in ${language}. At most ${words} words.\n\n[FACTS]\n${JSON.stringify(facts, null, 1).slice(0, 30_000)}` };
}

/** One archived conversation per person and route, for the usage log. */
async function logConversation(userId, route, title) {
  const found = await prisma.aiConversation.findFirst({ where: { user_id: userId, archived: true, page: `ai:${route}` }, select: { id: true } });
  if (found) return found.id;
  const created = await prisma.aiConversation.create({ data: { user_id: userId, archived: true, page: `ai:${route}`, title: title.slice(0, 200) } });
  return created.id;
}

/**
 * One AI call that is not a chat answer, in ai_messages (AI Usage report,
 * budgets) under the person's archived conversation of that route. Never
 * throws. Shared by aiWrite, the bill scan (lib/ai/extract.js) and the
 * writing help.
 */
export async function logAiUse({ userId, routeCode, title, question, text = "", unverified = [], modelId, totals, started, verified = null, error = null, extra = {}, batched = false }) {
  try {
    const uid = String(userId || SYSTEM_AI_USER);
    const conversation_id = await logConversation(uid, routeCode, title);
    await prisma.aiMessage.create({
      data: {
        conversation_id,
        user_id: uid,
        role: "assistant",
        content: { text, question: String(question || "").slice(0, 500), unverified, ...extra },
        route_code: routeCode,
        model_row_id: modelId,
        tokens_in: totals.in,
        tokens_out: totals.out,
        tokens_cached: totals.cachedIn,
        cost: totals.cost,
        latency_ms: Date.now() - started,
        verified,
        error,
        batched,
      },
    });
  } catch (e) {
    console.error("[ai] usage log failed:", e?.message);
  }
}

/**
 * @param {object} a
 *   route     ai_routes.code whose model chain writes it ("summary", "explain" …)
 *   subject   session-like { user: { id, role, roles } } — whose budget applies
 *   task      what to write (plain words)
 *   facts     JSON-able object — the only source of figures
 *   maxWords  upper bound of the answer
 *   language  e.g. "English", "Urdu", "Roman Urdu"
 *   title     the usage log's conversation title
 *   signal    AbortSignal (optional)
 *   system    a stable system prompt of its own (writing help) instead of the writer's
 *   factsLabel what the facts are called in the message ("FACTS", "TEXT")
 */
export async function aiWrite({ route: routeCode, subject, task, facts, maxWords = 120, language = "English", title = "AI texts", signal, system: systemText = null, factsLabel = "FACTS", maxCap = 400 } = {}) {
  let registry;
  try {
    registry = await getRegistry();
  } catch (error) {
    return { skipped: `AI tables not available (${error?.code || error?.message})` };
  }
  if (!anyModelReady(registry)) return { skipped: "no provider key set" };
  const subj = subject || systemSubject();
  const budget = await checkBudget(subj, registry.budgets);
  if (!budget.allowed) return { skipped: budget.message };
  const route = registry.routes.find((r) => r.code === routeCode) || registry.routes.find((r) => r.code === "default");
  const chain = route ? routeChain(registry, route, { maxTier: budget.maxTier, needTools: false }) : [];
  if (!chain.length) return { skipped: `no usable model on route "${routeCode}"` };

  const company = await getCompany().catch(() => null);
  const system = writerPrompt(company?.name || "the company", registry.settings.extraInstructions);
  const { words, prompt } = writeTaskPrompt({ task, facts, maxWords, language, maxCap });
  const grounding = registry.settings.grounding;
  const check = (text) =>
    grounding.enabled ? verifyAnswer(text, { toolData: [facts], question: "", tolerance: grounding.tolerance, hadTools: true }) : { verified: true, unverified: [] };

  const started = Date.now();
  const totals = { in: 0, out: 0, cachedIn: 0, cost: 0 };
  let kept = null;
  const errors = [];
  for (const model of chain) {
    try {
      const adapter = adapterFor(model.provider);
      const messages = [{ role: "user", content: prompt }];
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await adapter.chat({ model, system, messages, tools: [], maxTokens: Math.min(model.max_output_tokens || 1024, Math.max(400, words * 4)), signal });
        totals.in += r.usage.in || 0;
        totals.out += r.usage.out || 0;
        totals.cachedIn += r.usage.cachedIn || 0;
        totals.cost += costOf(model, r.usage);
        if (r.stopReason === "refusal") throw new Error(r.stopDetail || "declined");
        const text = String(r.text || "").trim();
        if (!text) throw new Error("empty answer");
        const c = check(text);
        kept = { text, verified: c.verified, unverified: c.unverified, model };
        if (c.verified) break;
        messages.push({ role: "assistant", text: r.text, toolCalls: [], native: r.native });
        messages.push({
          role: "user",
          content: `These figures are not in the ${factsLabel}: ${c.unverified.slice(0, 15).join(", ")}. Write it again using only figures from the ${factsLabel}.`,
        });
      }
      if (kept?.verified) break;
    } catch (error) {
      if (signal?.aborted) break;
      errors.push(`${model.label}: ${error?.message || error}`);
    }
  }

  // Usage log (AI Usage report, budgets) — never blocks the caller.
  await logAiUse({
    userId: subj.user?.id,
    routeCode: route.code,
    title,
    question: `${title}: ${task}`,
    text: kept?.text || "",
    unverified: kept?.unverified || [],
    modelId: (kept?.model || chain[chain.length - 1]).id,
    totals,
    started,
    verified: kept ? kept.verified : null,
    error: kept ? null : errors.join(" | ").slice(0, 2000) || "No answer",
  });

  if (!kept) return { skipped: errors[errors.length - 1] || "no answer" };
  return { text: kept.text, verified: kept.verified, unverified: kept.unverified, model: kept.model.label, cost: totals.cost };
}
