// lib/reports/rateBuildup.js
//
// Rate Build-up report — HOW each item's rate in Stock Activity With Rate
// comes about, step by step, for every category:
//
//   Opening            qty × opening rate
//   Purchase           valued qty × rate          (Net: with the sales tax)
//   Services on GRNs   landed cost (no qty)
//   Purchase return    − qty × rate
//   Production         qty × materials rate
//     ↳ each material used (the saved costing, ProductionCostEntry details):
//       qty × its rate                            (information — not added)
//   CC                 conversion cost on the production (no qty)
//   Linked production  an in-process item (Item "In-process stock of"): the materials issued
//     ↳ each material  for its production item, at their Issue Rate
//   ───────────────────────────────────────────────
//   = Blended rate     Σ amount ÷ Σ qty            (the item's header / total)
//
// Every figure is Stock Activity With Rate's own (same call as its screen:
// inProcessRate, Gross / Net) — this report only lays them out; nothing is
// worked out a second way, so the two can never disagree. Receipts without a
// value (returned empty drums, a GRN not invoiced yet) are shown but left out
// of the rate, as there.
//
// Row stream (components/Reports/config.js rateBuildup, layout.groupRows):
//   item_header → one group per item (its figures = the blended result)
//   step        → the lines that add up to it
//   material    → the materials behind a production / linked line (not summed)

import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { packingOnSales, PACKING_IN_COGS_FEATURE } from "@/lib/costing/packingOnSales";
import { feature } from "@/lib/features/server";

const num = (v) => Number(v) || 0;
// A picker sends { value, label }; a date filter arrives as a Date (keep it)
const val = (f) => (f && typeof f === "object" && !(f instanceof Date) ? f.value : f);

/**
 * @param {object}   filters  dateFrom, dateTo, product, category (each one or several:
 *                            "16,172"), godown, amountBasis, producedOnly ("" all items |
 *                            "produced" items made in the period | "linked" in-process
 *                            items with linked production | "yes" either — older links)
 * @param {Function} stockActivity  getStockActivityWithRateReport (the report route)
 */
// One or several picks ("16,172", [16, 172], { value }) → int[]; null = all.
const idList = (raw) => {
  const list = Array.isArray(raw) ? raw : raw == null ? [] : String(raw?.value ?? raw).split(",");
  const ids = [...new Set(list.map((x) => parseInt(String(x?.value ?? x).trim(), 10)).filter((n) => Number.isInteger(n) && n > 0))];
  return ids.length ? ids : null;
};

