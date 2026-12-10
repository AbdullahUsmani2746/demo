// lib/bi/morning.js — the morning summary (cron in instrumentation-node.js).
//
// Who gets it is data: the recipients of the "biMorningSummary" event on
// Admin → Notifications (Super Admin by default). For each of them: their own
// landing dashboard that has headline cards, its headline and "needs
// attention" figures for yesterday — run under THEIR data access, never
// someone else's — written as one sentence (lib/bi/summary.js) and sent as a
// notification (bell + phone, lib/notifications/push.js).
//
// Settings → Features "ai.morningSummary" (with "ai.assistant") on: the same
// figures go to the AI as facts (summaryFacts) and it writes a headline, a few
// points and what needs attention (lib/ai/write.js — route "summary", the
// recipient's AI budget, every figure checked against those facts). No key,
// budget used up, the person switched off on Admin → AI → Summaries, or a
// figure that does not check out → the usual sentence, unchanged. Hour,
// language and length per person: Settings "aiSettings".morningSummary.
// Feature off: sent at 08:00 exactly as before.
import prisma from "@/lib/prisma";
import { emit, resolveRecipients } from "@/lib/notifications/emit";
import { subjectForUser } from "@/lib/auth/roleCatalog";
import { allowedDatasets, dashboardsFor } from "./access";
import { runQuestion } from "./engine";
import { buildSummary, summaryFacts } from "./summary";

const EVENT = "biMorningSummary";
const PERIOD = "yday";
/** The hour the summary goes out while "ai.morningSummary" is off (unchanged). */
export const DEFAULT_MORNING_HOUR = 8;

/** The first dashboard of this person (landing first) with headline cards. */
async function pickDashboard(subject) {
  const mine = await dashboardsFor(subject);
  for (const d of mine) {
    const full = await prisma.biDashboard.findUnique({ where: { id: d.id } });
    if (full?.is_active && (full.layout?.sections ?? []).some((s) => s.kind === "hero" && s.items?.length)) return full;
  }
  return null;
}

async function summaryFor(subject) {
  const dash = await pickDashboard(subject);
  if (!dash) return null;
  const wanted = (dash.layout.sections ?? []).filter((s) => s.kind === "hero" || s.kind === "attention").flatMap((s) => s.items ?? []);
  const ids = [...new Set(wanted.map((i) => i.questionId))];
  const [questions, allowed] = await Promise.all([prisma.biQuestion.findMany({ where: { id: { in: ids } } }), allowedDatasets(subject)]);
  const results = {};
  for (const q of questions) {
    if (allowed && !allowed.has(q.dataset)) continue;
    try {
      results[q.id] = { name: q.name, config: q.config, result: await runQuestion(q.config, { session: subject, period: PERIOD }) };
    } catch {
      /* a figure this person may not see is simply left out */
    }
  }
  const s = buildSummary(dash.layout, results, PERIOD, { compare: true });
  return s ? { dashboard: dash, text: `${s.lead} ${s.rest}`.trim(), facts: summaryFacts(dash.layout, results, PERIOD) } : null;
}

/** AI on for the morning summary? → { settings } or null. Imported lazily: the BI module must not need the AI one. */
async function aiMorning() {
  const { aiFeature } = await import("@/lib/ai/features");
  if (!(await aiFeature("ai.morningSummary"))) return null;
  const { getAiSettings, zonedParts } = await import("@/lib/ai/settings");
  const settings = await getAiSettings({ fresh: true });
  const batch = await import("@/lib/ai/batch");
  return { settings, dateKey: zonedParts(new Date(), settings.timeZone).dateKey, batch: batch.batchWanted(settings, "morning") ? batch : null };
}

const MORNING_TASK =
  "Write this person's morning summary of yesterday from their dashboard figures: one headline sentence, then 3 to 5 short points " +
  "(each starting with '- '), then one line starting 'Needs attention:' if anything is listed under needs_attention. Plain words, no greeting.";

async function aiText(subject, facts, prefs) {
  const { aiWrite } = await import("@/lib/ai/write");
  const r = await aiWrite({
    route: "summary",
    subject,
    task: MORNING_TASK,
    facts,
    maxWords: prefs.maxWords,
    language: prefs.language,
    title: "Morning summaries",
  });
  return r.text && r.verified ? r.text : null;
}

