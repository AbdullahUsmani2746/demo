// lib/hr/coverage.js
// ============================================================
// WHAT HR COVERS FOR AN EMPLOYEE — salary & payroll, attendance, leave,
// advances & loans. Data, never code (CLAUDE.md rule 3): no employment type
// name is written anywhere.
//
// Settings → Features "hr.employeeCoverage" (default off = today: every
// employee is fully covered). While it is off nothing here narrows anything —
// stored values are kept but have no effect, and saves do not write them.
//
//   Employment type (Setup → Employee Type)   the default for everyone of
//     hr_payroll / hr_attendance / hr_leave /  that type (all on by default)
//     hr_loans  BOOLEAN NOT NULL
//   Employee (Employee → Job → HR applies)    one person's exception:
//     hr_payroll / …  BOOLEAN NULL             NULL = as the type, true / false
//
// prisma/sql/2026-12-04_hr_coverage.sql. An employee without a type is
// covered by everything.
//
// What "off" means:
//   payroll     not in payroll runs (eligibleEmployees), not on the Salary
//               page, no salary structure saved
//   attendance  not on the attendance screens / month view / dashboard, no
//               attendance or shift saved, punches kept but never turned into
//               days; payroll (if on) pays the whole month — nothing to deduct
//   leave       no leave balances, no leave request. Leave days are kept on
//               the attendance, so leave applies only where attendance does.
//   loans       no advance / loan / PF loan request
// History is never touched: what was recorded before stays as it was.
// HR scope (lib/hr/access.js) still applies on top of all of this.
// ============================================================
import prisma from "@/lib/prisma";
import { feature } from "@/lib/features/server";

export const COVERAGE_FEATURE = "hr.employeeCoverage";
export const COVERAGE_COLS = ["hr_payroll", "hr_attendance", "hr_leave", "hr_loans"];

export const HR_AREAS = {
  payroll: { col: "hr_payroll", label: "Salary & payroll", none: "no salary or payroll" },
  attendance: { col: "hr_attendance", label: "Attendance", none: "attendance is not tracked" },
  leave: { col: "hr_leave", label: "Leave", none: "no leave" },
  loans: { col: "hr_loans", label: "Advances & loans", none: "no advances or loans" },
};
export const HR_AREA_KEYS = Object.keys(HR_AREAS);

/** Is per-employee HR coverage switched on (Settings → Features)? */
export function coverageOn() {
  return feature(COVERAGE_FEATURE);
}

/** Select for coverage on an Employee read (own exceptions + the type's defaults). */
export const COVERAGE_SELECT = {
  hr_payroll: true,
  hr_attendance: true,
  hr_leave: true,
  hr_loans: true,
  employeetype: { select: { name: true, hr_payroll: true, hr_attendance: true, hr_leave: true, hr_loans: true } },
};

const areaOf = (area) => {
  const a = HR_AREAS[area];
  if (!a) throw new Error(`Unknown HR area "${area}"`);
  return a;
};

/**
 * Does HR `area` apply to this employee (loaded with COVERAGE_SELECT)?
 * `on` = the caller's `await coverageOn()` — false = everyone is covered.
 */
export function coversArea(emp, area, on) {
  const { col } = areaOf(area);
  if (!on) return true;
  if (area === "leave" && !coversArea(emp, "attendance", on)) return false;
  if (emp?.[col] === true || emp?.[col] === false) return emp[col];
  return emp?.employeetype?.[col] !== false;
}

/** { type, areas: { payroll: { on, from: "person" | "type" }, … } } — for the Employee page; null while the feature is off. */
export function coverageOf(emp, on) {
  if (!on) return null;
  const out = {};
  for (const area of HR_AREA_KEYS) {
    const { col } = HR_AREAS[area];
    const own = emp?.[col];
    out[area] = {
      on: coversArea(emp, area, on),
      from: own === true || own === false ? "person" : "type",
      type_default: emp?.employeetype?.[col] !== false,
    };
  }
  return { type: emp?.employeetype?.name ?? null, areas: out };
}

/** Prisma `Employee` where: the people HR `area` applies to ({} = everyone, while the feature is off). */
export async function coveredWhere(area) {
  areaOf(area);
  if (!(await coverageOn())) return {};
  return coveredWhereOn(area);
}

function coveredWhereOn(area) {
  const { col } = areaOf(area);
  if (area === "leave") return { AND: [coveredWhereOn("attendance"), ownCoveredWhere(col)] };
  return ownCoveredWhere(col);
}

function ownCoveredWhere(col) {
  return {
    OR: [
      { [col]: true },
      { [col]: null, OR: [{ employeetypeId: null }, { employeetype: { is: { [col]: true } } }] },
    ],
  };
}

/** The ids (of `ids`) HR `area` applies to (all of them while the feature is off). */
export async function coveredIds(ids, area, { db = prisma } = {}) {
  areaOf(area);
  const list = [...new Set((ids ?? []).map(Number).filter(Number.isInteger))];
  if (!list.length) return new Set();
  if (!(await coverageOn())) return new Set(list);
  const rows = await db.employee.findMany({ where: { AND: [{ id: { in: list } }, coveredWhereOn(area)] }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

/**
 * Refuse (422) when HR `area` does not apply to any of these employees:
 * "<name> (<employee type>): no leave". Never refuses while the feature is off.
 */
export async function assertCovered(ids, area, { db = prisma } = {}) {
  const list = [...new Set((Array.isArray(ids) ? ids : [ids]).map(Number).filter(Number.isInteger))];
  if (!list.length) return;
  const ok = await coveredIds(list, area, { db });
  const out = list.filter((id) => !ok.has(id));
  if (!out.length) return;
  const people = await db.employee.findMany({
    where: { id: { in: out } },
    select: { id: true, firstName: true, surname: true, employeetype: { select: { name: true } } },
  });
  const names = people
    .map((p) => `${[p.firstName, p.surname].filter((x) => x && x !== "-").join(" ") || `#${p.id}`}${p.employeetype?.name ? ` (${p.employeetype.name})` : ""}`)
    .join(", ");
  throw Object.assign(new Error(`${names}: ${areaOf(area).none} — see Employee → Job → HR applies.`), { status: 422 });
}
