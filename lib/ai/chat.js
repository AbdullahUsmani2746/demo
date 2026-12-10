// lib/ai/chat.js — one question, start to finish:
//   settings + registry → budget → conversation → route (lib/ai/router.js)
//   → the route's model chain, cheapest / first first:
//       manual tool loop (rounds limit from the route, tools run in parallel,
//       all results in one message) → grounding check (lib/ai/grounding.js):
//       unverified figures → one retry on the same model naming them →
//       still unverified → the next model in the chain → still unverified →
//       delivered with verified = false (the panel shows a warning)
//     a provider error or a refusal also moves to the next model
//   → saved to ai_messages (tokens, cost from the model row, tools, sources).
// Phase 4 (cost): only the route's tools are sent (lib/ai/tools toolDefsFor),
// "at most N words" goes with the question, a repeat of the same first question
// within aiSettings.answerCache.minutes is answered from the earlier verified
// answer with no AI call (lib/ai/answerCache.js), an answer cut off at the
// output limit moves on like an unverified one, and why each model was passed
// over is saved (ai_messages.escalations → AI Usage "Escalated because").
// emit(event, data) streams to the panel (app/api/ai/chat/route.js):
//   meta · text · reset · tool · sources · done · error
import prisma from "@/lib/prisma";
import { getCompany } from "@/lib/company";
import { anyModelReady, getRegistry, routeChain } from "@/lib/ai/registry";
import { NOT_CONNECTED_MESSAGE } from "@/lib/ai/catalog";
import { checkBudget } from "@/lib/ai/budget";
import { pickRoute } from "@/lib/ai/router";
import { adapterFor, AiProviderError, costOf } from "@/lib/ai/providers";
import { groundingNote, replyLanguageOf, systemPrompt, userTurn } from "@/lib/ai/prompt";
import { verifyAnswer } from "@/lib/ai/grounding";
import { runTool, toolDefsFor, toolStatusText } from "@/lib/ai/tools";
import { EXPLAIN_ROUTE } from "@/lib/ai/catalog";
import { explainSeed } from "@/lib/ai/explain";
import { ToolError } from "@/lib/ai/tools/shared";
import { answerCacheKey, findCachedAnswer, wantsFresh } from "@/lib/ai/answerCache";

export class AiUserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const todayText = () => {
  const d = new Date();
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `${iso} (${d.toLocaleDateString("en-GB", { weekday: "long" })})`;
};

const textOf = (content) => (content && typeof content === "object" ? String(content.text ?? "") : String(content ?? ""));

// Conversations not touched for retentionDays are removed, at most once an hour per server.
let lastPrune = 0;
async function pruneOld(retentionDays) {
  if (!retentionDays || Date.now() - lastPrune < 3_600_000) return;
  lastPrune = Date.now();
  const before = new Date(Date.now() - retentionDays * 86_400_000);
  try {
    await prisma.aiConversation.deleteMany({ where: { updated_at: { lt: before } } });
  } catch (error) {
    console.error("[ai] retention clean-up failed:", error?.message);
  }
}

async function conversationFor(session, conversationId, question, page) {
  if (conversationId) {
    const conv = await prisma.aiConversation.findFirst({ where: { id: conversationId, user_id: session.user.id } });
    if (!conv) throw new AiUserError("Conversation not found.", 404);
    return conv;
  }
  const title = question.replace(/\s+/g, " ").trim().slice(0, 80) || "New chat";
  return prisma.aiConversation.create({ data: { user_id: session.user.id, title, page: page ? String(page).slice(0, 300) : null } });
}

async function historyOf(conversationId, turns) {
  if (!turns) return [];
  const rows = await prisma.aiMessage.findMany({
    where: { conversation_id: conversationId, error: null },
    orderBy: { id: "desc" },
    take: turns * 2,
    select: { role: true, content: true },
  });
  const msgs = rows.reverse().map((r) => ({ role: r.role === "assistant" ? "assistant" : "user", content: textOf(r.content), text: textOf(r.content) }));
  // Must start with a question and alternate.
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  return msgs.map((m) => (m.role === "assistant" ? { role: "assistant", text: m.text, toolCalls: [] } : { role: "user", content: m.content }));
}

