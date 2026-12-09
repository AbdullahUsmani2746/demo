// lib/costing/packingOnSales.js
//
// Packing that went out WITH the goods sold — part of their cost of goods sold
// (IAS 2: the drum / can the product is sold in; packed at dispatch, so it is
// consumed with the sale). Read from the dispatch lines themselves: each line
// names its packing material (packing_material_code) and how many packs
// (no_of_pack) — the same figures the automatic AUTO_PACKING issue is made of
// (lib/dispatch/packingConsumption.js).
//
//   Dispatch (6)          + packs
//   Dispatch return (10)  − packs (came back with the goods)
//
// A line ticked "Returnable?" is left out: those drums come back and stay the
// company's (Returnable Packing report), so they are never consumed.
// GRN / GRN return packing belongs to purchases — not here.
//
// Used only while Settings → Features "costing.packingInCogs" is on (the COGS
// / Data Checking reports and the COGS journal); off = COGS without packing.
//
// Returns Map<sold itcd, Map<packing itcd, packs>>.

import prisma from "@/lib/prisma";

export const PACKING_IN_COGS_FEATURE = "costing.packingInCogs";

export async function packingOnSales(dateFrom, dateTo) {
  const rows = await prisma.$queryRaw`
    SELECT t.itcd, t.packing_material_code AS pack,
           SUM(CASE WHEN tm.tran_code = 6 THEN t.no_of_pack ELSE -t.no_of_pack END)::float8 AS packs
      FROM "TRANSACTIONS_MASTER" tm
      JOIN "Transactions" t ON t.tran_id = tm.tran_id AND t.sub_tran_id = 1
     WHERE tm.tran_code IN (6, 10)
       AND tm.dated >= ${dateFrom} AND tm.dated <= ${dateTo}
       AND t.itcd IS NOT NULL
       AND t.packing_material_code IS NOT NULL
       AND COALESCE(t.no_of_pack, 0) <> 0
       AND t.returnable IS NOT TRUE
     GROUP BY 1, 2`;
  const out = new Map();
  for (const r of rows) {
    const packs = Number(r.packs) || 0;
    if (!packs) continue;
    const id = Number(r.itcd);
    if (!out.has(id)) out.set(id, new Map());
    out.get(id).set(Number(r.pack), packs);
  }
  return out;
}
