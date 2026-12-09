// lib/ai/stockCover.js — days of stock cover (feature ai.stockCover). SERVER
// ONLY, deterministic (no AI): the Stock Cover report (lib/reports/stockCover.js)
// and the daily stock-out warning (event "aiStockCover") both read it.
//
//   available   stock now per (item, godown): the latest Monthly Opening Stock
//               (lib/openingStock.js — never the tables directly) + every
//               movement since the 1st of that month, the stock formula of
//               lib/stock/godownStock.js (IN 4 8 10 12, OUT 5 6 7 9, transfer
//               11 out of godown / into godown2; sub_tran_id 3 left out),
//               less what vouchers waiting for approval will take out
//               (lib/stock/pendingApprovals.js)
//   daily use   qty OUT on POS / dispatch / material issue (5, 6, 7) over the
//               last N days ÷ N (N = Admin → AI → Stock cover); per godown
//               a transfer out of it counts as use too
//   days cover  available ÷ daily use (none when nothing was used)
//   status      Out of stock · Under <warnDays> days · Below re-order level · OK
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { getLatestOpeningPeriod, openingQtyByGodownSql } from "@/lib/openingStock";
import { getPendingStockMoves } from "@/lib/stock/pendingApprovals";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const STOCK_COVER_STATUS = { out: "Out of stock", short: "Under warning days", reorder: "Below re-order level", ok: "OK" };

/**
 * @param {object} o
 *   lookbackDays, warnDays            from Admin → AI → Stock cover (or the report's filters)
 *   byGodown                          one row per (item, godown) instead of per item
 *   godown, category, items           optional narrowing (godown id, ItemCategory id, itcd list)
 *   onlyShort                         only rows whose status is not OK
 * @returns {Promise<object[]>} rows sorted by days of cover (shortest first)
 */