/** The tool loop on one model. Returns { text, toolData, usedTools, toolLog, usage, cost }. */
async function runOnModel({ model, system, baseMessages, tools, maxRounds, ctx, emit, signal, groundingCheck, seed = null }) {
  const adapter = adapterFor(model.provider);
  const usage = { in: 0, out: 0, cachedIn: 0, cacheWrite: 0 };
  let cost = 0;
  const messages = [...baseMessages];
  // Explain (lib/ai/explain.js): the tool calls the ERP already ran count as this turn's.
  const toolData = [...(seed?.data || [])];
  const toolLog = [...(seed?.log || [])];
  let rounds = 0;
  let answer = "";
  let retried = false;

  for (let calls = 0; calls < maxRounds + 3; calls++) {
    let started = false;
    const onText = (delta) => {
      if (!started && answer) emit("text", { delta: "\n\n" });
      started = true;
      emit("text", { delta });
    };
    const r = await adapter.chat({ model, system, messages, tools: model.supports_tools ? tools : [], onText, signal });
    for (const k of Object.keys(usage)) usage[k] += r.usage[k] || 0;
    cost += costOf(model, r.usage);
    if (r.stopReason === "refusal") throw new AiProviderError(r.stopDetail || "The model declined to answer.", { kind: "refusal" });
    if (r.toolCalls.length && r.stopReason === "max_tokens") throw new AiProviderError("The model's tool request was cut off (max tokens).", { kind: "truncated" });
    if (r.text) answer = answer ? `${answer}\n\n${r.text}` : r.text;

    // A final answer cut off at the model's output limit is not accepted as
    // verified: the chain moves on (escalation reason "max_tokens"); if no
    // later model does better it is delivered with a warning.
    if (!r.toolCalls.length && r.stopReason === "max_tokens") {
      return { text: answer, toolData, toolLog, usage, cost, check: { verified: false, figures: 0, unverified: [], truncated: true } };
    }

    if (r.toolCalls.length) {
      messages.push({ role: "assistant", text: r.text, toolCalls: r.toolCalls, native: r.native });
      let results;
      if (rounds >= maxRounds) {
        results = r.toolCalls.map((tc) => ({ id: tc.id, name: tc.name, isError: true, content: "Tool limit reached for this question — answer now with the results you already have." }));
      } else {
        rounds += 1;
        results = await Promise.all(
          r.toolCalls.map(async (tc) => {
            emit("tool", { id: tc.id, name: tc.name, status: "running", text: toolStatusText(tc.name, tc.input) });
            const res = await runTool(tc, ctx);
            emit("tool", { id: tc.id, name: tc.name, status: res.isError ? "error" : "done", text: toolStatusText(tc.name, tc.input) });
            toolLog.push({ name: tc.name, input: tc.input, ok: !res.isError, ...(res.isError ? { error: res.content.slice(0, 300) } : {}) });
            if (!res.isError) toolData.push(res.data);
            return res;
          }),
        );
      }
      messages.push({ role: "user", toolResults: results.map((x) => ({ id: x.id, content: x.content, isError: x.isError })) });
      continue;
    }

    // Final answer of this pass: check its figures once on this model.
    const check = groundingCheck(answer, toolData, toolLog.length > 0);
    if (check.verified || retried) return { text: answer, toolData, toolLog, usage, cost, check };
    retried = true;
    emit("reset", { reason: "checking figures" });
    messages.push({ role: "assistant", text: r.text, toolCalls: [], native: r.native });
    messages.push({ role: "user", content: groundingNote(check.unverified) });
    answer = "";
  }
  throw new AiProviderError("The model did not finish its answer.", { kind: "loop" });
}

