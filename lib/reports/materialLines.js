// lib/reports/materialLines.js
//
// Material Issuance (tran_code 7) and Material Production (tran_code 8)
// reports — ONE row per voucher line, from one SQL statement (CTE), so a
// month of thousands of lines comes back in a single round trip (the old
// reports ran two extra queries per voucher and showed only the first line).
//
// Each row: the voucher (date, VR no / imported no, tran_id + tran_code for the
// voucher drill), where it came from (manual, process order, produce on
// dispatch, packing, M2M, imported without a VR no), its godown, the process order and the
// product it is for, the sale order, the material (code, name, category),
// qty + unit, batch, and — on issues — the account the material was "Used
// For" (Material Consumption line, Transactions.acno; only while the feature
// "materialIssue.usedForAccount" is on — lib/manufacturing/materialUsedFor.js).
//
// Vouchers are quantity only, so there is no amount here (their posted
// damt/camt are 0 — costing values them: Rate Build-up, COGM).

import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { poRefSql } from "@/lib/manufacturing/processOrderRefSql";
import { feature } from "@/lib/features/server";
import { MATERIAL_USED_FOR_FEATURE } from "@/lib/manufacturing/materialUsedFor";

// A picker sends { value, label }; a date filter arrives as a Date (keep it)
const val = (f) => (f && typeof f === "object" && !(f instanceof Date) ? f.value : f);
const int = (f) => {
  const n = parseInt(val(f), 10);
  return Number.isFinite(n) ? n : null;
};

export const MATERIAL_SOURCES = [
  { value: "MANUAL", label: "Manual entry" },
  { value: "PROCESS_ORDER", label: "Process order" },
  { value: "DISPATCH", label: "Produce on dispatch" },
  { value: "PACKING", label: "Packing (dispatch)" },
  { value: "M2M", label: "M2M" },
  { value: "IMPORTED", label: "Imported" },
];

/**
 * @param {7|8} tranCode
 * @param {object} filters dateFrom, dateTo, processOrder, salesOrder, item,
 *                         category, godown, source, batchNo (production)
 */
