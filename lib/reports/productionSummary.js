import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { poRefSql } from "@/lib/manufacturing/processOrderRefSql";
import { getDateRange } from "@/lib/reports/fundsCommon";

/* ============================================================================
   PRODUCTION SUMMARY (Issued vs Produced) — /accounting/reports/productionSummary

   For a period: every item produced on PROCESS ORDERS (tran_code 8) with its
   total produced qty, and under it every item issued for it (tran_code 7)
   with the total issued qty — all process orders of the period added up.

   Only process-order vouchers: the order is read through processOrderRef
   (TRANSACTIONS_MASTER.process_order_id, else rmk5 on non-automatic vouchers)
   and must exist in productionPlanMaster — so dispatch BOM production /
   packing (rmk1 "AUTO_…") and any other 7 / 8 entry are left out.

   An issue line belongs to the item its order line produces:
   Transactions.source_line_no = productionPlanOutput.line_no (unique per
   order). No output row (older single-item orders) → the order's finished_id.

   One CTE query: the period's lines first (date + tran_code filter before
   anything else), the output item by its unique key, summed, and only then
   the item names joined on the summed rows.

   Rows (row_type stream, read by the wide engine — config productionSummary):
     product_header  prod_code, prod_name, prod_qty, iss_qty (= Σ its issues)
     issue_row       iss_code, iss_name, iss_qty (prod code / name / qty on the
                     item's first line only — Σ lines = the header's figures)
============================================================================ */

const val = (f) => (f && typeof f === "object" && !(f instanceof Date) ? f.value : f);
const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

export async function getProductionSummaryReport(filters = {}) {
  const { from, to } = getDateRange(filters);
  const product = Number(val(filters.product)) || null;

  const rows = await prisma.$queryRaw`
    WITH po_lines AS (
      SELECT tm.tran_code,
             p.id                         AS po,
             p.finished_id,
             COALESCE(t.source_line_no, 1) AS line_no,
             t.itcd,
             COALESCE(t.qty, 0)::float8   AS qty
        FROM "TRANSACTIONS_MASTER" tm
        JOIN "Transactions" t           ON t.tran_id = tm.tran_id
        JOIN "productionPlanMaster" p   ON p.id::text = ${poRefSql("tm")}
       WHERE tm.tran_code IN (7, 8)
         AND tm.dated >= ${from}::date
         AND tm.dated < (${to}::date + 1) -- whole last day: vouchers carry a time
         AND t.itcd IS NOT NULL
    ),
    tagged AS (
      SELECT l.tran_code,
             CASE WHEN l.tran_code = 8 THEN l.itcd ELSE COALESCE(o.finished_id, l.finished_id) END AS prod_itcd,
             CASE WHEN l.tran_code = 7 THEN l.itcd END AS iss_itcd,
             l.qty
        FROM po_lines l
        LEFT JOIN "productionPlanOutput" o
               ON l.tran_code = 7 AND o.plan_id = l.po AND o.line_no = l.line_no
    ),
    summed AS (
      SELECT prod_itcd,
             iss_itcd,
             SUM(CASE WHEN tran_code = 8 THEN qty ELSE 0 END)::float8 AS prod_qty,
             SUM(CASE WHEN tran_code = 7 THEN qty ELSE 0 END)::float8 AS iss_qty
        FROM tagged
       WHERE prod_itcd IS NOT NULL
         ${product ? Prisma.sql`AND prod_itcd = ${product}` : Prisma.empty}
       GROUP BY prod_itcd, iss_itcd
    )
    SELECT s.prod_itcd, s.iss_itcd, s.prod_qty, s.iss_qty,
           pi.item AS prod_name,
           ii.item AS iss_name
      FROM summed s
      LEFT JOIN "Item" pi ON pi.itcd = s.prod_itcd
      LEFT JOIN "Item" ii ON ii.itcd = s.iss_itcd
  `;

  // product → { produced, issued, issues[] }
  const byProduct = new Map();
  for (const r of rows) {
    const code = Number(r.prod_itcd);
    if (!byProduct.has(code)) byProduct.set(code, { code, name: r.prod_name || "", produced: 0, issued: 0, issues: [] });
    const p = byProduct.get(code);
    p.produced += Number(r.prod_qty) || 0;
    if (r.iss_itcd != null) {
      const q = Number(r.iss_qty) || 0;
      p.issued += q;
      p.issues.push({ code: Number(r.iss_itcd), name: r.iss_name || "", qty: q });
    }
  }

  const data = [];
  const products = [...byProduct.values()].sort((a, b) => a.name.localeCompare(b.name) || a.code - b.code);
  for (const p of products) {
    data.push({
      row_type: "product_header",
      prod_code: p.code,
      prod_name: p.name,
      label: `${p.code} · ${p.name}`,
      prod_qty: r3(p.produced),
      iss_qty: r3(p.issued),
    });
    // Prod Code / Name / Qty on the item's first line only
    // — so with "Group rows" off every item still shows what it
    // produced and the lines add up to the total. An item with no issue in
    // the period gets one line of its own.
    const issues = p.issues.sort((a, b) => a.code - b.code);
    const lines = issues.length ? issues : [{ code: null, name: "", qty: null }];
    lines.forEach((i, n) => {
      data.push({
        row_type: "issue_row",
        prod_code: n === 0 ? p.code : null,
        prod_name: n === 0 ? p.name : "",
        prod_qty: n === 0 ? r3(p.produced) : null,
        iss_code: i.code,
        iss_name: i.name,
        iss_qty: i.qty == null ? null : r3(i.qty),
      });
    });
  }
  return data;
}

export function productionSummarySummary(data = []) {
  const heads = data.filter((r) => r.row_type === "product_header");
  return {
    products: heads.length,
    totalProduced: r3(heads.reduce((s, r) => s + (r.prod_qty || 0), 0)),
    totalIssued: r3(heads.reduce((s, r) => s + (r.iss_qty || 0), 0)),
  };
}