/**
 * @param {object} a { session, cookie, origin, question, conversationId, page, pageTitle, emit, signal, explain }
 *   explain: an Explain context (lib/ai/explain.js ExplainContext, already
 *   checked by the route) — the answer goes through the "explain" route and
 *   starts from the tool calls the ERP runs for it.
 */
export async function runChat({ session, cookie, origin, question, conversationId, page, pageTitle, emit, signal, explain = null, fresh = false, spokenLanguage = null }) {
  const started = Date.now();
  const registry = await getRegistry();
  const settings = registry.settings;
  const q = String(question || "").trim();
  if (!q) throw new AiUserError("Ask a question.");
  if (q.length > settings.maxQuestionChars) throw new AiUserError(`The question is too long (at most ${settings.maxQuestionChars} characters).`);
  if (!anyModelReady(registry)) throw new AiUserError(NOT_CONNECTED_MESSAGE, 503);

  const budget = await checkBudget(session, registry.budgets);
  if (!budget.allowed) throw new AiUserError(budget.message, 429);

  pruneOld(settings.retentionDays);
  const conv = await conversationFor(session, conversationId, q, page);
  const history = await historyOf(conv.id, settings.historyTurns);
  const firstQuestion = history.length === 0 && !(await prisma.aiMessage.count({ where: { conversation_id: conv.id } }));
  await prisma.aiMessage.create({ data: { conversation_id: conv.id, user_id: session.user.id, role: "user", content: { text: q, page: page || null, ...(explain ? { explain: explain.kind } : {}) } } });

  // Repeat-answer cache (lib/ai/answerCache.js): no AI call, cost 0.
  // Urdu question (or spoken in Urdu) → the answer in Urdu (lib/ai/prompt.js).
  const replyLanguage = replyLanguageOf(q, spokenLanguage);
  const cacheKey = !explain && firstQuestion && settings.answerCache.minutes > 0 ? answerCacheKey({ question: q, page, language: replyLanguage }) : null;
  if (cacheKey && !fresh && !wantsFresh(q)) {
    const hit = await findCachedAnswer({ userId: session.user.id, key: cacheKey, minutes: settings.answerCache.minutes });
    if (hit) return replayCached({ session, conv, q, hit, emit, started });
  }

  // An Explain question goes to the "explain" route when it has a usable model.
  const explainRoute = explain ? registry.routes.find((r) => r.code === EXPLAIN_ROUTE && routeChain(registry, r, { maxTier: budget.maxTier }).length) : null;
  const picked = explainRoute ? { route: explainRoute, how: "explain", usage: null } : await pickRoute({ registry, question: q, page, maxTier: budget.maxTier, signal });
  const totals = { in: 0, out: 0, cachedIn: 0, cost: 0 };
  if (picked.usage) {
    totals.in += picked.usage.in || 0;
    totals.out += picked.usage.out || 0;
    totals.cachedIn += picked.usage.cachedIn || 0;
    totals.cost += picked.usage.cost || 0;
  }
  const route = picked.route;
  const chain = route ? routeChain(registry, route, { maxTier: budget.maxTier }) : [];
  if (!chain.length) {
    if (route?.private_only) throw new AiUserError("This kind of question is answered only by the company's own (private) model, and none is connected — see Admin → AI → Routing.", 503);
    throw new AiUserError(budget.maxTier ? "No AI model within your allowed tier is set up for this kind of question." : NOT_CONNECTED_MESSAGE, 503);
  }

  const company = await getCompany();
  const system = systemPrompt({ companyName: company?.name || "the company", extraInstructions: settings.extraInstructions, routeInstructions: route.instructions });
  const ctx = { session, cookie, origin, settings, sources: [], signal, conversationId: conv.id };
  // Only the route's tools (Admin → AI → Routing); the report catalogue only with run_report.
  const tools = await toolDefsFor(ctx, route);
  const turn = (extra = "") => `${userTurn({ question: q, today: todayText(), page, pageTitle, answerWords: settings.answerWords, replyLanguage })}${extra}`;
  const baseMessages = [...history, { role: "user", content: turn() }];
  let seed = null;
  if (explain) {
    let s;
    try {
      s = await explainSeed(ctx, explain);
    } catch (error) {
      if (error instanceof ToolError) throw new AiUserError(error.message, error.status === 403 ? 403 : 400);
      throw error;
    }
    for (const c of s.calls) emit("tool", { id: c.id, name: c.name, status: "done", text: toolStatusText(c.name, c.input) });
    baseMessages[baseMessages.length - 1] = {
      role: "user",
      content: turn(`

[Comparison worked out by the ERP — use these figures]
${JSON.stringify(s.facts).slice(0, 20_000)}`),
    };
    baseMessages.push({ role: "assistant", text: "", toolCalls: s.calls });
    baseMessages.push({ role: "user", toolResults: s.results.map((r) => ({ id: r.id, content: r.content, isError: false })) });
    seed = { data: [s.facts, ...s.results.map((r) => r.data)], log: s.calls.map((c) => ({ name: c.name, input: c.input, ok: true, seeded: true })), sources: [...ctx.sources] };
  }
  const groundingCheck = (answer, toolData, hadTools) =>
    settings.grounding.enabled
      ? verifyAnswer(answer, { toolData, question: q, tolerance: settings.grounding.tolerance, hadTools })
      : { verified: true, figures: 0, unverified: [] };

  emit("meta", { conversationId: conv.id, route: route.code, routeLabel: route.label, model: chain[0].label, how: picked.how });

  let final = null;
  let lastUnverified = null;
  const errors = [];
  // Why each model was passed over (ai_messages.escalations, AI Usage report "Escalated because").
  const escalations = [];
  for (let i = 0; i < chain.length; i++) {
    const model = chain[i];
    if (i > 0) {
      emit("reset", { reason: "trying another model" });
      emit("meta", { conversationId: conv.id, route: route.code, routeLabel: route.label, model: model.label, how: "escalated" });
    }
    ctx.sources = seed ? [...seed.sources] : [];
    try {
      const res = await runOnModel({ model, system, baseMessages, tools, maxRounds: route.max_tool_rounds, ctx, emit, signal, groundingCheck, seed });
      totals.in += res.usage.in;
      totals.out += res.usage.out;
      totals.cachedIn += res.usage.cachedIn;
      totals.cost += res.cost;
      const attempt = { ...res, model, sources: [...ctx.sources] };
      if (res.check.verified) {
        final = attempt;
        break;
      }
      escalations.push({
        model: model.label,
        model_id: model.id,
        reason: res.check.truncated
          ? "max_tokens: the answer was cut off at the model's output limit"
          : `grounding: figures not found in the reports (${(res.check.unverified || []).slice(0, 5).join(", ")})`,
      });
      lastUnverified = attempt;
    } catch (error) {
      if (signal?.aborted || error?.kind === "aborted") throw new AiUserError("Stopped.", 499);
      errors.push(`${model.label}: ${error?.message || error}`);
      escalations.push({ model: model.label, model_id: model.id, reason: `${error?.kind || "error"}: ${String(error?.message || error).slice(0, 200)}` });
      console.error(`[ai] ${model.label} failed:`, error?.message || error);
    }
  }
  if (!final && lastUnverified) {
    final = lastUnverified;
    // The streamed text may belong to a later failed model: send the kept answer again.
    emit("reset", { reason: "final answer" });
    emit("text", { delta: final.text });
  }

  const latency = Date.now() - started;
  if (!final) {
    const msg = await prisma.aiMessage.create({
      data: {
        conversation_id: conv.id,
        user_id: session.user.id,
        role: "assistant",
        content: { text: "", question: q },
        route_code: route.code,
        model_row_id: chain[chain.length - 1].id,
        tokens_in: totals.in,
        tokens_out: totals.out,
        tokens_cached: totals.cachedIn,
        cost: totals.cost,
        latency_ms: latency,
        error: errors.join(" | ").slice(0, 2000) || "No answer",
        escalations: escalations.length ? escalations : undefined,
      },
    });
    await prisma.aiConversation.update({ where: { id: conv.id }, data: { updated_at: new Date() } });
    throw new AiUserError(`The assistant could not answer right now. ${errors[errors.length - 1] || ""}`.trim() + ` (ref ${msg.id})`, 502);
  }

  const sources = dedupeSources(final.sources);
  // The answering model's own entry is not an escalation.
  const passedOver = [...escalations];
  if (!final.check.verified) {
    const k = passedOver.map((e) => e.model_id).lastIndexOf(final.model.id);
    if (k >= 0) passedOver.splice(k, 1);
  }
  // Kept for the repeat-answer cache only when verified and nothing was prepared (a draft is never repeated).
  const cacheable = cacheKey && final.check.verified && !final.toolLog.some((t) => t.name === "prepare_draft") && !sources.some((x) => x.type === "draft");
  const saved = await prisma.aiMessage.create({
    data: {
      conversation_id: conv.id,
      user_id: session.user.id,
      role: "assistant",
      content: { text: final.text, question: q, unverified: final.check.unverified, ...(final.check.truncated ? { truncated: true } : {}), ...(cacheable ? { cacheKey } : {}) },
      route_code: route.code,
      model_row_id: final.model.id,
      tokens_in: totals.in,
      tokens_out: totals.out,
      tokens_cached: totals.cachedIn,
      cost: totals.cost,
      latency_ms: latency,
      tool_calls: final.toolLog,
      sources,
      verified: final.check.verified,
      escalations: passedOver.length ? passedOver : undefined,
    },
  });
  await prisma.aiConversation.update({ where: { id: conv.id }, data: { updated_at: new Date() } });
  emit("sources", { sources });
  emit("done", {
    messageId: saved.id,
    conversationId: conv.id,
    verified: final.check.verified,
    unverified: final.check.unverified,
    truncated: Boolean(final.check.truncated),
    model: final.model.label,
    route: route.code,
    cost: Number(totals.cost.toFixed(6)),
    tokens: { in: totals.in, out: totals.out, cached: totals.cachedIn },
    latencyMs: latency,
  });
}

