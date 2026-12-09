// lib/ai/stockCoverJob.js — the daily stock-out warning (feature ai.stockCover).
// Cron tick (instrumentation-node.js, every few minutes): once a day, from the
// time set on Admin → AI → Stock cover (company time zone), the items with
// fewer days of cover than set there (lib/ai/stockCover.js, no AI) are sent as
// event "aiStockCover" — who gets it: Admin → Notifications.
import prisma from "@/lib/prisma";
import { emit } from "@/lib/notifications/emit";
import { NOTIFICATION_TYPES } from "@/lib/notifications/config";
import { aiFeature } from "@/lib/ai/features";
import { AI_EVENTS, AI_PHASE2_FEATURES } from "@/lib/ai/catalog";
import { getAiSettings, hmMinutes, zonedParts } from "@/lib/ai/settings";
import { getJobState, setJobState } from "@/lib/ai/jobState";
import { STOCK_COVER_STATUS, stockCoverRows } from "@/lib/ai/stockCover";

const STATE = "stockCover:daily";
const fmt = (n) => (Number(n) || 0).toLocaleString("en-US", { maximumFractionDigits: 1 });

/** Send today's warning now (force) or when its time has come and it has not gone yet. */
export async function runStockCoverWarning({ force = false } = {}) {
  if (!(await aiFeature(AI_PHASE2_FEATURES.stockCover))) return { skipped: "feature off" };
  const settings = await getAiSettings({ fresh: true });
  const s = settings.stockCover;
  const now = zonedParts(new Date(), settings.timeZone);
  const state = await getJobState(STATE);
  if (!force && (now.minutes < hmMinutes(s.dailyAt) || state?.info?.day === now.dateKey)) return null;

  const rows = await stockCoverRows({ lookbackDays: s.lookbackDays, warnDays: s.warnDays, byGodown: s.byGodown, onlyShort: true });
  const short = rows.filter((r) => r.status === STOCK_COVER_STATUS.out || r.status === STOCK_COVER_STATUS.short);
  await setJobState(STATE, { last_run_at: new Date(), info: { day: now.dateKey, items: short.length } });
  if (!short.length) return { sent: 0, items: 0 };

  const list = short
    .slice(0, s.maxItemsInWarning)
    .map((r) => `${r.item}${s.byGodown ? ` (${r.godown_name})` : ""}: ${r.available <= 0 ? "out of stock" : `${fmt(r.days_cover)} days`}`)
    .join(" · ");
  const sent = await emit(prisma, AI_EVENTS.stockCover, {
    title: `${short.length} item${short.length === 1 ? "" : "s"} under ${s.warnDays} days of stock`,
    message: `${list}${short.length > s.maxItemsInWarning ? ` · and ${short.length - s.maxItemsInWarning} more` : ""} — open the Stock Cover report.`,
    type: NOTIFICATION_TYPES.WARNING,
    vars: { count: String(short.length), days: String(s.warnDays), list },
  });
  return { sent, items: short.length };
}
