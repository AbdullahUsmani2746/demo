// lib/quality/qc.js — Quality Control rules shared by the QC screens and routes.
// Client-safe (no Prisma).
//
//   QC_STATUS          the five QualityMaster statuses with the words the screens use
//                      (DRAFT = Pending, HOLD = On hold, REWORK = Re-test,
//                      APPROVED = Passed, REJECTED = Failed)
//   attemptState       which attempts are closed, which one is open, the hold reason
//   nextStatuses       which decisions a production QC may take from its status
//   DECISIONS          the decisions as the screens offer them (label, help)
//   checkResult        a realized value against its standard → "pass" | "fail" | null
//   sheetVerdict       the rows of one attempt → { filled, total, failed, verdict }
//
// A standard is free text on Item → Quality parameters. checkResult only gives a
// verdict for standards it can read without guessing: a range ("50-60",
// "50 to 60"), a limit (">= 30", "≤ 5", "min 30", "max 5"), a tolerance
// ("30 ± 2", "30 +/- 2") or a word compared word for word ("Smooth" = "smooth").
// Anything else (a single target number, a sentence) gets no verdict — the
// checker decides, the screen does not colour it.

export const QC_STATUS = {
  DRAFT: { label: "Pending", tone: "muted", hint: "Results not decided yet" },
  HOLD: { label: "On hold", tone: "warn", hint: "Waiting — reason recorded" },
  REWORK: { label: "Re-test", tone: "warn", hint: "Sent back for rework; the next attempt is tested" },
  APPROVED: { label: "Passed", tone: "ok", hint: "Approved — batch number given" },
  REJECTED: { label: "Failed", tone: "bad", hint: "Rejected — reason recorded" },
};

export const QC_STATUS_ORDER = ["DRAFT", "HOLD", "REWORK", "APPROVED", "REJECTED"];

/** Decisions that need a reason. */
export const NEEDS_REASON = new Set(["REJECTED", "HOLD", "REWORK"]);

// ── Attempts ────────────────────────────────────────────────────────────────
// A batch is tested in attempts 1, 2, 3 … (Settings → Features
// "quality.maxAttempts" may cap them). Only the open attempt takes results.
//   Re-test (REWORK) and Failed (REJECTED) CLOSE the attempt: the reason is
//     written on that attempt's QualityDetail rows (reject_reason) — or on a
//     "qa_decision" row when it has no results.
//   On hold keeps the attempt open: its reason is a "qa_note" row
//     (quality_standard "HOLD"), which never closes an attempt. A re-test of a
//     failed batch keeps its reason the same way (quality_standard "REWORK").
//   Back to testing (HOLD → DRAFT) releases the hold; the attempt goes on.
// QCs held before qa_note rows existed carried the hold reason on the attempt's
// rows; attemptState reads those as open (and the next decision moves the
// reason into a qa_note row — lib/quality/productionQc.js).

/** Marker rows in QualityDetail that are not parameters. */
export const DECISION_ROW = "qa_decision";
export const NOTE_ROW = "qa_note";
export const MARKER_ROWS = new Set([DECISION_ROW, NOTE_ROW, "store_receiving_entry"]);

// Legacy status rows (attempt_no = itcd × 1000) are not attempts.
export const isAttempt = (n) => Number.isInteger(n) && n > 0 && n < 1000;

/** Settings → Features "quality.maxAttempts" → a number, or null (no limit). */
export const attemptLimitOf = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * Where a production QC stands, from its QualityDetail rows.
 * @param {{id?:number, attempt_no:number, parameter_name:string, reject_reason?:string|null, quality_standard?:string}[]} details
 * @param {string} status QualityMaster.status
 * @returns {{ closed:number[], current:number, open:number, tested:number[], reasonOf:Map<number,string>,
 *            holdReason:string|null, legacyHold:boolean, notes:object[] }}
 *   current = the attempt the QC is on (the open one; for Failed the failed one;
 *   for Passed the one that was passed)
 */
