// /api/ai/monthly-reports — the monthly management report (lib/ai/monthlyReport.js).
//   GET  → { reports: [{ id, month, status, … }], can: { run }, lastMonth }
//          right ai.monthlyReport.view
//   POST { month: "YYYY-MM" } → makes (or makes again) that month's report now
//          (normal AI call, never a batch) → { report }; right ai.monthlyReport.run
// Features ai.assistant + ai.monthlyReport (lib/ai/route.js).
import { NextResponse } from "next/server";
import { aiRoute, jsonBody } from "@/lib/ai/route";
import { AI_PERMS, AI_PHASE4_FEATURES } from "@/lib/ai/catalog";
import { generateMonthlyReport, lastMonth, listMonthlyReports } from "@/lib/ai/monthlyReport";
import { getAiSettings } from "@/lib/ai/settings";
import { can } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const opts = { features: [AI_PHASE4_FEATURES.monthlyReport] };

export const GET = aiRoute(
  AI_PERMS.monthlyReportView,
  async (req, { session }) => {
    const settings = await getAiSettings();
    return NextResponse.json({
      reports: await listMonthlyReports(),
      lastMonth: lastMonth(settings.timeZone),
      can: { run: await can(session, AI_PERMS.monthlyReportRun) },
    });
  },
  opts,
);

export const POST = aiRoute(
  AI_PERMS.monthlyReportRun,
  async (req, { session }) => {
    const body = await jsonBody(req);
    const month = String(body.month || "").trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "Pick a month (YYYY-MM)." }, { status: 400 });
    const now = new Date();
    const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    if (month >= current) return NextResponse.json({ error: "Only a month that has ended can be reported." }, { status: 400 });
    const report = await generateMonthlyReport({ ym: month, userId: session.user.id });
    return NextResponse.json({ report });
  },
  opts,
);
