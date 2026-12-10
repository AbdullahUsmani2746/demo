// GET /api/ai/monthly-reports/[id] — one monthly report with its facts and text
// (lib/ai/monthlyReport.js). Right ai.monthlyReport.view, features
// ai.assistant + ai.monthlyReport.
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { aiRoute, idParam } from "@/lib/ai/route";
import { AI_PERMS, AI_PHASE4_FEATURES } from "@/lib/ai/catalog";
import { monthName } from "@/lib/ai/monthlyReport";

export const dynamic = "force-dynamic";

export const GET = aiRoute(
  AI_PERMS.monthlyReportView,
  async (req, { params }) => {
    const id = idParam((await params).id);
    const report = await prisma.aiMonthlyReport.findUnique({ where: { id } });
    if (!report) return NextResponse.json({ error: "Report not found." }, { status: 404 });
    return NextResponse.json({ report: { ...report, title: monthName(report.month) } });
  },
  { features: [AI_PHASE4_FEATURES.monthlyReport] },
);