export function attemptState(details = [], status = "DRAFT") {
  const s = String(status || "DRAFT").toUpperCase();
  const rows = details.filter((d) => isAttempt(Number(d.attempt_no)));
  const notes = rows.filter((d) => d.parameter_name === NOTE_ROW).sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  const real = rows.filter((d) => d.parameter_name !== NOTE_ROW);
  const tested = [...new Set(real.map((d) => Number(d.attempt_no)))].sort((a, b) => a - b);
  const reasonOf = new Map();
  for (const d of real) {
    const r = String(d.reject_reason || "").trim();
    if (r && !reasonOf.has(Number(d.attempt_no))) reasonOf.set(Number(d.attempt_no), r);
  }
  const closedSet = new Set(reasonOf.keys());

  // Held before qa_note rows: the reason on the last attempt is the hold reason.
  const holdNotes = notes.filter((n) => n.quality_standard === "HOLD");
  const legacyHold = s === "HOLD" && holdNotes.length === 0 && tested.length > 0 && closedSet.has(tested[tested.length - 1]);
  let holdReason = null;
  if (legacyHold) {
    const last = tested[tested.length - 1];
    holdReason = reasonOf.get(last) || null;
    closedSet.delete(last);
    reasonOf.delete(last);
  } else if (s === "HOLD") {
    holdReason = holdNotes.length ? holdNotes[holdNotes.length - 1].reject_reason || null : null;
  }

  const closed = [...closedSet].sort((a, b) => a - b);
  const lastClosed = closed.length ? closed[closed.length - 1] : 0;
  const open = lastClosed + 1;
  let current = open;
  if (s === "REJECTED") current = lastClosed || Math.max(1, tested[tested.length - 1] || 1);
  else if (s === "APPROVED" && !tested.includes(open)) current = tested.length ? tested[tested.length - 1] : open;
  // The passed attempt is not a closed one (a reason on it is an old hold reason).
  if (s === "APPROVED" && closedSet.has(current)) closed.splice(closed.indexOf(current), 1);
  return { closed, current, open, tested, reasonOf, holdReason, legacyHold, notes };
}

/** The decisions as the screens offer them. `help` may use {next} (the next attempt). */
export const DECISIONS = {
  APPROVED: { label: "Pass", help: "The batch passes: it gets its batch number and the certificate. Final." },
  HOLD: { label: "Put on hold", help: "Wait for a check before deciding. The attempt stays open — results can still be entered." },
  DRAFT: { label: "Back to testing", help: "Release the hold and carry on testing this attempt." },
  REWORK: { label: "Re-test", help: "Production corrects the batch; QC tests it again as attempt {next}." },
  REJECTED: { label: "Fail", help: "The batch fails. Prints the non-conformity report." },
};

/**
 * Production QC: the decisions open from a status.
 *   Passed is final (a batch number was given and the order may be posted).
 *   A failed batch may only be sent for re-test (a new attempt).
 *   Re-test needs a next attempt within the limit; Back to testing only from On hold.
 * @param {string} status
 * @param {{ current?: number, limit?: number|null }} [opts]
 */
export function nextStatuses(status, { current = 1, limit = null } = {}) {
  const s = status || "DRAFT";
  const nextExists = !limit || current < limit;
  switch (s) {
    case "APPROVED":
      return [];
    case "REJECTED":
      return nextExists ? ["REWORK"] : [];
    case "HOLD":
      return ["APPROVED", "DRAFT", ...(nextExists ? ["REWORK"] : []), "REJECTED"];
    default:
      return ["APPROVED", "HOLD", ...(nextExists ? ["REWORK"] : []), "REJECTED"];
  }
}

/** Status label for a raw QualityMaster status (unknown → the raw text). */
export const statusLabel = (s) => QC_STATUS[s]?.label || s || "Pending";

const NUM = "(-?\\d+(?:\\.\\d+)?)";
const num = (s) => {
  const m = String(s ?? "").replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
};
const clean = (s) => String(s ?? "").trim();