/** A repeat of an answer given moments ago (lib/ai/answerCache.js): no AI call, cost 0. */
async function replayCached({ session, conv, q, hit, emit, started }) {
  const text = String(hit.content?.text || "");
  const sources = Array.isArray(hit.sources) ? hit.sources : [];
  emit("meta", { conversationId: conv.id, route: hit.route_code, routeLabel: "Answered a moment ago", model: "from a moment ago", how: "cache" });
  emit("text", { delta: text });
  const saved = await prisma.aiMessage.create({
    data: {
      conversation_id: conv.id,
      user_id: session.user.id,
      role: "assistant",
      content: { text, question: q, unverified: [], fromCache: { at: hit.created_at } },
      route_code: hit.route_code,
      model_row_id: hit.model_row_id,
      cost: 0,
      latency_ms: Date.now() - started,
      sources,
      verified: true,
      cache_hit_of: hit.cache_hit_of || hit.id,
    },
  });
  await prisma.aiConversation.update({ where: { id: conv.id }, data: { updated_at: new Date() } });
  emit("sources", { sources });
  emit("done", {
    messageId: saved.id,
    conversationId: conv.id,
    verified: true,
    unverified: [],
    model: "from a moment ago",
    route: hit.route_code,
    cost: 0,
    tokens: { in: 0, out: 0, cached: 0 },
    latencyMs: Date.now() - started,
    fromCache: { at: hit.created_at },
  });
}

function dedupeSources(list) {
  const seen = new Set();
  const out = [];
  for (const s of list || []) {
    const k = `${s.type}|${s.href || s.label}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out.slice(0, 12);
}