export async function stockCoverRows({ lookbackDays = 30, warnDays = 7, byGodown = false, godown = null, category = null, items = null, onlyShort = false } = {}) {
  const now = new Date();
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - lookbackDays + 1, 0, 0, 0, 0);
  const period = await getLatestOpeningPeriod(now);
  const periodStart = period ? new Date(period.year, period.month - 1, 1) : null;
  const opening = period
    ? openingQtyByGodownSql(period.month, period.year)
    : Prisma.sql`SELECT NULL::int AS itcd, NULL::int AS godown, 0::float8 AS opening_qty WHERE FALSE`;
  const itemFilter = items?.length ? Prisma.sql`AND t.itcd IN (${Prisma.join(items.map(Number))})` : Prisma.empty;

  const rows = await prisma.$queryRaw`
    WITH opening AS (${opening}),
    moves AS (
      SELECT t.itcd, g.godown, SUM(g.sign * COALESCE(t.qty, 0))::float8 AS qty
        FROM "Transactions" t
        JOIN "TRANSACTIONS_MASTER" tm ON tm.tran_id = t.tran_id
        CROSS JOIN LATERAL (VALUES
          (tm.godown, CASE WHEN tm.tran_code IN (4, 8, 10, 12) THEN 1 WHEN tm.tran_code IN (5, 6, 7, 9, 11) THEN -1 ELSE 0 END),
          (CASE WHEN tm.tran_code = 11 THEN tm.godown2 END, 1)
        ) AS g(godown, sign)
       WHERE t.itcd IS NOT NULL AND COALESCE(t.sub_tran_id, 1) <> 3 AND g.godown IS NOT NULL AND g.sign <> 0
         AND tm.dated <= ${endOfToday}
         ${periodStart ? Prisma.sql`AND tm.dated >= ${periodStart}` : Prisma.empty}
         ${itemFilter}
       GROUP BY t.itcd, g.godown
    ),
    used AS (
      SELECT t.itcd, tm.godown,
             SUM(CASE WHEN tm.tran_code IN (5, 6, 7) THEN COALESCE(t.qty, 0) ELSE 0 END)::float8 AS used,
             SUM(CASE WHEN tm.tran_code = 11 THEN COALESCE(t.qty, 0) ELSE 0 END)::float8 AS transfer_out
        FROM "Transactions" t
        JOIN "TRANSACTIONS_MASTER" tm ON tm.tran_id = t.tran_id
       WHERE tm.tran_code IN (5, 6, 7, 11) AND tm.godown IS NOT NULL AND t.itcd IS NOT NULL
         AND COALESCE(t.sub_tran_id, 1) <> 3 AND tm.dated >= ${since} AND tm.dated <= ${endOfToday}
         ${itemFilter}
       GROUP BY t.itcd, tm.godown
    )
    SELECT itcd, godown, SUM(stock)::float8 AS stock, SUM(used)::float8 AS used, SUM(transfer_out)::float8 AS transfer_out
      FROM (
        SELECT itcd, godown, opening_qty::float8 AS stock, 0::float8 AS used, 0::float8 AS transfer_out FROM opening
        UNION ALL SELECT itcd, godown, qty, 0, 0 FROM moves
        UNION ALL SELECT itcd, godown, 0, used, transfer_out FROM used
      ) x
     WHERE itcd IS NOT NULL AND godown IS NOT NULL
     GROUP BY itcd, godown`;

  // Held by vouchers waiting for approval (a pending transfer moves stock between
  // godowns, so it is left out of the all-godowns figure).
  const pending = await getPendingStockMoves({ itcds: items?.length ? items.map(Number) : null });
  const pendingOut = new Map();
  for (const m of pending) {
    if (!byGodown && m.tranCode === 11) continue;
    const key = byGodown ? `${m.godown}:${m.itcd}` : `${m.itcd}`;
    pendingOut.set(key, (pendingOut.get(key) || 0) + (m.outQty || 0));
  }

  const g = godown ? Number(godown) : null;
  const groups = new Map();
  for (const r of rows) {
    const gid = Number(r.godown);
    if (g && gid !== g) continue;
    const key = byGodown ? `${gid}:${r.itcd}` : `${r.itcd}`;
    const e = groups.get(key) || { itcd: Number(r.itcd), godown: byGodown ? gid : null, stock: 0, used: 0 };
    e.stock += Number(r.stock) || 0;
    e.used += (Number(r.used) || 0) + (byGodown ? Number(r.transfer_out) || 0 : 0);
    groups.set(key, e);
  }

  const itcds = [...new Set([...groups.values()].map((e) => e.itcd))];
  const [itemRows, godowns] = await Promise.all([
    itcds.length
      ? prisma.item.findMany({
          where: { itcd: { in: itcds }, ...(category ? { ic_id: Number(category) } : {}) },
          select: { itcd: true, code: true, item: true, unit: true, re_order: true, itemCategories: { select: { ic_name: true } } },
        })
      : [],
    prisma.godown.findMany({ select: { id: true, godown: true } }),
  ]);
  const itemOf = new Map(itemRows.map((i) => [i.itcd, i]));
  const godownName = new Map(godowns.map((x) => [x.id, x.godown]));

  const out = [];
  for (const e of groups.values()) {
    const it = itemOf.get(e.itcd);
    if (!it) continue; // other category, or the item is gone
    const reOrder = Number(it.re_order) || 0;
    if (e.used <= 0 && reOrder <= 0) continue; // nothing to cover
    const held = pendingOut.get(byGodown ? `${e.godown}:${e.itcd}` : `${e.itcd}`) || 0;
    const available = e.stock - held;
    const daily = e.used / lookbackDays;
    const days = daily > 0 ? available / daily : null;
    const status =
      available <= 0 ? STOCK_COVER_STATUS.out : days !== null && days < warnDays ? STOCK_COVER_STATUS.short : reOrder > 0 && available < reOrder ? STOCK_COVER_STATUS.reorder : STOCK_COVER_STATUS.ok;
    if (onlyShort && status === STOCK_COVER_STATUS.ok) continue;
    out.push({
      itcd: e.itcd,
      code: it.code || "",
      item: it.item || "",
      category: it.itemCategories?.ic_name || "",
      unit: it.unit || "",
      godown_id: e.godown,
      godown_name: e.godown ? godownName.get(e.godown) || String(e.godown) : "All godowns",
      stock: r2(e.stock),
      pending_out: r2(held),
      available: r2(available),
      used: r2(e.used),
      lookback_days: lookbackDays,
      avg_daily_use: r2(daily),
      days_cover: days === null ? null : r2(Math.max(0, days)),
      re_order: reOrder || null,
      status,
    });
  }
  return out.sort((a, b) => (a.days_cover ?? Infinity) - (b.days_cover ?? Infinity) || a.item.localeCompare(b.item));
}

export function stockCoverSummary(rows) {
  const count = (s) => rows.filter((r) => r.status === s).length;
  return {
    items: rows.length,
    outOfStock: count(STOCK_COVER_STATUS.out),
    underWarning: count(STOCK_COVER_STATUS.short),
    belowReorder: count(STOCK_COVER_STATUS.reorder),
  };
}
