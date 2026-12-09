// lib/ai/watch/detectors.js — one detector per watch-rule KIND (lib/ai/watch/kinds.js).
// SERVER ONLY. Deterministic: plain SQL over the vouchers through `prisma`
// (lib/prisma.js — rule 14), never AI. Each looks only at vouchers with
// tran_id in (since, upto] (the rule's watermark, lib/ai/watch/run.js) and
// returns findings:
//   { ref_key, tran_id, tran_code, record_ref, dated, facts, text }
// ref_key is unique per rule, so a run that sees the same entry again adds
// nothing. Control / tax lines (sub_tran_id = 3) are always left out.
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { poRefSql } from "@/lib/manufacturing/processOrderRefSql";
import { voucherLabel } from "@/lib/vouchers/voucherLink";
import { tranCodeLabel } from "@/lib/ai/watch/kinds";
import { hmMinutes, zonedParts } from "@/lib/ai/settingsDefs";
import { dayKey } from "@/lib/bi/periods";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const fmt = (n) => (Number(n) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const day = (d) => (d ? dayKey(new Date(d)) : null);
const docName = (tranCode, vrNo) => `${voucherLabel(tranCode) || tranCodeLabel(tranCode)} ${vrNo ?? ""}`.trim();
const codesSql = (codes) => Prisma.join(codes.map(Number));

async function namesOf({ itcds = [], acnos = [] }) {
  const [items, accounts] = await Promise.all([
    itcds.length ? prisma.item.findMany({ where: { itcd: { in: [...new Set(itcds)] } }, select: { itcd: true, item: true, code: true } }) : [],
    acnos.length ? prisma.aCNO.findMany({ where: { acno: { in: [...new Set(acnos)] } }, select: { acno: true, acname: true } }) : [],
  ]);
  return {
    item: new Map(items.map((i) => [i.itcd, `${i.code ? `${i.code} · ` : ""}${i.item || i.itcd}`])),
    party: new Map(accounts.map((a) => [a.acno, a.acname])),
  };
}

/** The voucher amount: the larger of its debit and credit totals (control lines left out). */
const AMOUNT_SQL = Prisma.sql`GREATEST(SUM(COALESCE(t.damt, 0)), SUM(COALESCE(t.camt, 0)))`;

// ── rate_jump ────────────────────────────────────────────────────────────────
async function rateJump({ params, since, upto, limit }) {
  if (!params.tranCodes.length) return [];
  const rows = await prisma.$queryRaw`
    SELECT t.id AS line_id, t.tran_id, tm.tran_code, tm.vr_no, tm.dated, tm.pycd, t.itcd,
           t.rate::float8 AS rate, t.qty::float8 AS qty, h.avg_rate, h.n
      FROM "Transactions" t
      JOIN "TRANSACTIONS_MASTER" tm ON tm.tran_id = t.tran_id
      CROSS JOIN LATERAL (
        SELECT (SUM(t2.rate * t2.qty) / NULLIF(SUM(t2.qty), 0))::float8 AS avg_rate, COUNT(*)::int AS n
          FROM "Transactions" t2
          JOIN "TRANSACTIONS_MASTER" tm2 ON tm2.tran_id = t2.tran_id
         WHERE t2.itcd = t.itcd AND tm2.tran_code = tm.tran_code AND tm2.tran_id <> tm.tran_id
           AND tm2.dated >= tm.dated - make_interval(days => ${params.days}::int) AND tm2.dated <= tm.dated
           AND COALESCE(t2.sub_tran_id, 1) <> 3 AND COALESCE(t2.rate, 0) > 0 AND COALESCE(t2.qty, 0) > 0
      ) h
     WHERE tm.tran_id > ${since} AND tm.tran_id <= ${upto} AND tm.tran_code IN (${codesSql(params.tranCodes)})
       AND t.itcd IS NOT NULL AND COALESCE(t.sub_tran_id, 1) <> 3 AND COALESCE(t.rate, 0) > 0
       AND h.n >= ${params.minLines} AND h.avg_rate > 0
       AND ABS(t.rate - h.avg_rate) / h.avg_rate * 100 > ${params.percent}
     ORDER BY t.tran_id, t.id
     LIMIT ${limit}`;
  const names = await namesOf({ itcds: rows.map((r) => r.itcd), acnos: rows.map((r) => r.pycd).filter(Boolean) });
  return rows.map((r) => {
    const diffPct = r2(((r.rate - r.avg_rate) / r.avg_rate) * 100);
    const doc = docName(r.tran_code, r.vr_no);
    const item = names.item.get(r.itcd) || String(r.itcd);
    const facts = {
      document: doc,
      dated: day(r.dated),
      party: r.pycd ? names.party.get(r.pycd) || String(r.pycd) : null,
      item,
      rate: r2(r.rate),
      qty: r2(r.qty),
      average_rate: r2(r.avg_rate),
      average_over_days: params.days,
      lines_in_average: r.n,
      difference_pct: diffPct,
    };
    return {
      ref_key: `line:${r.line_id}`,
      tran_id: r.tran_id,
      tran_code: r.tran_code,
      record_ref: doc,
      dated: r.dated,
      facts,
      text: `${doc} (${facts.dated}): ${item} at rate ${fmt(r.rate)}, ${fmt(Math.abs(diffPct))}% ${diffPct > 0 ? "above" : "below"} its ${params.days}-day average of ${fmt(r.avg_rate)} (${r.n} lines).`,
    };
  });
}

// ── duplicate_bill ───────────────────────────────────────────────────────────
async function duplicateBill({ params, since, upto, limit }) {
  if (!params.tranCodes.length) return [];
  const bill = (a) => Prisma.sql`NULLIF(LOWER(TRIM(COALESCE(${Prisma.raw(a)}.vendor_bill_no, ''))), '')`;
  const sameBill = Prisma.sql`(${bill("v")} IS NOT NULL AND ${bill("v")} = ${bill("w")})`;
  const sameAmount = Prisma.sql`(v.amt > 0 AND ABS(v.amt - w.amt) < 0.005)`;
  const match =
    params.matchBy === "billNo" ? sameBill : params.matchBy === "amount" ? sameAmount : params.matchBy === "both" ? Prisma.sql`(${sameBill} AND ${sameAmount})` : Prisma.sql`(${sameBill} OR ${sameAmount})`;
  const rows = await prisma.$queryRaw`
    WITH v AS (
      SELECT tm.tran_id, tm.tran_code, tm.vr_no, tm.dated, tm.pycd, tm.vendor_bill_no, ${AMOUNT_SQL}::float8 AS amt
        FROM "TRANSACTIONS_MASTER" tm
        JOIN "Transactions" t ON t.tran_id = tm.tran_id
       WHERE tm.tran_id > ${since} AND tm.tran_id <= ${upto} AND tm.tran_code IN (${codesSql(params.tranCodes)})
         AND tm.pycd IS NOT NULL AND COALESCE(t.sub_tran_id, 1) <> 3
       GROUP BY tm.tran_id
    ),
    w AS (
      SELECT tm.tran_id, tm.tran_code, tm.vr_no, tm.dated, tm.pycd, tm.vendor_bill_no, ${AMOUNT_SQL}::float8 AS amt
        FROM "TRANSACTIONS_MASTER" tm
        JOIN "Transactions" t ON t.tran_id = tm.tran_id
       WHERE tm.tran_code IN (${codesSql(params.tranCodes)})
         AND tm.pycd IN (SELECT pycd FROM v)
         AND tm.dated >= (SELECT MIN(dated) FROM v) - make_interval(days => ${params.days}::int)
         AND tm.dated <= (SELECT MAX(dated) FROM v) + make_interval(days => ${params.days}::int)
         AND COALESCE(t.sub_tran_id, 1) <> 3
       GROUP BY tm.tran_id
    )
    SELECT v.tran_id, v.tran_code, v.vr_no, v.dated, v.pycd, v.vendor_bill_no, v.amt,
           w.tran_id AS other_id, w.vr_no AS other_vr_no, w.dated AS other_dated, w.vendor_bill_no AS other_bill_no, w.amt AS other_amt
      FROM v
      JOIN w ON w.pycd = v.pycd AND w.tran_code = v.tran_code AND w.tran_id <> v.tran_id
            AND ABS(w.dated::date - v.dated::date) <= ${params.days}
     WHERE ${match}
     ORDER BY v.tran_id, w.tran_id
     LIMIT ${limit * 2}`;
  const names = await namesOf({ acnos: rows.map((r) => r.pycd) });
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    const key = `pair:${Math.min(r.tran_id, r.other_id)}:${Math.max(r.tran_id, r.other_id)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const doc = docName(r.tran_code, r.vr_no);
    const other = docName(r.tran_code, r.other_vr_no);
    const facts = {
      document: doc,
      dated: day(r.dated),
      party: names.party.get(r.pycd) || String(r.pycd),
      amount: r2(r.amt),
      vendor_bill_no: r.vendor_bill_no || null,
      other_document: other,
      other_dated: day(r.other_dated),
      other_amount: r2(r.other_amt),
      other_vendor_bill_no: r.other_bill_no || null,
      within_days: params.days,
    };
    const same = [
      facts.vendor_bill_no && String(facts.vendor_bill_no).trim().toLowerCase() === String(facts.other_vendor_bill_no || "").trim().toLowerCase() ? `bill no. ${facts.vendor_bill_no}` : null,
      Math.abs(r.amt - r.other_amt) < 0.005 && r.amt > 0 ? `amount ${fmt(r.amt)}` : null,
    ].filter(Boolean);
    out.push({
      ref_key: key,
      tran_id: r.tran_id,
      tran_code: r.tran_code,
      record_ref: doc,
      dated: r.dated,
      facts: { ...facts, other_tran_id: r.other_id },
      text: `${doc} (${facts.dated}) for ${facts.party} has the same ${same.join(" and ")} as ${other} (${facts.other_dated}).`,
    });
    if (out.length >= limit) break;
  }
  return out;
}

// ── odd_hours ────────────────────────────────────────────────────────────────
async function oddHours({ params, since, upto, limit, settings }) {
  const w = settings.watch;
  const rows = await prisma.$queryRaw`
    SELECT tm.tran_id, tm.tran_code, tm.vr_no, tm.dated, tm.created_at, tm.user_id
      FROM "TRANSACTIONS_MASTER" tm
     WHERE tm.tran_id > ${since} AND tm.tran_id <= ${upto} AND tm.user_id IS NOT NULL AND tm.created_at IS NOT NULL
       ${params.tranCodes.length ? Prisma.sql`AND tm.tran_code IN (${codesSql(params.tranCodes)})` : Prisma.empty}
     ORDER BY tm.tran_id
     LIMIT 5000`;
  const start = hmMinutes(w.workStart);
  const end = hmMinutes(w.workEnd);
  const inHours = (m) => (start <= end ? m >= start && m < end : m >= start || m < end);
  const odd = rows
    .map((r) => ({ r, z: zonedParts(new Date(r.created_at), settings.timeZone) }))
    .filter(({ z }) => !w.workDays.includes(z.day) || !inHours(z.minutes))
    .slice(0, limit);
  const users = odd.length ? await prisma.user.findMany({ where: { id: { in: [...new Set(odd.map((o) => o.r.user_id))] } }, select: { id: true, name: true, email: true } }) : [];
  const userName = new Map(users.map((u) => [u.id, u.name || u.email]));
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return odd.map(({ r, z }) => {
    const doc = docName(r.tran_code, r.vr_no);
    const time = `${String(z.hour).padStart(2, "0")}:${String(z.minute).padStart(2, "0")}`;
    const facts = {
      document: doc,
      dated: day(r.dated),
      entered_on: z.dateKey,
      entered_at: time,
      weekday: DAYS[z.day],
      entered_by: userName.get(r.user_id) || r.user_id,
      working_hours: `${w.workStart}–${w.workEnd}`,
      working_days: w.workDays.map((d) => DAYS[d]),
    };
    return {
      ref_key: `tran:${r.tran_id}`,
      tran_id: r.tran_id,
      tran_code: r.tran_code,
      record_ref: doc,
      dated: r.dated,
      facts,
      text: `${doc} was entered by ${facts.entered_by} on ${facts.weekday} ${facts.entered_on} at ${time}, outside working hours (${facts.working_hours}).`,
    };
  });
}

// ── big_amount ───────────────────────────────────────────────────────────────
async function bigAmount({ params, since, upto, limit }) {
  if (!params.tranCodes.length || (!params.amount && !params.times)) return [];
  const rows = await prisma.$queryRaw`
    WITH v AS (
      SELECT tm.tran_id, tm.tran_code, tm.vr_no, tm.dated, tm.pycd, ${AMOUNT_SQL}::float8 AS amt
        FROM "TRANSACTIONS_MASTER" tm
        JOIN "Transactions" t ON t.tran_id = tm.tran_id
       WHERE tm.tran_id > ${since} AND tm.tran_id <= ${upto} AND tm.tran_code IN (${codesSql(params.tranCodes)})
         AND COALESCE(t.sub_tran_id, 1) <> 3
       GROUP BY tm.tran_id
    )
    SELECT v.*, h.avg_amt, h.n
      FROM v
      LEFT JOIN LATERAL (
        SELECT AVG(x.amt)::float8 AS avg_amt, COUNT(*)::int AS n
          FROM (
            SELECT tm2.tran_id, GREATEST(SUM(COALESCE(t2.damt, 0)), SUM(COALESCE(t2.camt, 0))) AS amt
              FROM "TRANSACTIONS_MASTER" tm2
              JOIN "Transactions" t2 ON t2.tran_id = tm2.tran_id
             WHERE v.pycd IS NOT NULL AND tm2.pycd = v.pycd AND tm2.tran_code = v.tran_code AND tm2.tran_id <> v.tran_id
               AND tm2.dated >= v.dated - make_interval(days => ${params.days}::int) AND tm2.dated <= v.dated
               AND COALESCE(t2.sub_tran_id, 1) <> 3
             GROUP BY tm2.tran_id
          ) x
      ) h ON TRUE
     WHERE (${params.amount} > 0 AND v.amt > ${params.amount})
        OR (${params.times} > 0 AND v.pycd IS NOT NULL AND h.n >= ${params.minHistory} AND h.avg_amt > 0 AND v.amt > ${params.times} * h.avg_amt)
     ORDER BY v.tran_id
     LIMIT ${limit}`;
  const names = await namesOf({ acnos: rows.map((r) => r.pycd).filter(Boolean) });
  return rows.map((r) => {
    const doc = docName(r.tran_code, r.vr_no);
    const usual = r.avg_amt && r.n >= params.minHistory ? r2(r.avg_amt) : null;
    const facts = {
      document: doc,
      dated: day(r.dated),
      party: r.pycd ? names.party.get(r.pycd) || String(r.pycd) : null,
      amount: r2(r.amt),
      fixed_limit: params.amount || null,
      party_usual_amount: usual,
      party_earlier_vouchers: r.n || 0,
      times_usual: usual ? r2(r.amt / usual) : null,
      usual_over_days: params.days,
    };
    const why = [
      params.amount && r.amt > params.amount ? `above ${fmt(params.amount)}` : null,
      usual && params.times && r.amt > params.times * usual ? `${fmt(facts.times_usual)}× the party's usual ${fmt(usual)}` : null,
    ].filter(Boolean);
    return {
      ref_key: `tran:${r.tran_id}`,
      tran_id: r.tran_id,
      tran_code: r.tran_code,
      record_ref: doc,
      dated: r.dated,
      facts,
      text: `${doc} (${facts.dated})${facts.party ? ` for ${facts.party}` : ""}: amount ${fmt(r.amt)}, ${why.join(" and ")}.`,
    };
  });
}

