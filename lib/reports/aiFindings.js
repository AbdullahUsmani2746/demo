// lib/reports/aiFindings.js — AI Findings report (/accounting/reports/aiFindings,
// right ai.watch.view, feature ai.watch): what the watch rules found
// (lib/ai/watch/*) with the voucher behind each (tran_id + tran_code → the
// report engine's voucher drill), the rule, its status and who decided it.
import { listFindings } from "@/lib/ai/watch/findings";

const val = (v) => (v && typeof v === "object" && !(v instanceof Date) ? v.value : v);

export async function getAiFindingsReport(filters = {}) {
  const { rows } = await listFindings(
    { status: val(filters.status) || "", rule: val(filters.rule), severity: val(filters.severity), dateFrom: filters.dateFrom, dateTo: filters.dateTo },
    { take: 20000 },
  );
  return rows.map((r) => ({
    id: r.id,
    found_at: r.found_at,
    dated: r.dated,
    rule: r.rule,
    severity: r.severity,
    status: r.status,
    record_ref: r.record_ref || "",
    finding: r.facts_text || "",
    explanation: r.explanation || "",
    decided_by: r.decided_by || "",
    decided_at: r.decided_at,
    note: r.note || "",
    tran_id: r.tran_id,
    tran_code: r.tran_code,
  }));
}

export function aiFindingsSummary(rows) {
  const n = (s) => rows.filter((r) => r.status === s).length;
  return { findings: rows.length, open: n("open"), seen: n("seen"), dismissed: n("dismissed"), resolved: n("resolved") };
}