export async function getMaterialLines(tranCode, filters = {}) {
  const dateFrom = filters.dateFrom ? new Date(val(filters.dateFrom)) : null;
  const dateTo = filters.dateTo ? new Date(val(filters.dateTo)) : null;
  if (dateFrom) dateFrom.setHours(0, 0, 0, 0);
  if (dateTo) dateTo.setHours(23, 59, 59, 999);
  const processOrder = int(filters.processOrder);
  const salesOrder = int(filters.salesOrder);
  const item = int(filters.item);
  const category = int(filters.category);
  const godown = int(filters.godown);
  const source = val(filters.source) || null;
  const batchNo = val(filters.batchNo) ? String(val(filters.batchNo)) : null;

  const rows = await prisma.$queryRaw`
    WITH v AS (
      SELECT tm.tran_id, tm.tran_code, tm.dated, tm.vr_no, tm.godown, tm.so_no,
             tm.rmk1, tm.rmk2, tm.rmk3, tm.rmk4, tm.rmk5, tm.user_id,
             NULLIF(${poRefSql("tm")}, '') AS po_ref,
             -- Entered on the Material Consumption form: the voucher route sets
             -- the user from the session and never a process_order_id (every
             -- process-order posting does); automatic vouchers are AUTO_….
             -- Also when the form names a Production #.
             (tm.user_id IS NOT NULL AND tm.process_order_id IS NULL
               AND COALESCE(tm.rmk1, '') NOT LIKE 'AUTO%') AS by_form,
             CASE
               WHEN tm.rmk1 IN ('AUTO_DISPATCH_BOM', 'AUTO_DISPATCH_PROD') THEN 'DISPATCH'
               WHEN tm.rmk1 = 'AUTO_PACKING'                               THEN 'PACKING'
               WHEN tm.rmk4 = 'M2M'                                        THEN 'M2M'
               WHEN tm.process_order_id IS NOT NULL
                 OR (tm.vr_no IS NOT NULL AND NULLIF(${poRefSql("tm")}, '') IS NOT NULL) THEN 'PROCESS_ORDER'
               WHEN tm.vr_no IS NULL AND tm.user_id IS NULL                THEN 'IMPORTED'
               ELSE 'MANUAL'
             END AS source
        FROM "TRANSACTIONS_MASTER" tm
       WHERE tm.tran_code = ${tranCode}
         ${dateFrom ? Prisma.sql`AND tm.dated >= ${dateFrom}` : Prisma.empty}
         ${dateTo ? Prisma.sql`AND tm.dated <= ${dateTo}` : Prisma.empty}
         ${godown ? Prisma.sql`AND tm.godown = ${godown}` : Prisma.empty}
         ${batchNo ? Prisma.sql`AND tm.rmk3 = ${batchNo}` : Prisma.empty}
    )
    SELECT v.tran_id, v.tran_code, v.dated, v.vr_no, v.source, v.by_form,
           CASE WHEN v.source = 'IMPORTED' THEN v.rmk5 END AS import_no,
           CASE WHEN COALESCE(v.rmk1, '') LIKE 'AUTO_DISPATCH%' OR v.rmk1 = 'AUTO_PACKING' THEN v.rmk5 END AS dispatch_no,
           CASE WHEN COALESCE(v.rmk1, '') NOT LIKE 'AUTO%' AND v.rmk1 <> 'Yes' THEN v.rmk1 END AS reason,
           v.rmk1, v.rmk2 AS narration, v.rmk3 AS batch_header, v.user_id,
           g.godown AS godown_name,
           p.id AS process_order_no, p.status AS process_order_status,
           p.finished_id AS po_item_code, pi.item AS po_item_name,
           COALESCE(v.so_no, p.sale_ord_no) AS sales_order_no,
           t.itcd AS item_code, i.code AS item_ref, i.item AS item_name, ic.ic_name AS category,
           t.qty::float8 AS qty, t.qty_ltr::float8 AS qty_ltr, COALESCE(NULLIF(t.unit, ''), 'KG') AS unit,
           COALESCE(NULLIF(t.batch_no, ''), v.rmk3) AS batch_no,
           t.narration3 AS line_narration,
           t.acno AS used_for_acno, a.acname AS used_for_name
      FROM v
      JOIN "Transactions" t ON t.tran_id = v.tran_id AND t.sub_tran_id = 1
      LEFT JOIN "Item" i ON i.itcd = t.itcd
      LEFT JOIN "ItemCategory" ic ON ic.id = i.ic_id
      LEFT JOIN "Godown" g ON g.id = v.godown
      LEFT JOIN "acno" a ON a.acno = t.acno
      LEFT JOIN "productionPlanMaster" p ON p.id::text = v.po_ref
      LEFT JOIN "Item" pi ON pi.itcd = p.finished_id
     WHERE t.itcd IS NOT NULL
       ${item ? Prisma.sql`AND t.itcd = ${item}` : Prisma.empty}
       ${category ? Prisma.sql`AND i.ic_id = ${category}` : Prisma.empty}
       ${processOrder ? Prisma.sql`AND p.id = ${processOrder}` : Prisma.empty}
       ${salesOrder ? Prisma.sql`AND COALESCE(v.so_no, p.sale_ord_no) = ${salesOrder}` : Prisma.empty}
       ${source ? Prisma.sql`AND v.source = ${source}` : Prisma.empty}
     ORDER BY v.dated DESC, v.tran_id DESC, t.itcd`;

  const label = Object.fromEntries(MATERIAL_SOURCES.map((s) => [s.value, s.label]));
  // "Used For" is what a person picked on a Material Consumption line (also
  // one that names a Production #); process-order postings, automatic and
  // imported vouchers may carry a default account (stock in hand, purchases)
  // that says nothing about use — left blank.
  const usedForOn = Number(tranCode) === 7 && (await feature(MATERIAL_USED_FOR_FEATURE));
  const picked = (r) => usedForOn && Number(r.tran_code) === 7 && r.by_form === true && r.used_for_acno != null;
  return rows.map(({ used_for_acno, used_for_name, ...r }) => ({
    ...r,
    used_for_acno: picked({ ...r, used_for_acno }) ? Number(used_for_acno) : null,
    used_for_name: picked({ ...r, used_for_acno }) ? used_for_name : null,
    tran_id: Number(r.tran_id),
    tran_code: Number(r.tran_code),
    vr_no: r.vr_no != null ? Number(r.vr_no) : null,
    process_order_no: r.process_order_no != null ? Number(r.process_order_no) : null,
    po_item_code: r.po_item_code != null ? Number(r.po_item_code) : null,
    sales_order_no: r.sales_order_no != null ? Number(r.sales_order_no) : null,
    item_code: Number(r.item_code),
    qty: Number(r.qty) || 0,
    qty_ltr: r.qty_ltr != null ? Number(r.qty_ltr) : null,
    source_label: label[r.source] || r.source,
    used_for: picked({ ...r, used_for_acno }) ? `${used_for_acno} · ${used_for_name || ""}` : null,
  }));
}

export function materialLinesSummary(rows) {
  return {
    total_transactions: new Set(rows.map((r) => r.tran_id)).size,
    total_lines: rows.length,
    total_qty: rows.reduce((a, r) => a + (Number(r.qty) || 0), 0),
    total_items: new Set(rows.map((r) => r.item_code)).size,
  };
}