export async function getRateBuildupReport(filters, stockActivity) {
  const dateFrom = filters.dateFrom ? new Date(filters.dateFrom) : null;
  const dateTo = filters.dateTo ? new Date(filters.dateTo) : null;
  if (!dateFrom || !dateTo) return [];
  dateFrom.setHours(0, 0, 0, 0);
  dateTo.setHours(23, 59, 59, 999);
  const godown = val(filters.godown) || undefined;
  const products = idList(filters.product);
  const categories = idList(filters.category);
  const withTax = String(val(filters.amountBasis) || "").toLowerCase() === "net";
  const itemsShown = String(val(filters.producedOnly) || "");

  // All items in one run: a material's Issue Rate and tax per unit are needed
  // even when the filter shows only the product made from it.
  const rows = await stockActivity({ dateFrom, dateTo, godown, inProcessRate: true, withTax });
  const byItem = new Map(rows.map((r) => [Number(r.product_code), r]));
  const taxPerUnit = rows.taxDeltas || new Map();
  // Net: an in-process material in what is made from it, at its on-screen
  // rate (Stock Activity step 5c)
  const inProcessExtra = rows.inProcessExtra || new Map();

  const shown = rows.filter((r) => {
    if (products && !products.includes(Number(r.product_code))) return false;
    if (categories && !categories.includes(Number(r.category_id))) return false;
    const produced = !!num(r.material_production_qty);
    const linked = !!num(r.linked_production_qty);
    if (itemsShown === "produced" && !produced) return false;
    if (itemsShown === "linked" && !linked) return false;
    if (itemsShown === "yes" && !(produced || linked)) return false;
    return num(r.total_qty_for_rate) !== 0 || num(r.total_value_for_rate) !== 0 || num(r.closing_qty) !== 0;
  });
  if (!shown.length) return [];

  // Materials behind each item's production: the saved costing of the period
  const ym = (d) => d.getFullYear() * 100 + (d.getMonth() + 1);
  const ids = shown.map((r) => Number(r.product_code));
  const usage = await prisma.$queryRaw`
    SELECT e.itcd, d.material_id,
           SUM(COALESCE(d.actual_qty, 0))::float8  AS qty,
           SUM(COALESCE(d.actual_cost, 0))::float8 AS cost
      FROM "ProductionCostEntry" e
      JOIN "ProductionCostDetail" d ON d.entry_id = e.id
     WHERE e.qty_costed > 0 AND d.material_id IS NOT NULL
       AND e.itcd IN (${Prisma.join(ids)})
       AND (e.year * 100 + e.month) BETWEEN ${ym(dateFrom)} AND ${ym(dateTo)}
     GROUP BY 1, 2
     ORDER BY 1, 4 DESC`;
  const usesOf = new Map();
  for (const u of usage) {
    const k = Number(u.itcd);
    if (!usesOf.has(k)) usesOf.set(k, []);
    usesOf.get(k).push({ m: Number(u.material_id), qty: num(u.qty), cost: num(u.cost) });
  }

  // Names of every material named (some may be outside this run's rows)
  const materialIds = new Set();
  for (const list of usesOf.values()) for (const u of list) materialIds.add(u.m);
  for (const r of shown) for (const m of (r.linkedByMaterial?.keys() || [])) materialIds.add(Number(m));
  const names = new Map(
    (materialIds.size
      ? await prisma.item.findMany({ where: { itcd: { in: [...materialIds] } }, select: { itcd: true, item: true, code: true } })
      : []
    ).map((i) => [i.itcd, i]),
  );
  const nameOf = (id) => byItem.get(id)?.product_name || names.get(id)?.item || `Item ${id}`;

  // Packing that went out with each item's sales (COGS — information here),
  // only while Settings → Features "costing.packingInCogs" puts it in COGS
  const packing = (await feature(PACKING_IN_COGS_FEATURE)) ? await packingOnSales(dateFrom, dateTo) : new Map();
  const packIds = [...new Set([...packing.values()].flatMap((m) => [...m.keys()]))].filter((p) => !byItem.has(p));
  const packNames = new Map(
    (packIds.length ? await prisma.item.findMany({ where: { itcd: { in: packIds } }, select: { itcd: true, item: true } }) : [])
      .map((i) => [i.itcd, i.item]),
  );

  const taxNote = withTax ? " (with sales tax)" : "";
  const out = [];
  for (const r of shown) {
    const id = Number(r.product_code);
    const base = { product_code: id, product_name: r.product_name, category: r.category };
    const lines = [];
    let n = 0;
    const step = (kind, label, qty, rate, amount, extra = {}) =>
      lines.push({ ...base, row_type: "step", kind, step: `${++n} · ${label}`, qty, rate, amount, ...extra });
    // the materials behind a production / linked line: indented, % of that line
    const material = (parent, extra) =>
      lines.push({ ...base, row_type: "material", kind: "material", parent_amount: parent, ...extra });

    const openQty = num(r.opening_stock);
    if (openQty || num(r.opening_value)) step("opening", "Opening", openQty, num(r.opening_rate), num(r.opening_value));

    const purQty = num(r.purchase_valued_qty ?? r.purchase_qty);
    if (purQty || num(r.purchase_amount)) step("purchase", `Purchase${taxNote}`, purQty, num(r.purchase_rate), num(r.purchase_amount));
    const unvalued = num(r.purchase_qty) - purQty;
    if (unvalued > 0) {
      lines.push({
        ...base, row_type: "material", kind: "info", step: "    Received without a value", qty: unvalued,
        note: "Enters at the blended rate — not in the average",
      });
    }
    if (num(r.purchase_services_amount)) {
      step("services", "Services on GRNs (landed cost)", 0, purQty ? num(r.purchase_services_amount) / purQty : 0, num(r.purchase_services_amount),
        { note: "Freight, loading … on these purchases" });
    }

    const retQty = num(r.purchase_ret_valued_qty ?? r.purchase_ret_qty);
    if (retQty || num(r.purchase_ret_amount)) step("return", `Purchase return${taxNote}`, -retQty, num(r.purchase_ret_rate), -num(r.purchase_ret_amount));

    const prodQty = num(r.material_production_qty);
    if (prodQty) {
      const src = r.production_cost_source;
      step("production", "Production — materials", prodQty, num(r.production_materials_rate), num(r.production_materials_amount), {
        note: src === "pce" ? "From production costing" + (withTax ? " + sales tax inside the materials" : "")
          : src === "no_cost" ? "Not costed yet — run Production Costing" : `No costing: valued at ${src.replace("_", " ")}`,
      });
      for (const u of usesOf.get(id) || []) {
        const ipExtra = withTax ? inProcessExtra.get(`${id}:${u.m}`) || 0 : 0;
        const tax = withTax ? (taxPerUnit.get(u.m) || 0) + ipExtra : 0;
        const rate = (u.qty ? u.cost / u.qty : 0) + tax;
        material(num(r.production_materials_amount), {
          step: "      ↳ used", source_code: u.m, source_name: nameOf(u.m),
          qty: u.qty, rate, amount: u.cost + u.qty * tax,
          note: ipExtra ? "In-process item at its rate with linked production (Net view)"
            : u.qty < 0 ? "Returned from production" : "Material used in this production",
        });
      }
      if (num(r.production_plant_amount)) {
        step("cc", "CC (conversion cost)", 0, num(r.production_plant_rate), num(r.production_plant_amount),
          { note: "CC spread over production by kg (Settings → Features → Add CC to production)" });
      }
    }

    if (r.linked_in_rate && num(r.linked_production_qty)) {
      step("linked", "Linked production", num(r.linked_production_qty), num(r.linked_production_rate), num(r.linked_production_amount), {
        source_name: r.linked_production_item, note: "Materials issued for its production item, at their Issue Rate",
      });
      for (const [m, q] of r.linkedByMaterial || []) {
        const rate = num(byItem.get(Number(m))?.material_issuance_rate);
        material(num(r.linked_production_amount), {
          step: "      ↳ issued", source_code: Number(m), source_name: nameOf(Number(m)),
          qty: num(q), rate, amount: num(q) * rate, note: "Issued for the production item, at its Issue Rate",
        });
      }
    } else if (num(r.linked_production_qty)) {
      lines.push({
        ...base, row_type: "material", kind: "info", step: "    Linked production (not costed)", source_name: r.linked_production_item,
        qty: num(r.linked_production_qty), note: "Its materials have no Issue Rate yet — not in the rate",
      });
    }

    // Share: a step of the item's total; a material of its production line
    const total = num(r.total_value_for_rate);
    for (const l of lines) {
      const of = l.row_type === "material" ? num(l.parent_amount) : total;
      l.share = of && l.amount != null ? (num(l.amount) / of) * 100 : null;
      delete l.parent_amount;
    }
    // What is left at that rate (information — not part of the rate)
    lines.push({
      ...base, row_type: "material", kind: "closing", step: "Closing stock at this rate",
      qty: num(r.closing_qty), rate: num(r.total_cost_rate), amount: num(r.closing_value),
      note: "Stock left at the end, valued at the blended rate",
    });
    // Packing sent out with this item's sales (not returnable): in its cost of
    // goods sold on the COGS report — never in this stock rate (information)
    const packs = packing.get(id);
    if (packs?.size) {
      const packLines = [...packs].map(([p, q]) => {
        const rate = num(byItem.get(p)?.material_issuance_rate);
        return { p, q, rate, amount: q * rate };
      });
      lines.push({
        ...base, row_type: "material", kind: "packing", step: "Packing sent with its sales",
        qty: packLines.reduce((a, l) => a + l.q, 0), amount: packLines.reduce((a, l) => a + l.amount, 0),
        note: "In its Cost of Goods Sold (COGS report) — not in this rate",
      });
      for (const l of packLines) {
        lines.push({
          ...base, row_type: "material", kind: "packing", step: "      ↳ packing", source_code: l.p,
          source_name: byItem.get(l.p)?.product_name || packNames.get(l.p) || `Item ${l.p}`,
          qty: l.q, rate: l.rate, amount: l.amount, note: "Packs × its Issue Rate (returnable packing left out)",
        });
      }
    }
    out.push({
      ...base,
      row_type: "item_header",
      kind: "header",
      step: "= Blended rate",
      qty: num(r.total_qty_for_rate),
      amount: total,
      rate: num(r.total_cost_rate),
      share: total ? 100 : null,
      closing_qty: num(r.closing_qty),
      closing_value: num(r.closing_value),
    });
    out.push(...lines);
  }
  return out;
}

export function rateBuildupSummary(data) {
  const items = data.filter((r) => r.row_type === "item_header");
  return {
    total_items: items.length,
    produced_items: new Set(data.filter((r) => r.step === "Production — materials").map((r) => r.product_code)).size,
    closing_value: items.reduce((a, r) => a + num(r.closing_value), 0),
  };
}
