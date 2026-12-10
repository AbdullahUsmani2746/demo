// lib/ai/watch/run.js — runs the active watch rules (feature ai.watch).
//
//   runWatchRules({ ruleIds, manual })   one pass; the cron calls it through
//                                        runWatchIfDue() every few minutes and
//                                        it runs when Admin → AI → Watch
//                                        settings "every … minutes" has passed
//
// Per rule: the vouchers entered since its watermark (ai_job_state
// "watch:<rule id>", first run = what was entered in the last day) → its
// detector (lib/ai/watch/detectors.js, deterministic) → new findings in
// ai_findings (one per rule + ref_key, audited) → with a provider key and
// Watch settings "AI explanation" on, a one-paragraph explanation written by
// the AI from the finding's facts only (lib/ai/write.js, figure-checked;
// unchecked text is not kept) → one notification per rule and run, event
// "aiWatchFinding" (who gets it: Admin → Notifications). Phase 4: with batching
// on (aiSettings.batch.watch) the explanations go as one batch at the batch
// price and are filled in later (applyWatchBatchResults, cron).
// Runs as a system job (runAsSystem in the cron): reads every voucher, also
// off books — the findings are shown only to holders of ai.watch.view.
import prisma from "@/lib/prisma";
import { emit } from "@/lib/notifications/emit";
import { NOTIFICATION_TYPES } from "@/lib/notifications/config";
import { aiFeature } from "@/lib/ai/features";
import { AI_EVENTS, AI_PHASE2_FEATURES, SUMMARY_ROUTE } from "@/lib/ai/catalog";
import { getAiSettings } from "@/lib/ai/settings";
import { getJobState, setJobState } from "@/lib/ai/jobState";
import { DETECTORS } from "@/lib/ai/watch/detectors";
import { resolveWatchParams, watchKind } from "@/lib/ai/watch/kinds";
import { aiWrite, systemSubject } from "@/lib/ai/write";
import { batchWanted, drainBatchResults, submitBatch } from "@/lib/ai/batch";

const RUN_STATE = "watch:run";

async function maxTranId() {
  const r = await prisma.transactionsMaster.aggregate({ _max: { tran_id: true } });
  return Number(r._max.tran_id) || 0;
}

/** First run of a rule: start after the vouchers entered more than a day ago. */
async function initialWatermark() {
  const r = await prisma.transactionsMaster.aggregate({ where: { created_at: { lt: new Date(Date.now() - 86_400_000) } }, _max: { tran_id: true } });
  return Number(r._max.tran_id) || 0;
}

/** The writer's task and facts for one finding (direct call or batch). */
const explainTask = (rule, finding) => ({
  task:
    `A watch rule "${rule.label}" flagged this entry. In one short paragraph, explain in plain words what is unusual about it and what a manager ` +
    "might check. Do not accuse anyone; say what the figures show.",
  facts: { rule: rule.label, ...finding.facts },
});

async function explainFinding(rule, finding) {
  const r = await aiWrite({
    route: SUMMARY_ROUTE,
    subject: systemSubject(),
    ...explainTask(rule, finding),
    maxWords: 90,
    title: "Watch findings",
  });
  return r.text && r.verified ? { text: r.text, model: r.model } : null;
}

/**
 * Cron tick: explanations that came back from a batch go on their findings;
 * a text that did not check out, or a batch given up, gets the normal call.
 */
export async function applyWatchBatchResults() {
  return drainBatchResults("watch", async (key, r) => {
    const finding = await prisma.aiFinding.findUnique({ where: { id: Number(key) }, include: { rule: true } });
    if (!finding || finding.explanation) return;
    const e = r.text && r.verified ? { text: r.text, model: r.model } : await explainFinding(finding.rule, finding);
    if (e) await prisma.aiFinding.update({ where: { id: finding.id }, data: { explanation: e.text, explanation_model: e.model } });
  });
}

/**
 * @param {{ ruleIds?: number[], manual?: boolean }} [opts]
 * @returns {Promise<{ skipped?: string, rules: Array<{ id, code, found, error? }> }>}
 */
