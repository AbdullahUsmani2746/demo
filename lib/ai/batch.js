// lib/ai/batch.js — background AI texts through the provider's batch API
// (phase 4, cost saving): morning summaries, the monthly report and watch
// explanations are not needed this second, so they may go as one batch at
// the provider's batch price (Anthropic Message Batches: half price — the cut
// is DATA, Providers → batch discount) and be collected on a later cron tick.
//
// Settings "aiSettings".batch (Admin → AI → Cost): enabled (default off) and
// per job; maxWaitMinutes — a batch not back by then is cancelled and its
// items are handed back as expired, so the caller makes the normal call.
// Only the FIRST model of the route's chain is used, and only when its
// provider has a batch API (lib/ai/providers: batchAdapterFor); otherwise
// submitBatch() says skipped and the caller makes the normal call (today's
// behaviour). Same prompt, same figure check against the facts (one try — an
// unverified text is handed back as such), cost logged with the discount in
// ai_messages (batched = true, AI Usage report).
//
// Where a batch is kept: ai_job_state "batch:<job>:<batch id>", info =
//   { status submitted | ended | expired, job, route, model_row_id,
//     submitted_at, items: [{ key, title, facts }], results: { key: { text,
//     verified, model, expired?, taken? } } }
// Bookkeeping only (not audited, like the other job states).
import prisma from "@/lib/prisma";
import { getRegistry, routeChain } from "@/lib/ai/registry";
import { checkBudget } from "@/lib/ai/budget";
import { batchAdapterFor, costOf } from "@/lib/ai/providers";
import { verifyAnswer } from "@/lib/ai/grounding";
import { getCompany } from "@/lib/company";
import { setJobState } from "@/lib/ai/jobState";
import { logAiUse, systemSubject, writerPrompt, writeTaskPrompt } from "@/lib/ai/write";

const PREFIX = "batch:";
/** Jobs and their switch in aiSettings.batch. */
export const BATCH_JOBS = { morning: "morningSummary", monthly: "monthlyReport", watch: "watch" };

/** Is batching on for this job (settings only — the provider is checked on submit)? */
export const batchWanted = (settings, job) => Boolean(settings?.batch?.enabled && settings.batch[BATCH_JOBS[job]]);

/**
 * Submit texts as one batch.
 * @param {object} a
 *   job      "morning" | "monthly" | "watch"
 *   route    ai_routes.code whose first model writes them
 *   subject  whose budget applies (systemSubject() for background jobs)
 *   items    [{ key, task, facts, maxWords, language, title, maxCap }]
 * @returns {Promise<{ batchId, submitted } | { skipped }>}
 */
export async function submitBatch({ job, route: routeCode, subject = systemSubject(), items }) {
  if (!items?.length) return { skipped: "nothing to send" };
  let registry;
  try {
    registry = await getRegistry();
  } catch (error) {
    return { skipped: `AI tables not available (${error?.code || error?.message})` };
  }
  if (!batchWanted(registry.settings, job)) return { skipped: "batching off" };
  const budget = await checkBudget(subject, registry.budgets);
  if (!budget.allowed) return { skipped: budget.message };
  const route = registry.routes.find((r) => r.code === routeCode) || registry.routes.find((r) => r.code === "default");
  const model = route ? routeChain(registry, route, { maxTier: budget.maxTier, needTools: false })[0] : null;
  if (!model) return { skipped: `no usable model on route "${routeCode}"` };
  const adapter = batchAdapterFor(model.provider);
  if (!adapter) return { skipped: `${model.provider.name} has no batch API` };

  const company = await getCompany().catch(() => null);
  const system = writerPrompt(company?.name || "the company", registry.settings.extraInstructions);
  const requests = items.map((it) => {
    const { words, prompt } = writeTaskPrompt(it);
    return {
      id: String(it.key).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64),
      model,
      system,
      messages: [{ role: "user", content: prompt }],
      maxTokens: Math.min(model.max_output_tokens || 1024, Math.max(400, words * 4)),
    };
  });
  let created;
  try {
    created = await adapter.createBatch(requests);
  } catch (error) {
    return { skipped: `batch refused: ${error?.message || error}` };
  }
  await setJobState(`${PREFIX}${job}:${created.id}`, {
    last_run_at: new Date(),
    info: {
      status: "submitted",
      job,
      route: route.code,
      model_row_id: model.id,
      submitted_at: new Date().toISOString(),
      items: items.map((it, i) => ({ key: String(it.key), id: requests[i].id, title: it.title || "AI texts", facts: it.facts })),
      results: {},
    },
  });
  return { batchId: created.id, submitted: items.length };
}

async function batchStates(job = null) {
  return prisma.aiJobState.findMany({ where: { code: { startsWith: job ? `${PREFIX}${job}:` : PREFIX } }, orderBy: { updated_at: "asc" } });
}