/**
 * Read a standard into a rule: { min, max, minExcl, maxExcl } or { text }, or null.
 * @param {string} standard
 */
export function parseStandard(standard) {
  const s = clean(standard).replace(/,/g, "");
  if (!s) return null;
  let m;
  // 30 ± 2 · 30 +/- 2 · 30 +- 2
  if ((m = s.match(new RegExp(`^${NUM}\\s*(?:±|\\+/-|\\+-)\\s*${NUM}`)))) {
    const c = Number(m[1]);
    const t = Math.abs(Number(m[2]));
    return { min: c - t, max: c + t };
  }
  // 50-60 · 50 – 60 · 50 to 60 · 50~60 (a leading minus sign stays a sign)
  if ((m = s.match(new RegExp(`^${NUM}\\s*(?:-|–|—|~|to)\\s*${NUM}`, "i")))) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    return { min: Math.min(a, b), max: Math.max(a, b) };
  }
  // >= 30 · ≥ 30 · min 30 · minimum 30 · not less than 30
  if ((m = s.match(new RegExp(`^(?:>=|≥|=>|min(?:imum)?\\.?|not less than|nlt)\\s*:?\\s*${NUM}`, "i")))) return { min: Number(m[1]) };
  if ((m = s.match(new RegExp(`^>\\s*${NUM}`)))) return { min: Number(m[1]), minExcl: true };
  // <= 5 · ≤ 5 · max 5 · maximum 5 · not more than 5
  if ((m = s.match(new RegExp(`^(?:<=|≤|=<|max(?:imum)?\\.?|not more than|nmt)\\s*:?\\s*${NUM}`, "i")))) return { max: Number(m[1]) };
  if ((m = s.match(new RegExp(`^<\\s*${NUM}`)))) return { max: Number(m[1]), maxExcl: true };
  // 30 min · 5 max
  if ((m = s.match(new RegExp(`^${NUM}\\s*(?:min(?:imum)?|\\+|and above)\\b`, "i")))) return { min: Number(m[1]) };
  if ((m = s.match(new RegExp(`^${NUM}\\s*(?:max(?:imum)?|and below)\\b`, "i")))) return { max: Number(m[1]) };
  // A word (no digits): compared word for word.
  if (!/\d/.test(s) && s.split(/\s+/).length <= 3) return { text: s.toLowerCase() };
  return null;
}

/**
 * A realized value against its standard.
 * @returns {"pass"|"fail"|null} null = empty, or a standard the system cannot judge
 */
export function checkResult(standard, realized) {
  const r = clean(realized);
  if (!r) return null;
  const rule = parseStandard(standard);
  if (!rule) return null;
  if (rule.text) return r.toLowerCase() === rule.text ? "pass" : null;
  const v = num(r);
  if (v === null) return "fail";
  if (rule.min !== undefined && (rule.minExcl ? v <= rule.min : v < rule.min)) return "fail";
  if (rule.max !== undefined && (rule.maxExcl ? v >= rule.max : v > rule.max)) return "fail";
  return "pass";
}

/**
 * One attempt's rows → how far it is and whether anything is out of standard.
 * @param {{quality_standard:string, quality_realized:string}[]} rows
 */
export function sheetVerdict(rows = []) {
  const total = rows.length;
  let filled = 0;
  let failed = 0;
  let passed = 0;
  for (const r of rows) {
    if (clean(r.quality_realized)) filled++;
    const c = checkResult(r.quality_standard, r.quality_realized);
    if (c === "fail") failed++;
    if (c === "pass") passed++;
  }
  const verdict = failed ? "fail" : total && filled === total ? "pass" : "open";
  return { total, filled, failed, passed, verdict };
}

/** "YYYY-MM-DD" from a Date / string, or "". */
export const isoDay = (d) => {
  if (!d) return "";
  const x = d instanceof Date ? d : new Date(d);
  return Number.isNaN(x.getTime()) ? "" : x.toISOString().slice(0, 10);
};