/**
 * Send the morning summaries due now. The cron calls it every hour on the hour.
 *   While "ai.morningSummary" is off everyone gets it at 08:00 Pakistan time
 *   (as always); on, each person at their own hour (Admin → AI → Summaries),
 *   read in the AI settings' time zone.
 *   force: send to everyone now (whatever the hour).
 * Returns how many went out.
 */
export async function runMorningSummaries({ now = new Date(), force = false } = {}) {
  const ai = await aiMorning().catch((e) => {
    console.error("[bi] AI morning summary settings failed:", e?.message);
    return null;
  });
  const hourIn = (timeZone) => Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now)) % 24;
  const hour = force ? null : hourIn(ai ? ai.settings.timeZone : "Asia/Karachi");
  if (!ai && !force && hour !== DEFAULT_MORNING_HOUR) return 0;
  const resolved = await resolveRecipients(prisma, EVENT);
  if (!resolved?.recipients?.size) return 0;
  const users = await prisma.user.findMany({ where: { id: { in: [...resolved.recipients] }, isActive: true }, select: { id: true, role: true, email: true } });
  let sent = 0;
  for (const u of users) {
    const ms = ai?.settings.morningSummary;
    const own = ms?.people?.[u.id] || {};
    const due = force || (ai ? (own.hour ?? ms.hour) === hour : hour === DEFAULT_MORNING_HOUR);
    if (!due) continue;
    try {
      const subject = await subjectForUser(u);
      const s = await summaryFor(subject);
      if (!s) continue;
      let text = s.text;
      let byAi = false;
      // Batch on: the text written from last hour's batch (submitMorningBatch), if it checked out.
      const fromBatch = ai && !own.off && s.facts && ai.batch ? await ai.batch.takeBatchResult("morning", morningKey(ai, u)).catch(() => null) : null;
      if (fromBatch?.text && fromBatch.verified) {
        text = fromBatch.text;
        byAi = true;
      } else if (ai && !own.off && s.facts) {
        try {
          const written = await aiText(subject, s.facts, { language: own.language || ms.language, maxWords: own.maxWords || ms.maxWords });
          if (written) {
            text = written;
            byAi = true;
          }
        } catch (e) {
          console.error("[bi] AI morning summary failed for", u.id, e?.message);
        }
      }
      sent += await emit(prisma, EVENT, {
        title: `Yesterday at a glance — ${s.dashboard.name}`,
        message: text,
        onlyUserIds: [u.id],
        vars: { summary: text, dashboard: s.dashboard.name, written_by: byAi ? "AI" : "rules" },
      });
    } catch (e) {
      console.error("[bi] morning summary failed for", u.id, e.message);
    }
  }
  if (ai?.batch && !force) await submitMorningBatch({ ai, users, hour }).catch((e) => console.error("[bi] morning summary batch failed:", e?.message));
  return sent;
}

/**
 * Batch on (aiSettings.batch.morningSummary, lib/ai/batch.js): an hour before
 * each person's time their figures go to the AI as one batch at the batch
 * price; at their time the text is taken from it (or, not back / not
 * checked out, the normal call). Not for summaries due at midnight ("yesterday"
 * changes at that hour).
 */
const morningKey = (ai, u) => `${ai.dateKey}:${u.id}`;

async function submitMorningBatch({ ai, users, hour }) {
  const next = (hour + 1) % 24;
  if (next === 0) return;
  const ms = ai.settings.morningSummary;
  const items = [];
  for (const u of users) {
    const own = ms.people?.[u.id] || {};
    if (own.off || (own.hour ?? ms.hour) !== next) continue;
    const subject = await subjectForUser(u);
    const s = await summaryFor(subject).catch(() => null);
    if (!s?.facts) continue;
    items.push({ key: morningKey(ai, u), task: MORNING_TASK, facts: s.facts, maxWords: own.maxWords || ms.maxWords, language: own.language || ms.language, title: "Morning summaries" });
  }
  if (items.length) await ai.batch.submitBatch({ job: "morning", route: "summary", items });
}
