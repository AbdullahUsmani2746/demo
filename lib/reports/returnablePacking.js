// lib/reports/returnablePacking.js
// ============================================================
// RETURNABLE / LOAN PACKING — whose drums are where.
//
// Read from the document lines; the rules are lib/packing/returnable.js. Two
// registers, by the line's Packing choice (packing_mode):
//
//   OURS   (Returnable) our packing with the party
//     + out on a Dispatch / GRN Return, − back on a Dispatch Return / GRN
//   THEIRS (Loan)       the party's packing with us
//     + in on a GRN / Dispatch Return, − given back on a Dispatch / GRN Return
//   (+ the old method: a GRN naming the dispatch the drums went out on —
//    its packs come off OURS.)
//
// Count: the packs of the line's packing material; on an empty packing line
// (the item itself is the drum, no packing of its own) the drums = its Qty.
//
// Drums are not matched to a document: they come off the party's balance as
// a whole, oldest first (FIFO) — which is also how the age of the oldest
// drums still out is worked out.
//
// filters: dateFrom, dateTo, view (balance | movements), side (all | ours |
// theirs; the old customer / vendor still read), party, item (packing
// material), godown, showSettled. Every movement row carries tran_id +
// tran_code (opens its voucher).
// Packing materials = the item categories ticked "Packing material" in
// Settings → Production setup. Settings → Features "documents.returnablePacking"
// decides which documents carry packing (and offers Loan) — the report reads
// whatever the documents hold.
// ============================================================
import prisma from "@/lib/prisma";
import { getProductionSetup } from "@/lib/production/setup";
import { isEmptyPackingLine, PACKING_DOC_DIRECTION, PACKING_LOAN, PACKING_MODE_LABEL, packingModeOf } from "@/lib/packing/returnable";

