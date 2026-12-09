// lib/manufacturing/materialUsedFor.js
// ============================================================
// "Used For (A/c)" on Material Issue lines (feature
// "materialIssue.usedForAccount", lib/features/catalog.js; ported from SMS).
//
// A Material Issue (Material Consumption, tran_code 7) line may name the
// account the material was used for — stored on the line (Transactions.acno).
// It is a record only: the issue posts no amounts (damt / camt stay 0) and the
// stock still leaves the header godown. Shown on the voucher's view window and
// the Material Issuance report (lib/reports/materialLines.js).
//
// Feature off: nothing new is written — a line keeps an account only when the
// stored voucher already had that account on one of its lines (an edit never
// wipes what was saved while the feature was on). Values already stored are
// never touched by switching off.
// ============================================================
import prisma from "@/lib/prisma";
import { feature } from "@/lib/features/server";

export const MATERIAL_USED_FOR_FEATURE = "materialIssue.usedForAccount";
/** Voucher types whose lines carry the field (components/Category/constants.js). */
export const MATERIAL_USED_FOR_TYPES = new Set(["materialIssue"]);

const acnoOf = (line) => {
  const v = line?.acno && typeof line.acno === "object" ? line.acno.value : line?.acno;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * Settles `acno` on every line of a Material Issue body before it is saved —
 * mutates the lines (each gets an account number or null) and returns an error
 * message (422) or null. Other voucher types are left as they are.
 *   type          the voucher type (route param)
 *   lines         body.lines
 *   storedTranId  on an edit: the voucher being edited
 */
export async function applyMaterialUsedFor({ type, lines = [], storedTranId = null }) {
  if (!MATERIAL_USED_FOR_TYPES.has(type)) return null;
  const all = (Array.isArray(lines) ? lines : []).filter((l) => l && typeof l === "object");

  if (!(await feature(MATERIAL_USED_FOR_FEATURE))) {
    const kept = new Set();
    if (storedTranId) {
      const stored = await prisma.transactions.findMany({
        where: { tran_id: Number(storedTranId), acno: { not: null } },
        select: { acno: true },
      });
      for (const s of stored) kept.add(Number(s.acno));
    }
    for (const l of all) {
      const acno = acnoOf(l);
      l.acno = acno && kept.has(acno) ? acno : null;
    }
    return null;
  }

  for (const l of all) l.acno = acnoOf(l);
  const ids = [...new Set(all.map((l) => l.acno).filter(Boolean))];
  if (ids.length) {
    const found = await prisma.aCNO.findMany({ where: { acno: { in: ids } }, select: { acno: true } });
    const known = new Set(found.map((a) => a.acno));
    const bad = ids.find((id) => !known.has(id));
    if (bad) return `Used For (A/c): account ${bad} does not exist.`;
  }
  return null;
}
