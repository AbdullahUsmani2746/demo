// lib/ai/dailyCost.js — daily AI spend alert (phase 4, cost). Cron tick
// (instrumentation-node.js, every 5 minutes, while "ai.assistant" is on):
// today's AI spend (ai_messages.cost since midnight in the AI settings' time
// zone — chats, summaries, scans, batches, everything) against Admin → AI →
// Cost "daily limit" (aiSettings.dailyCost.limit, USD, 0 = off). Passing the
// early-warning percent and passing the limit each send event "aiDailyCost"
// once that day (who gets it: Admin → Notifications). The limit does not stop
// the assistant — the monthly budgets do that (lib/ai/budget.js).
import prisma from "@/lib/prisma";
import { emit } from "@/lib/notifications/emit";
import { NOTIFICATION_TYPES } from "@/lib/notifications/config";
import { aiFeature } from "@/lib/ai/features";
import { AI_EVENTS, AI_FEATURE } from "@/lib/ai/catalog";
import { getAiSettings, zonedParts } from "@/lib/ai/settings";
import { getJobState, setJobState } from "@/lib/ai/jobState";

const STATE = "aiDailyCost";

/** Midnight of today in a time zone, as a Date. */
export function zonedDayStart(now, timeZone) {
  const p = zonedParts(now, timeZone);
  const start = new Date(now.getTime() - (p.minutes * 60 + now.getUTCSeconds()) * 1000 - now.getUTCMilliseconds());
  return start;
}

/** Today's AI spend in USD. */
export async function spendToday(timeZone, now = new Date()) {
  const r = await prisma.aiMessage.aggregate({ where: { created_at: { gte: zonedDayStart(now, timeZone) } }, _sum: { cost: true } });
  return Number(r._sum.cost || 0);
}

const usd = (n) => `USD ${Number(n).toFixed(2)}`;

/** → null (off / nothing new) or { spent, limit, sent: [thresholds] } */
export async function runDailyCostCheck({ now = new Date() } = {}) {
  if (!(await aiFeature(AI_FEATURE))) return null;
  const settings = await getAiSettings({ fresh: true });
  const { limit, warnPercent } = settings.dailyCost;
  if (!limit) return null;
  const day = zonedParts(now, settings.timeZone).dateKey;
  const state = await getJobState(STATE);
  const already = state?.info?.day === day ? state.info.sent || [] : [];
  const spent = await spendToday(settings.timeZone, now);
  const due = [];
  if (warnPercent > 0 && spent >= (limit * warnPercent) / 100 && !already.includes(warnPercent)) due.push(warnPercent);
  if (spent >= limit && !already.includes(100)) due.push(100);
  if (!due.length) {
    if (state?.info?.day !== day) await setJobState(STATE, { last_run_at: now, info: { day, sent: [], spent } });
    return null;
  }
  const top = Math.max(...due);
  const over = top >= 100;
  await emit(prisma, AI_EVENTS.dailyCost, {
    title: over ? `AI spend today passed the daily limit (${usd(limit)})` : `AI spend today is at ${top}% of the daily limit`,
    message: `${usd(spent)} spent on the AI assistant today against a daily limit of ${usd(limit)} — see the AI Usage report.`,
    type: over ? NOTIFICATION_TYPES.WARNING : NOTIFICATION_TYPES.INFO,
    vars: { spent: spent.toFixed(2), limit: limit.toFixed(2), percent: String(Math.round((spent / limit) * 100)) },
  });
  // The early warning is not sent after the limit itself has been reported.
  const sent = [...new Set([...already, ...due, ...(over && warnPercent > 0 ? [warnPercent] : [])])];
  await setJobState(STATE, { last_run_at: now, info: { day, sent, spent } });
  return { spent, limit, sent: due };
}