// ── wastage_jump ─────────────────────────────────────────────────────────────
async function wastageJump({ params, since, upto, limit }) {
  let rows;
  try {
    rows = await prisma.$queryRaw`
      WITH new_issue AS (
        SELECT DISTINCT p.id AS plan_id
          FROM "TRANSACTIONS_MASTER" tm
          JOIN "productionPlanMaster" p ON p.id::text = ${poRefSql("tm")}
         WHERE tm.tran_code = 7 AND tm.tran_id > ${since} AND tm.tran_id <= ${upto}
      ),
      issued AS (
        SELECT p.id AS plan_id, t.itcd, SUM(COALESCE(t.qty, 0))::float8 AS qty, MAX(tm.tran_id) AS last_tran, MAX(tm.vr_no) AS last_vr
          FROM "TRANSACTIONS_MASTER" tm
          JOIN "Transactions" t ON t.tran_id = tm.tran_id
          JOIN "productionPlanMaster" p ON p.id::text = ${poRefSql("tm")}
         WHERE tm.tran_code = 7 AND p.id IN (SELECT plan_id FROM new_issue)
           AND t.itcd IS NOT NULL AND COALESCE(t.sub_tran_id, 1) <> 3
         GROUP BY p.id, t.itcd
      ),
      planned AS (
        SELECT d.plan_id, d.material_id AS itcd, SUM(COALESCE(d.material_qty, 0))::float8 AS qty
          FROM "productionPlanDetail" d
         WHERE d.plan_id IN (SELECT plan_id FROM new_issue)
         GROUP BY d.plan_id, d.material_id
      )
      SELECT i.plan_id, i.itcd, i.qty AS issued, pl.qty AS planned, i.last_tran, i.last_vr, lt.dated
        FROM issued i
        JOIN planned pl ON pl.plan_id = i.plan_id AND pl.itcd = i.itcd
        LEFT JOIN "TRANSACTIONS_MASTER" lt ON lt.tran_id = i.last_tran
       WHERE pl.qty > 0 AND (i.qty - pl.qty) / pl.qty * 100 > ${params.percent}
       ORDER BY i.last_tran
       LIMIT ${limit}`;
  } catch (error) {
    // No process-order data in this database (tables / column missing): nothing to check.
    if (error?.code === "P2010" || /does not exist/i.test(error?.message || "")) return [];
    throw error;
  }
  const names = await namesOf({ itcds: rows.map((r) => r.itcd) });
  return rows.map((r) => {
    const over = r2(((r.issued - r.planned) / r.planned) * 100);
    const item = names.item.get(r.itcd) || String(r.itcd);
    const doc = docName(7, r.last_vr);
    const facts = {
      process_order: r.plan_id,
      material: item,
      planned_qty: r2(r.planned),
      issued_qty: r2(r.issued),
      over_plan_qty: r2(r.issued - r.planned),
      over_plan_pct: over,
      last_issue: doc,
      dated: day(r.dated),
    };
    return {
      ref_key: `plan:${r.plan_id}:item:${r.itcd}`,
      tran_id: Number(r.last_tran),
      tran_code: 7,
      record_ref: `Process order ${r.plan_id}`,
      dated: r.dated,
      facts,
      text: `Process order ${r.plan_id}: ${item} issued ${fmt(r.issued)} against ${fmt(r.planned)} planned — ${fmt(over)}% over (last issue ${doc}).`,
    };
  });
}

export const DETECTORS = {
  rate_jump: rateJump,
  duplicate_bill: duplicateBill,
  odd_hours: oddHours,
  big_amount: bigAmount,
  wastage_jump: wastageJump,
};
