// lib/quality/productionQc.js — production Quality Control on a process order.
// SERVER ONLY. The one place that reads and writes a process order's QC
// (QualityMaster with proc_ord_no + QualityDetail / QualityDetailDetail);
// used by app/api/forms/qualitycontrol/[id]/route.js and Send to Production.
//
// Attempts (rules: lib/quality/qc.js attemptState): results are saved into the
// open attempt. Re-test and Failed close the attempt (the reason on its rows);
// On hold keeps it open (the reason on a "qa_note" row). The next results go
// into a new attempt (1, 2, 3 …, capped by Settings → Features
// "quality.maxAttempts"). A parameter's realized value is tied to its
// QualityDetail row by detail_id, never by position.
//
// Decisions (lib/quality/qc.js nextStatuses): Passed gives the batch number
// (once) and is final; Failed may only go back to Re-test; Back to testing
// releases a hold; reasons are required for Failed / On hold / Re-test;
// Passed needs every parameter of the current attempt filled, and a result
// outside its standard needs `confirmFail`.
// The process order's status follows the decision (Completed / QC_REJECTED /
// ON_HOLD / IN_REWORK) unless Settings → Features "quality.leaveOrderStatus" is
// on — then passing only writes the batch number onto it. A posted or
// cancelled order's status is never changed.
//
// History: the QC's own audit trail (lib/prisma.js writes it) + factory scans.
import prisma from "@/lib/prisma";
import { buildQualityControlBarcode } from "@/lib/qualityControlBarcode.js";
import { feature } from "@/lib/features/server";
import {
  attemptLimitOf, attemptState, checkResult, DECISION_ROW, isoDay, MARKER_ROWS, NEEDS_REASON, nextStatuses, NOTE_ROW,
  sheetVerdict, statusLabel,
} from "@/lib/quality/qc";