const DOC_LABEL = { 4: "GRN", 6: "Dispatch", 9: "GRN Return", 10: "Dispatch Return" };
const SIDE_LABEL = { ours: "Ours — with the party", theirs: "Theirs (Loan) — with us" };
// Old filter values (before Loan): customer = ours, vendor = theirs.
const SIDE_ALIAS = { customer: "ours", vendor: "theirs", ours: "ours", theirs: "theirs" };
const round3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const intOf = (v) => {
  const n = Number(v?.value ?? v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const DAY = 24 * 60 * 60 * 1000;

const LINE_SELECT = {
  id: true,
  itcd: true,
  packing_material_code: true,
  returnable: true,
  packing_mode: true,
  no_of_pack: true,
  qty: true,
  itemDetails: { select: { ic_id: true, item: true, code: true } },
  packingDetails: { select: { item: true, code: true } },
  transactionsMaster: {
    select: {
      tran_id: true,
      tran_code: true,
      dated: true,
      pycd: true,
      po_no: true,
      dispatch_no: true,
      grn_no: true,
      vr_no: true,
      manual_no: true,
      godown: true,
      acno: { select: { acname: true } },
      godownDetails: { select: { godown: true } },
    },
  },
};

// What each movement is called, by register × direction × line kind.
const HOW = {
  ours: {
    out: { goods: "Sent with goods", empty: "Empty drums given" },
    in: { goods: "Back with returned goods", empty: "Empty drums back" },
  },
  theirs: {
    in: { goods: "Their drums came with goods", empty: "Their drums received (to fill)" },
    out: { goods: "Filled and sent back in their drums", empty: "Their drums given back empty" },
  },
};

/** One line → a packing movement, or null when it moves no returnable / loan packing. */
function movementOf(line, { legacy = false, packCats = [] } = {}) {
  const m = line.transactionsMaster;
  if (!m) return null;
  const tc = Number(m.tran_code);
  const packs = Number(line.no_of_pack) || 0;

  let side = null;
  let sign = 0;
  let qty = 0;
  let packItcd = null;
  let packName = "";
  let packCode = "";
  let how = "";
  let mode = "";
  if (legacy) {
    // Old method: a GRN naming the dispatch the drums went out on.
    side = "ours";
    sign = -1;
    qty = packs;
    packItcd = line.itcd;
    packName = line.itemDetails?.item;
    packCode = line.itemDetails?.code;
    how = "Empty drums back (GRN, old method)";
    mode = "Returnable";
  } else {
    const pm = packingModeOf(line);
    const dir = PACKING_DOC_DIRECTION[tc];
    if (!pm || !dir) return null;
    const empty = isEmptyPackingLine(line, packCats);
    if (line.packing_material_code != null) {
      packItcd = line.packing_material_code;
      packName = line.packingDetails?.item;
      packCode = line.packingDetails?.code;
      qty = packs;
    } else if (empty) {
      // The item itself is the drum: the drums = its Qty.
      packItcd = line.itcd;
      packName = line.itemDetails?.item;
      packCode = line.itemDetails?.code;
      qty = Number(line.qty) || packs;
    } else {
      return null;
    }
    side = pm === PACKING_LOAN ? "theirs" : "ours";
    // OURS: out = +, in = −.  THEIRS: in = +, out = −.
    sign = (side === "ours") === (dir === "out") ? 1 : -1;
    how = HOW[side][dir][empty && line.packing_material_code == null ? "empty" : "goods"];
    mode = PACKING_MODE_LABEL[pm];
  }
  if (!side || !(qty > 0) || packItcd == null) return null;

  return {
    side,
    sign,
    mode,
    qty: round3(qty),
    pack_itcd: packItcd,
    pack_code: packCode || "",
    pack_name: packName || `Item #${packItcd}`,
    pycd: m.pycd ?? null,
    party: m.acno?.acname || (m.pycd != null ? `#${m.pycd}` : "—"),
    dated: m.dated,
    tran_id: m.tran_id,
    tran_code: tc,
    doc_type: DOC_LABEL[tc] || `Tran ${tc}`,
    doc_no: m.dispatch_no ?? m.grn_no ?? m.vr_no ?? m.tran_id,
    manual_no: m.manual_no || "",
    godown: m.godownDetails?.godown || "",
    how,
  };
}

/** The period's last moment (dateTo, end of day) — CLAUDE.md date rule. */
const endOf = (v) => {
  const d = v ? new Date(v) : new Date();
  d.setHours(23, 59, 59, 999);
  return d;
};
/** The period's first moment (dateFrom, start of day), or null. */
const startOf = (v) => {
  if (!v) return null;
  const d = new Date(v);
  d.setHours(0, 0, 0, 0);
  return d;
};

async function loadMovements(filters) {
  const packCats = (await getProductionSetup()).packingCategoryIds || [];
  const dateTo = endOf(filters.dateTo);
  const godown = intOf(filters.godown);
  const masterWhere = {
    tran_code: { in: [4, 6, 9, 10] },
    dated: { lte: dateTo },
    ...(godown ? { godown } : {}),
  };
  const mainLine = { OR: [{ sub_tran_id: 1 }, { sub_tran_id: null }] };

  const [lines, legacy] = await Promise.all([
    prisma.transactions.findMany({
      where: {
        AND: [mainLine, { OR: [{ returnable: true }, { packing_mode: { not: null } }] }, { transactionsMaster: masterWhere }],
      },
      select: LINE_SELECT,
    }),
    prisma.transactions.findMany({
      where: {
        AND: [
          mainLine,
          { no_of_pack: { gt: 0 } },
          { OR: [{ returnable: false }, { returnable: null }] },
          { transactionsMaster: { ...masterWhere, tran_code: 4, ref_dispatch_no: { not: null } } },
        ],
      },
      select: LINE_SELECT,
    }),
  ]);

  const side = SIDE_ALIAS[filters.side?.value ?? filters.side] ?? null;
  const party = intOf(filters.party);
  const item = intOf(filters.item);
  return [...lines.map((l) => movementOf(l, { packCats })), ...legacy.map((l) => movementOf(l, { legacy: true, packCats }))]
    .filter(Boolean)
    .filter((mv) => (!side || mv.side === side) && (!party || mv.pycd === party) && (!item || mv.pack_itcd === item))
    .sort((a, b) => new Date(a.dated) - new Date(b.dated) || a.tran_id - b.tran_id);
}

const keyOf = (mv) => `${mv.side}|${mv.pycd}|${mv.pack_itcd}`;

/** Balance view: one row per side × party × packing material. */
function balanceRows(movements, filters) {
  const from = startOf(filters.dateFrom);
  const to = endOf(filters.dateTo);
  const map = new Map();
  for (const mv of movements) {
    const k = keyOf(mv);
    if (!map.has(k)) {
      map.set(k, {
        side: SIDE_LABEL[mv.side],
        side_key: mv.side,
        pycd: mv.pycd,
        party: mv.party,
        pack_itcd: mv.pack_itcd,
        pack_code: mv.pack_code,
        pack_name: mv.pack_name,
        opening: 0,
        added: 0,
        returned: 0,
        balance: 0,
        ins: [],
        outTotal: 0,
      });
    }
    const r = map.get(k);
    const before = from && new Date(mv.dated) < from;
    if (before) r.opening += mv.sign * mv.qty;
    else if (mv.sign > 0) r.added += mv.qty;
    else r.returned += mv.qty;
    if (mv.sign > 0) r.ins.push({ dated: mv.dated, qty: mv.qty });
    else r.outTotal += mv.qty;
  }

  const rows = [];
  for (const r of map.values()) {
    r.balance = round3(r.opening + r.added - r.returned);
    // Oldest still out: returns used up oldest first (FIFO).
    let left = r.outTotal;
    let oldest = null;
    for (const e of r.ins) {
      if (left >= e.qty - 0.0005) {
        left -= e.qty;
        continue;
      }
      oldest = e.dated;
      break;
    }
    const { ins, outTotal, ...row } = r;
    rows.push({
      ...row,
      opening: round3(r.opening),
      added: round3(r.added),
      returned: round3(r.returned),
      with_whom: r.side_key === "ours" ? "Ours — with the party" : "Theirs — with us",
      oldest_out: r.balance > 0 && oldest ? oldest : null,
      days_out: r.balance > 0 && oldest ? Math.max(0, Math.floor((to - new Date(oldest)) / DAY)) : null,
    });
  }
  const showSettled = String(filters.showSettled) === "true";
  return rows
    .filter((r) => showSettled || Math.abs(r.balance) > 0.0005 || r.added || r.returned)
    .sort((a, b) => a.side.localeCompare(b.side) || a.party.localeCompare(b.party) || a.pack_name.localeCompare(b.pack_name));
}

/** Movements view: one row per document line, with a running balance per party × packing. */
function movementRows(movements, filters) {
  const from = startOf(filters.dateFrom);
  const running = new Map();
  const rows = [];
  for (const mv of movements) {
    const k = keyOf(mv);
    const bal = round3((running.get(k) || 0) + mv.sign * mv.qty);
    running.set(k, bal);
    if (from && new Date(mv.dated) < from) continue;
    rows.push({
      dated: mv.dated,
      doc_type: mv.doc_type,
      doc_no: mv.doc_no,
      manual_no: mv.manual_no,
      side: SIDE_LABEL[mv.side],
      side_key: mv.side,
      mode: mv.mode,
      pycd: mv.pycd,
      party: mv.party,
      pack_itcd: mv.pack_itcd,
      pack_code: mv.pack_code,
      pack_name: mv.pack_name,
      how: mv.how,
      godown: mv.godown,
      added: mv.sign > 0 ? mv.qty : null,
      returned: mv.sign < 0 ? mv.qty : null,
      balance: bal,
      tran_id: mv.tran_id,
      tran_code: mv.tran_code,
    });
  }
  return rows;
}

export async function getReturnablePackingReport(filters = {}) {
  const movements = await loadMovements(filters);
  return filters.view === "movements" ? movementRows(movements, filters) : balanceRows(movements, filters);
}

export function returnablePackingSummary(rows, filters = {}) {
  if (filters.view === "movements") {
    return {
      total_rows: rows.length,
      total_added: round3(rows.reduce((s, r) => s + (r.added || 0), 0)),
      total_returned: round3(rows.reduce((s, r) => s + (r.returned || 0), 0)),
    };
  }
  const sum = (side) => round3(rows.filter((r) => r.side_key === side).reduce((s, r) => s + r.balance, 0));
  return {
    with_customers: sum("ours"),
    with_us: sum("theirs"),
    parties_owing: new Set(rows.filter((r) => r.side_key === "ours" && r.balance > 0).map((r) => r.pycd)).size,
    parties_lent: new Set(rows.filter((r) => r.side_key === "theirs" && r.balance > 0).map((r) => r.pycd)).size,
    oldest_days: rows.reduce((m, r) => Math.max(m, r.days_out ?? 0), 0),
  };
}