/**
 * Cron tick (every few minutes): fetch the results of finished batches, give
 * up on those past maxWaitMinutes, forget old ones. Never throws.
 * @returns {Promise<{ checked, ended, expired }>}
 */
export async function collectBatches() {
  const out = { checked: 0, ended: 0, expired: 0 };
  let registry;
  try {
    registry = await getRegistry({ fresh: true });
  } catch {
    return out;
  }
  const settings = registry.settings;
  for (const st of await batchStates()) {
    const info = st.info || {};
    const batchId = st.code.split(":").slice(2).join(":");
    // Finished batches are forgotten after three days.
    if (info.status !== "submitted") {
      if (Date.now() - new Date(st.updated_at).getTime() > 3 * 86_400_000) await prisma.aiJobState.delete({ where: { code: st.code } }).catch(() => {});
      continue;
    }
    out.checked += 1;
    const model = registry.modelById.get(info.model_row_id);
    const adapter = model ? batchAdapterFor(model.provider) : null;
    const age = Date.now() - new Date(info.submitted_at).getTime();
    const expire = async () => {
      if (adapter) await adapter.cancelBatch(batchId);
      const results = { ...(info.results || {}) };
      for (const it of info.items || []) if (!results[it.key]) results[it.key] = { text: null, verified: false, expired: true };
      await setJobState(st.code, { info: { ...info, status: "expired", results } });
      out.expired += 1;
    };
    if (!adapter) {
      await expire();
      continue;
    }
    try {
      const status = await adapter.batchStatus(batchId);
      if (!status.ended) {
        if (age > settings.batch.maxWaitMinutes * 60_000) await expire();
        continue;
      }
      const got = new Map((await adapter.batchResults(batchId)).map((r) => [r.id, r]));
      const results = { ...(info.results || {}) };
      for (const it of info.items || []) {
        const r = got.get(it.id);
        const started = Date.now();
        if (!r?.ok) {
          results[it.key] = { text: null, verified: false, error: r?.error || "no result" };
          continue;
        }
        const text = String(r.result.text || "").trim();
        const check = settings.grounding.enabled && text
          ? verifyAnswer(text, { toolData: [it.facts], question: "", tolerance: settings.grounding.tolerance, hadTools: true })
          : { verified: Boolean(text), unverified: [] };
        const verified = r.result.stopReason !== "refusal" && Boolean(text) && check.verified;
        results[it.key] = { text: text || null, verified, unverified: check.unverified || [], model: model.label };
        await logAiUse({
          userId: systemSubject().user.id,
          routeCode: info.route,
          title: it.title,
          question: `${it.title} (batch)`,
          text,
          unverified: check.unverified || [],
          modelId: model.id,
          totals: { ...r.result.usage, cost: costOf(model, r.result.usage, { batch: true }) },
          started,
          verified,
          batched: true,
        });
      }
      await setJobState(st.code, { info: { ...info, status: "ended", results } });
      out.ended += 1;
    } catch (error) {
      console.error("[ai] batch check failed:", error?.message);
      if (age > settings.batch.maxWaitMinutes * 60_000) await expire().catch(() => {});
    }
  }
  return out;
}

/**
 * One result of a job by key, once: { text, verified, model, expired } — or
 * { pending: true } while its batch is still running, or null when none.
 */
export async function takeBatchResult(job, key) {
  const k = String(key);
  for (const st of await batchStates(job)) {
    const info = st.info || {};
    if (!(info.items || []).some((it) => it.key === k)) continue;
    if (info.status === "submitted") return { pending: true };
    const r = info.results?.[k];
    if (!r || r.taken) continue;
    await setJobState(st.code, { info: { ...info, results: { ...info.results, [k]: { ...r, taken: true } } } });
    return r;
  }
  return null;
}

/** Hand every untaken result of a job to handler(key, result) and mark it taken. */
export async function drainBatchResults(job, handler) {
  let n = 0;
  for (const st of await batchStates(job)) {
    const info = st.info || {};
    if (info.status === "submitted") continue;
    const results = { ...(info.results || {}) };
    let changed = false;
    for (const [key, r] of Object.entries(results)) {
      if (r.taken) continue;
      try {
        await handler(key, r);
      } catch (error) {
        console.error(`[ai] batch result ${job}/${key} failed:`, error?.message);
      }
      results[key] = { ...r, taken: true };
      changed = true;
      n += 1;
    }
    if (changed) await setJobState(st.code, { info: { ...info, results } });
  }
  return n;
}

/** Admin → AI: the batches kept now (no facts). */
export async function batchList() {
  const rows = await batchStates();
  return rows.map((st) => ({
    code: st.code,
    job: st.info?.job,
    status: st.info?.status,
    items: (st.info?.items || []).length,
    submitted_at: st.info?.submitted_at,
    updated_at: st.updated_at,
  }));
}

