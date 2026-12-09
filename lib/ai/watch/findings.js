// lib/ai/watch/findings.js — reading and deciding watch findings (ai_findings).
// List: holders of ai.watch.view (the Watch list, the AI Findings report).
// Decide (seen / dismissed / resolved / open again, with a note): holders of
// ai.watch.decide — a decision is a write through lib/prisma.js, so it is in
// the audit trail with who made it.
import prisma from "@/lib/prisma";
import { voucherHref } from "@/lib/vouchers/voucherLink";
import { FINDING_SEVERITIES, FINDING_STATUSES } from "@/lib/ai/catalog";

const dayStart = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
const dayEnd = (d) => {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
};

/** Prisma where of the list filters { status, rule, severity, dateFrom, dateTo, search }. */
export function findingsWhere(f = {}) {
  const where = {};
  const status = String(f.status || "");
  if (status === "active") where.status = { in: ["open", "seen"] };
  else if (FINDING_STATUSES.includes(status)) where.status = status;
  if (Number(f.rule)) where.rule_id = Number(f.rule);
  if (FINDING_SEVERITIES.includes(String(f.severity || ""))) where.severity = String(f.severity);
  if (f.dateFrom || f.dateTo) {
    where.found_at = {};
    if (f.dateFrom && !Number.isNaN(new Date(f.dateFrom).getTime())) where.found_at.gte = dayStart(f.dateFrom);
    if (f.dateTo && !Number.isNaN(new Date(f.dateTo).getTime())) where.found_at.lte = dayEnd(f.dateTo);
  }
  const q = String(f.search || "").trim();
  if (q) where.OR = [{ facts_text: { contains: q, mode: "insensitive" } }, { record_ref: { contains: q, mode: "insensitive" } }];
  return where;
}

/** Findings as list rows (voucher link, rule, who decided). */
export async function listFindings(f = {}, { take = 200, skip = 0 } = {}) {
  const where = findingsWhere(f);
  const [rows, total] = await Promise.all([
    prisma.aiFinding.findMany({ where, orderBy: [{ found_at: "desc" }, { id: "desc" }], take, skip, include: { rule: { select: { id: true, code: true, label: true, kind: true } } } }),
    prisma.aiFinding.count({ where }),
  ]);
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.decided_by).filter(Boolean))] } }, select: { id: true, name: true, email: true } });
  const userName = new Map(users.map((u) => [u.id, u.name || u.email]));
  return {
    total,
    rows: rows.map((r) => ({
      id: r.id,
      rule_id: r.rule_id,
      rule: r.rule?.label || "",
      kind: r.rule?.kind || "",
      severity: r.severity,
      status: r.status,
      found_at: r.found_at,
      dated: r.dated,
      tran_id: r.tran_id,
      tran_code: r.tran_code,
      record_ref: r.record_ref,
      facts: r.facts,
      facts_text: r.facts_text,
      explanation: r.explanation,
      href: r.tran_id && r.tran_code ? voucherHref({ tran_id: r.tran_id, tran_code: r.tran_code }) : null,
      decided_by: r.decided_by ? userName.get(r.decided_by) || r.decided_by : null,
      decided_at: r.decided_at,
      note: r.note,
    })),
  };
}

export class FindingError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Set a finding's status (seen / dismissed / resolved / open) with a note. Dismissing needs a note. */
export async function decideFinding(id, { status, note }, session) {
  if (!FINDING_STATUSES.includes(status)) throw new FindingError(`Status must be one of ${FINDING_STATUSES.join(", ")}.`);
  const text = String(note ?? "").trim().slice(0, 500);
  if ((status === "dismissed" || status === "resolved") && !text) throw new FindingError("Write a short note on why.");
  const found = await prisma.aiFinding.findUnique({ where: { id }, select: { id: true } });
  if (!found) throw new FindingError("Finding not found.", 404);
  return prisma.aiFinding.update({
    where: { id },
    data: status === "open" ? { status, decided_by: null, decided_at: null, note: text || null } : { status, decided_by: session.user.id, decided_at: new Date(), note: text || null },
  });
}