export async function runWatchRules({ ruleIds = null, manual = false } = {}) {
  if (!(await aiFeature(AI_PHASE2_FEATURES.watch))) return { skipped: "feature off", rules: [] };
  const settings = await getAiSettings({ fresh: true });
  const rules = await prisma.aiWatchRule.findMany({
    where: { ...(ruleIds ? { id: { in: ruleIds } } : { is_active: true }) },
    orderBy: { id: "asc" },
  });
  const upto = await maxTranId();
  const out = [];
  for (const rule of rules) {
    const detector = DETECTORS[rule.kind];
    if (!detector || !watchKind(rule.kind)) {
      out.push({ id: rule.id, code: rule.code, found: 0, error: `unknown kind "${rule.kind}"` });
      continue;
    }
    const stateCode = `watch:${rule.id}`;
    try {
      const state = await getJobState(stateCode);
      const since = state?.watermark != null ? Number(state.watermark) : await initialWatermark();
      if (since >= upto) {
        out.push({ id: rule.id, code: rule.code, found: 0 });
        continue;
      }
      const limit = settings.watch.maxFindingsPerRun;
      const found = await detector({ params: resolveWatchParams(rule.kind, rule.params), since, upto, limit, settings });
      const created = [];
      for (const f of found) {
        const exists = await prisma.aiFinding.findUnique({ where: { rule_id_ref_key: { rule_id: rule.id, ref_key: f.ref_key } }, select: { id: true } });
        if (exists) continue;
        created.push(
          await prisma.aiFinding.create({
            data: {
              rule_id: rule.id,
              ref_key: f.ref_key,
              tran_id: f.tran_id ?? null,
              tran_code: f.tran_code ?? null,
              record_ref: f.record_ref ? String(f.record_ref).slice(0, 120) : null,
              dated: f.dated ? new Date(f.dated) : null,
              severity: rule.severity,
              facts: f.facts,
              facts_text: f.text,
            },
          }),
        );
      }
      // A full page may have more behind it: continue from the last one found.
      const lastSeen = found.length >= limit ? Math.max(since, ...found.map((f) => Number(f.tran_id) || 0)) : upto;
      await setJobState(stateCode, { watermark: BigInt(lastSeen > since ? lastSeen : upto), last_run_at: new Date(), info: { found: found.length, created: created.length, manual } });

      // Batch on (Admin → AI → Cost, lib/ai/batch.js): the explanations go as one
      // batch at the batch price and are filled in by applyWatchBatchResults().
      let batched = false;
      if (created.length && settings.watch.aiExplain && batchWanted(settings, "watch")) {
        const r = await submitBatch({
          job: "watch",
          route: SUMMARY_ROUTE,
          items: created.map((f) => ({ key: String(f.id), title: "Watch findings", maxWords: 90, ...explainTask(rule, f) })),
        });
        batched = !r.skipped;
      }
      if (created.length && settings.watch.aiExplain && !batched) {
        for (const f of created) {
          try {
            const e = await explainFinding(rule, f);
            if (e) await prisma.aiFinding.update({ where: { id: f.id }, data: { explanation: e.text, explanation_model: e.model } });
          } catch (error) {
            console.error("[ai] watch explanation failed:", error?.message);
          }
        }
      }
      if (created.length) {
        const list = created.slice(0, 3).map((f) => f.facts_text).join(" · ");
        await emit(prisma, AI_EVENTS.watchFinding, {
          title: `${rule.label}: ${created.length} new`,
          message: `${list}${created.length > 3 ? ` · and ${created.length - 3} more` : ""} — open the Watch list.`,
          type: rule.severity === "high" ? NOTIFICATION_TYPES.WARNING : NOTIFICATION_TYPES.INFO,
          vars: { rule: rule.label, count: String(created.length), list, severity: rule.severity },
        });
      }
      out.push({ id: rule.id, code: rule.code, found: created.length });
    } catch (error) {
      console.error(`[ai] watch rule ${rule.code} failed:`, error);
      out.push({ id: rule.id, code: rule.code, found: 0, error: error?.message?.slice(0, 300) || "failed" });
    }
  }
  await setJobState(RUN_STATE, { last_run_at: new Date(), info: { rules: out.length, manual } });
  return { rules: out };
}

/** Cron tick: run when the watch settings' "every … minutes" has passed. */
export async function runWatchIfDue() {
  if (!(await aiFeature(AI_PHASE2_FEATURES.watch))) return null;
  const settings = await getAiSettings({ fresh: true });
  const state = await getJobState(RUN_STATE);
  const last = state?.last_run_at ? new Date(state.last_run_at).getTime() : 0;
  if (Date.now() - last < settings.watch.everyMinutes * 60_000 - 30_000) return null;
  return runWatchRules();
}