export class QcError extends Error {
  constructor(message, status = 400, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const PLAN_STATUS_FOR = { APPROVED: "Completed", REJECTED: "QC_REJECTED", HOLD: "ON_HOLD", REWORK: "IN_REWORK", DRAFT: "Completed" };
const FROZEN_PLAN = new Set(["Posted", "Cancelled"]);

const attemptLimit = async () => attemptLimitOf(await feature("quality.maxAttempts"));

const addOneYear = (d) => {
  const x = new Date(d);
  x.setFullYear(x.getFullYear() + 1);
  return x;
};
const dayOrNull = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

async function loadPlan(db, procOrdNo) {
  return db.productionPlanMaster.findUnique({
    where: { id: procOrdNo },
    select: {
      id: true, finished_id: true, qty: true, dated: true, status: true, batch_no: true, sale_ord_no: true,
      customer_name: true, type: true, transaction_id: true, sent_to_production_date: true,
      item: { select: { itcd: true, code: true, item: true, ic_id: true } },
      qualityMaster: true,
    },
  });
}

/** The QC sheet of a process order, as every QC screen shows it. null = no such process order. */
export async function loadProductionQc(procOrdNo, db = prisma, { history = true } = {}) {
  const plan = await loadPlan(db, procOrdNo);
  if (!plan) return null;
  const qc = plan.qualityMaster;
  const status = qc?.status || "DRAFT";

  const [params, details, scans, order, limit] = await Promise.all([
    plan.finished_id
      ? db.item_Quality.findMany({ where: { itcd: plan.finished_id }, orderBy: { parameter_name: "asc" } })
      : [],
    db.qualityDetail.findMany({
      where: { proc_ord_no: procOrdNo },
      include: { realizedValues: { orderBy: { id: "desc" } } },
      orderBy: [{ attempt_no: "asc" }, { parameter_name: "asc" }, { id: "asc" }],
    }),
    db.processScanLog.findMany({ where: { proc_ord_no: procOrdNo }, orderBy: { scanned_at: "asc" } }),
    plan.sale_ord_no
      ? db.orderMaster.findUnique({ where: { order_no: plan.sale_ord_no }, select: { acno: { select: { acname: true } } } })
      : null,
    attemptLimit(),
  ]);

  const state = attemptState(details, status);
  const { current } = state;
  const attemptNos = [...new Set([...state.tested, ...state.closed, current])].sort((a, b) => a - b);
  const stdOf = new Map(params.map((p) => [p.parameter_name, p.quality_standard || ""]));
  // A failed attempt that was then sent for re-test: the re-test note sits on the next attempt.
  const failedThenRetested = new Set(state.notes.filter((n) => n.quality_standard === "REWORK").map((n) => Number(n.attempt_no) - 1));

  const attempts = attemptNos.map((no) => {
    const rows = details.filter((d) => d.attempt_no === no && d.parameter_name !== NOTE_ROW);
    const byName = new Map(rows.map((d) => [d.parameter_name, d]));
    // The item's parameters first, then any parameter recorded on this attempt
    // that was removed from the item since (history is kept, not hidden).
    const names = [...params.map((p) => p.parameter_name), ...rows.map((d) => d.parameter_name).filter((n) => !stdOf.has(n) && !MARKER_ROWS.has(n))];
    const sheet = names.map((name) => {
      const d = byName.get(name);
      const standard = d?.quality_standard || stdOf.get(name) || "";
      const realized = d?.realizedValues?.[0]?.quality_realized ?? "";
      return { parameter_name: name, quality_standard: standard, quality_realized: realized, check: checkResult(standard, realized) };
    });
    const closed = state.closed.includes(no);
    let outcome = null;
    if (closed) outcome = (status === "REJECTED" && no === current) || failedThenRetested.has(no) ? "REJECTED" : "REWORK";
    else if (no === current && ["APPROVED", "HOLD"].includes(status)) outcome = status;
    const dated = rows.reduce((m, d) => (d.attempt_date && (!m || d.attempt_date > m) ? d.attempt_date : m), null);
    const notes = state.notes
      .filter((n) => n.attempt_no === no)
      .map((n) => ({ kind: n.quality_standard, reason: n.reject_reason || "", at: n.attempt_date }));
    return {
      attempt_no: no,
      attempt_date: isoDay(dated),
      reject_reason: state.reasonOf.get(no) || null,
      closed,
      outcome,
      notes,
      saved: rows.some((d) => !MARKER_ROWS.has(d.parameter_name)),
      rows: sheet,
      ...sheetVerdict(sheet),
    };
  });

  return {
    master: {
      qc_id: qc?.id ?? null,
      qc_barcode: qc?.qc_barcode ?? "",
      proc_ord_no: plan.id,
      plan_date: isoDay(plan.dated),
      plan_status: plan.status || "",
      plan_type: plan.type || "",
      posted: plan.status === "Posted",
      itcd: plan.finished_id,
      item_code: plan.item?.code || "",
      item_name: plan.item?.item || "",
      ic_id: plan.item?.ic_id ?? null,
      status,
      status_label: statusLabel(status),
      hold_reason: state.holdReason || "",
      batch_no: qc?.batch_no ?? null,
      batch_size: qc?.batch_size ?? plan.qty ?? 0,
      mfg_date: isoDay(qc?.mfg_date),
      expiry_date: isoDay(qc?.expiry_date),
      approved_by: qc?.approved_by || "",
      remarks: qc?.remarks || "",
      sale_ord_no: plan.sale_ord_no ?? null,
      customer_name: order?.acno?.acname || plan.customer_name || "",
    },
    parameters: params.map((p) => ({ parameter_name: p.parameter_name, quality_standard: p.quality_standard || "" })),
    attempts,
    current_attempt: current,
    attempt_limit: limit,
    allowed: plan.status === "Cancelled" ? [] : nextStatuses(status, { current, limit }),
    editable: ["DRAFT", "HOLD", "REWORK"].includes(status) && plan.status !== "Cancelled",
    scans: scans.map((s) => ({ stage: s.stage, scanned_at: s.scanned_at, scanned_by: s.scanned_by, is_late: s.is_late, remarks: s.remarks })),
    history: history ? await qcHistory(qc?.id, db) : [],
  };
}

const changeOf = (changes, field) => (Array.isArray(changes) ? changes.find((c) => c.field === field) : null);

/**
 * Who did what to one QC, read from its audit trail (QualityMaster and its
 * QualityDetail / QualityDetailDetail rows — lib/audit/catalog.js AUDIT_PARENTS;
 * lib/prisma.js writes it). One save = one batch = one event; auto-saves in a
 * row by one person become one line.
 * @returns {Promise<{ kind:string, what:string, note:string|null, who:string, when:string }[]>} newest first
 */
export async function qcHistory(qcId, db = prisma) {
  if (!qcId) return [];
  const rows = await db.auditLog.findMany({
    where: { OR: [{ model_name: "QualityMaster", record_id: String(qcId) }, { doc_model: "QualityMaster", doc_id: String(qcId) }] },
    orderBy: [{ dated: "asc" }, { id: "asc" }],
    select: { id: true, model_name: true, action: true, changes: true, snapshot: true, user_name: true, source: true, dated: true, batch_id: true },
    take: 2000,
  });
  const byBatch = new Map();
  for (const r of rows) {
    const k = r.batch_id || `row-${r.id}`;
    if (!byBatch.has(k)) byBatch.set(k, []);
    byBatch.get(k).push(r);
  }
  const events = [];
  for (const group of byBatch.values()) {
    const first = group[0];
    const who = first.user_name || (first.source === "system" ? "System" : "—");
    const when = first.dated.toISOString();
    const master = group.find((r) => r.model_name === "QualityMaster");
    const st = master?.action === "update" ? changeOf(master.changes, "status") : null;
    const note = group.find((r) => r.model_name === "QualityDetail" && r.action === "create" && r.snapshot?.parameter_name === NOTE_ROW);
    const reasonRow = group.find(
      (r) => r.model_name === "QualityDetail" && (changeOf(r.changes, "reject_reason")?.new || (r.action === "create" && r.snapshot?.reject_reason)),
    );
    const reason = note?.snapshot?.reject_reason || changeOf(reasonRow?.changes, "reject_reason")?.new || reasonRow?.snapshot?.reject_reason || null;
    if (master?.action === "create") events.push({ kind: "start", what: "QC started", note: null, who, when });
    if (st) {
      const to = String(st.new);
      const batch = to === "APPROVED" ? changeOf(master.changes, "batch_no")?.new : null;
      let what = statusLabel(to);
      if (to === "APPROVED") what = `Passed${batch ? ` · batch ${batch}` : ""}`;
      else if (to === "DRAFT") what = "Hold released — back to testing";
      else if (to === "REWORK" && String(st.old) === "REJECTED") what = "Failed batch sent for re-test";
      events.push({ kind: to.toLowerCase(), what, note: to === "APPROVED" || to === "DRAFT" ? null : reason, who, when });
    }
    if (master?.action === "update" && !st && (changeOf(master.changes, "mfg_date") || changeOf(master.changes, "expiry_date"))) {
      events.push({ kind: "dates", what: "Batch dates changed", note: null, who, when });
    }
    const saves = group.filter((r) => r.model_name === "QualityDetailDetail" && r.action !== "delete");
    if (saves.length) {
      const nos = [...new Set(saves.map((r) => r.snapshot?.attempt_no).filter(Boolean))];
      events.push({ kind: "save", what: `Results saved${nos.length === 1 ? ` · attempt ${nos[0]}` : ""}`, note: null, who, when });
    }
  }
  const out = [];
  for (const e of events) {
    const prev = out[out.length - 1];
    if (prev && ["save", "dates"].includes(e.kind) && prev.kind === e.kind && prev.who === e.who && prev.what === e.what) {
      prev.when = e.when;
      continue;
    }
    out.push(e);
  }
  return out.reverse();
}

/** Make sure the QualityMaster row (and its barcode) exists. */
async function ensureMaster(tx, plan, data = {}) {
  const now = new Date();
  let qc = plan.qualityMaster;
  if (!qc) {
    qc = await tx.qualityMaster.create({
      data: {
        proc_ord_no: plan.id,
        itcd: plan.finished_id,
        batch_size: plan.qty ?? 0,
        status: "DRAFT",
        mfg_date: data.mfg_date || now,
        expiry_date: data.expiry_date || addOneYear(data.mfg_date || now),
      },
    });
  }
  if (!qc.qc_barcode) {
    qc = await tx.qualityMaster.update({
      where: { id: qc.id },
      data: { qc_barcode: buildQualityControlBarcode({ id: qc.id, procOrdNo: plan.id }) },
    });
  }
  return qc;
}

function checkDates(mfg, exp) {
  if (mfg === undefined) throw new QcError("Manufacturing date is not a valid date.");
  if (exp === undefined) throw new QcError("Expiry date is not a valid date.");
  if (mfg && exp && exp <= mfg) throw new QcError("Expiry date must be after the manufacturing date.");
}

/**
 * Save the current attempt's results (and dates / remarks).
 * @param {number} procOrdNo
 * @param {{ parameters?: {parameter_name:string, quality_realized:string}[], mfg_date?, expiry_date?, remarks? }} body
 */
export async function saveProductionResults(procOrdNo, body) {
  const plan = await loadPlan(prisma, procOrdNo);
  if (!plan) throw new QcError("Process order not found.", 404);
  if (!plan.finished_id) throw new QcError("This process order has no finished item.");
  if (plan.status === "Cancelled") throw new QcError("This process order is cancelled.");
  const status = plan.qualityMaster?.status || "DRAFT";
  if (!["DRAFT", "HOLD", "REWORK"].includes(status)) {
    throw new QcError(`QC is ${statusLabel(status)} — results can no longer be changed.`, 409);
  }

  const mfg = dayOrNull(body.mfg_date);
  const exp = dayOrNull(body.expiry_date);
  checkDates(mfg ?? (plan.qualityMaster?.mfg_date || null), exp ?? (plan.qualityMaster?.expiry_date || null));

  const params = await prisma.item_Quality.findMany({ where: { itcd: plan.finished_id } });
  const stdOf = new Map(params.map((p) => [p.parameter_name, p.quality_standard || ""]));
  const sent = new Map(
    (Array.isArray(body.parameters) ? body.parameters : [])
      .filter((p) => p && stdOf.has(p.parameter_name))
      .map((p) => [p.parameter_name, String(p.quality_realized ?? "").trim().slice(0, 50)]),
  );
  const remarks = body.remarks === undefined ? undefined : String(body.remarks || "").trim().slice(0, 255) || null;

  return prisma.$transaction(async (tx) => {
    const qc = await ensureMaster(tx, plan, { mfg_date: mfg, expiry_date: exp });
    const masterData = {};
    if (mfg) masterData.mfg_date = mfg;
    if (exp) masterData.expiry_date = exp;
    if (remarks !== undefined) masterData.remarks = remarks;
    if (Object.keys(masterData).length) await tx.qualityMaster.update({ where: { id: qc.id }, data: masterData });

    if (!sent.size) return { attempt_no: null };
    const details = await tx.qualityDetail.findMany({
      where: { proc_ord_no: procOrdNo },
      select: { id: true, attempt_no: true, parameter_name: true, reject_reason: true, quality_standard: true },
    });
    const { current } = attemptState(details, status);
    // The screen says which attempt it typed into; a decision made meanwhile
    // (elsewhere) may have closed it.
    if (body.attempt_no != null && Number(body.attempt_no) !== current) {
      throw new QcError(`Attempt ${body.attempt_no} is no longer open (attempt ${current} is) — reload the page.`, 409);
    }
    const now = new Date();
    const mine = details.filter((x) => x.attempt_no === current);
    const realizedRows = mine.length
      ? await tx.qualityDetailDetail.findMany({ where: { detail_id: { in: mine.map((d) => d.id) } }, orderBy: { id: "desc" }, select: { id: true, detail_id: true, quality_realized: true } })
      : [];
    const realizedOf = new Map();
    for (const r of realizedRows) if (!realizedOf.has(r.detail_id)) realizedOf.set(r.detail_id, r);
    // Only what changed is written (the screen auto-saves the whole sheet), so
    // the audit trail shows real changes, not every keystroke pause.
    for (const [name, value] of sent) {
      let d = mine.find((x) => x.parameter_name === name);
      const realized = d ? realizedOf.get(d.id) : null;
      if ((realized?.quality_realized ?? "") === value && (realized || !value)) continue;
      if (d) {
        await tx.qualityDetail.update({ where: { id: d.id }, data: { attempt_date: now, quality_standard: stdOf.get(name), master_id: qc.id, itcd: plan.finished_id } });
      } else {
        d = await tx.qualityDetail.create({
          data: { master_id: qc.id, proc_ord_no: procOrdNo, itcd: plan.finished_id, parameter_name: name, quality_standard: stdOf.get(name), attempt_no: current, attempt_date: now },
        });
      }
      if (realized) {
        await tx.qualityDetailDetail.update({ where: { id: realized.id }, data: { quality_realized: value, parameter_name: name } });
      } else {
        await tx.qualityDetailDetail.create({
          data: { master_id: qc.id, proc_ord_no: procOrdNo, itcd: plan.finished_id, attempt_no: current, detail_id: d.id, parameter_name: name, quality_realized: value },
        });
      }
    }
    return { attempt_no: current };
  });
}

/** Next number of the shared batch series (YY + 7 digits), inside the transaction. */
async function nextBatchNo(tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(4231001)`;
  const start = Number(new Date().getFullYear().toString().slice(-2)) * 10000000;
  const last = await tx.qualityMaster.findFirst({
    where: { batch_no: { gte: start, lt: start + 10000000 } },
    orderBy: { batch_no: "desc" },
    select: { batch_no: true },
  });
  return last?.batch_no ? last.batch_no + 1 : start + 1;
}

/**
 * Take a QC decision.
 * @param {number} procOrdNo
 * @param {{ status: string, reason?: string, confirmFail?: boolean }} body
 * @param {object} session
 */
export async function decideProductionQc(procOrdNo, body, session) {
  const target = String(body.status || "").toUpperCase();
  const reason = String(body.reason ?? body.reject_reason ?? "").trim().slice(0, 255);
  const [limit, leaveOrderStatus] = await Promise.all([attemptLimit(), feature("quality.leaveOrderStatus")]);

  return prisma.$transaction(async (tx) => {
    // One decision at a time per process order.
    await tx.$queryRaw`SELECT id FROM "productionPlanMaster" WHERE id = ${procOrdNo} FOR UPDATE`;
    const plan = await loadPlan(tx, procOrdNo);
    if (!plan) throw new QcError("Process order not found.", 404);
    if (!plan.finished_id) throw new QcError("This process order has no finished item.");
    if (plan.status === "Cancelled") throw new QcError("This process order is cancelled.");
    const status = plan.qualityMaster?.status || "DRAFT";

    // A QC held before hold reasons had their own row: move its reason off the
    // attempt's rows (where it would read as closing the attempt) into a note.
    await moveLegacyHoldReason(tx, plan, status);

    const sheet = await loadProductionQc(procOrdNo, tx, { history: false });
    const current = sheet.current_attempt;
    const allowed = nextStatuses(status, { current, limit });
    if (!allowed.includes(target)) {
      const noMore = target === "REWORK" && limit && ["DRAFT", "HOLD", "REWORK", "REJECTED"].includes(status);
      throw new QcError(
        noMore
          ? `Attempt ${current} is the last one allowed (${limit}) — the batch must now be passed or failed.`
          : allowed.length
            ? `QC is ${statusLabel(status)} — it can be ${allowed.map(statusLabel).join(" / ")} next, not ${statusLabel(target)}.`
            : `QC is ${statusLabel(status)} — the decision is final.`,
        409,
      );
    }
    if (NEEDS_REASON.has(target) && !reason) throw new QcError(`A reason is required to mark QC ${statusLabel(target)}.`);

    const cur = sheet.attempts.find((a) => a.attempt_no === current);
    if (target === "APPROVED") {
      if (cur && cur.total && cur.filled < cur.total) {
        throw new QcError(`Enter every result of attempt ${cur.attempt_no} before passing (${cur.filled} of ${cur.total} entered).`, 422);
      }
      if (cur?.failed && !body.confirmFail) {
        const out = cur.rows.filter((r) => r.check === "fail").map((r) => `${r.parameter_name} ${r.quality_realized} (standard ${r.quality_standard})`);
        throw new QcError(`Out of standard: ${out.join("; ")}. Confirm to pass it anyway.`, 409, { needsConfirm: true, failed: out });
      }
    }
    // A re-test of a re-test must have been tested (else empty attempts pile up).
    if (target === "REWORK" && status !== "REJECTED" && current > 1 && !cur?.saved) {
      throw new QcError(`Enter the results of attempt ${current} before sending it for re-test again.`, 422);
    }

    const qc = await ensureMaster(tx, plan);
    const data = { status: target };
    let batchNo = qc.batch_no;
    if (target === "APPROVED") {
      if (!batchNo) batchNo = await nextBatchNo(tx);
      const mfg = qc.mfg_date || new Date();
      Object.assign(data, {
        batch_no: batchNo,
        mfg_date: mfg,
        expiry_date: qc.expiry_date || addOneYear(mfg),
        approved_by: session?.user?.name || session?.user?.email || null,
      });
    } else {
      data.approved_by = null;
    }
    await tx.qualityMaster.update({ where: { id: qc.id }, data });

    const now = new Date();
    const note = (attemptNo, kind) =>
      tx.qualityDetail.create({
        data: {
          master_id: qc.id, proc_ord_no: procOrdNo, itcd: plan.finished_id, attempt_no: attemptNo,
          parameter_name: NOTE_ROW, quality_standard: kind, reject_reason: reason, attempt_date: now,
        },
      });
    if ((target === "REWORK" && status !== "REJECTED") || target === "REJECTED") {
      // Re-test / Failed close the attempt: the reason goes on its rows, or on
      // a decision row when nothing was tested.
      if (cur?.saved) {
        await tx.qualityDetail.updateMany({
          where: { proc_ord_no: procOrdNo, attempt_no: current, parameter_name: { not: NOTE_ROW } },
          data: { reject_reason: reason, master_id: qc.id },
        });
      } else {
        await tx.qualityDetail.create({
          data: {
            master_id: qc.id, proc_ord_no: procOrdNo, itcd: plan.finished_id, attempt_no: current,
            parameter_name: DECISION_ROW, quality_standard: "N/A", reject_reason: reason, attempt_date: now,
          },
        });
      }
    } else if (target === "REWORK") {
      // A failed batch sent for re-test: its failed attempt stays as it is; the
      // reason is kept on the attempt that will be tested next.
      await note(current + 1, "REWORK");
    } else if (target === "HOLD") {
      await note(current, "HOLD"); // the attempt stays open
    }

    // The process order: its status follows the decision unless Settings →
    // Features "quality.leaveOrderStatus" is on; the batch number always goes on.
    const planData = {};
    if (!FROZEN_PLAN.has(plan.status)) {
      if (!leaveOrderStatus && PLAN_STATUS_FOR[target]) planData.status = PLAN_STATUS_FOR[target];
      if (target === "APPROVED") planData.batch_no = String(batchNo);
    }
    if (Object.keys(planData).length) await tx.productionPlanMaster.update({ where: { id: procOrdNo }, data: planData });

    return { status: target, batch_no: batchNo ?? null };
  });
}

/** QC on hold with its reason on the attempt's rows (written before qa_note rows): move it into a note. */
async function moveLegacyHoldReason(tx, plan, status) {
  if (status !== "HOLD") return;
  const details = await tx.qualityDetail.findMany({
    where: { proc_ord_no: plan.id },
    select: { id: true, attempt_no: true, parameter_name: true, reject_reason: true, quality_standard: true, attempt_date: true },
  });
  const state = attemptState(details, status);
  if (!state.legacyHold) return;
  const attemptNo = state.current;
  const rows = details.filter((d) => d.attempt_no === attemptNo && d.parameter_name !== NOTE_ROW);
  const dated = rows.reduce((m, d) => (d.attempt_date && (!m || d.attempt_date > m) ? d.attempt_date : m), null) || new Date();
  await tx.qualityDetail.create({
    data: {
      master_id: plan.qualityMaster.id, proc_ord_no: plan.id, itcd: plan.finished_id, attempt_no: attemptNo,
      parameter_name: NOTE_ROW, quality_standard: "HOLD", reject_reason: state.holdReason, attempt_date: dated,
    },
  });
  await tx.qualityDetail.updateMany({
    where: { proc_ord_no: plan.id, attempt_no: attemptNo, parameter_name: { not: NOTE_ROW } },
    data: { reject_reason: null },
  });
}

/**
 * Send to Production gate. Failed / On hold / Re-test QC always stops it (the
 * screen never offered Send for those); with the feature
 * production.qcBeforeSend on, a finished-goods order also needs QC Passed.
 * @returns {Promise<string|null>} why it may not be sent, or null
 */
export async function qcSendError(plan, { requirePass = false, isFinished = () => true } = {}) {
  const qc = plan.qualityMaster ?? (await prisma.qualityMaster.findUnique({ where: { proc_ord_no: plan.id }, select: { status: true } }));
  const status = qc?.status || null;
  if (["REJECTED", "HOLD", "REWORK"].includes(status)) {
    return `Process order #${plan.id} cannot be sent to production: its QC is ${statusLabel(status)}.`;
  }
  if (requirePass && status !== "APPROVED" && isFinished(plan.item?.ic_id)) {
    return `Process order #${plan.id} cannot be sent to production until QC has passed it (QC: ${status ? statusLabel(status) : "not started"}).`;
  }
  return null;
}
