// lib/packing/returnable.js
// ============================================================
// RETURNABLE AND LOAN PACKING — the shared definitions (client-safe, no Prisma).
// Settings → Features "documents.returnablePacking" (default off).
//
// A GRN / GRN Return / Dispatch / Dispatch Return line names the packing its
// goods went out / came in (packing_material_code), how many packs
// (no_of_pack) and — while the feature is on — a "Packing" choice
// (Transactions.packing_mode, prisma/sql/2026-12-04_packing_mode.sql):
//
//   (none)      the packing is not tracked: sold with the goods / bought,
//               or not returnable
//   RETURNABLE  OUR packing — it goes to the party and must come back to us
//   LOAN        the PARTY's packing — they gave it to us (e.g. empty drums to
//               be filled, or a vendor's drums the goods came in) and it must
//               go back to them
//
// Feature off: only the dispatch carries packing, with its "Returnable?" tick
// (= RETURNABLE). Transactions.returnable stays true for both modes
// (returnable = "must come back"), so what reads returnable — COGS packing
// cost, Invoicing — treats them alike: neither is our cost.
//
// What a line moves: the packs of its packing material (no_of_pack of
// packing_material_code) — or, on an EMPTY packing line (the item itself is
// a packing material: an item category ticked "Packing material" in
// Settings → Production setup, no packing of its own), the drums themselves
// = the line's Qty.
//
// Two registers (the Returnable Packing report, lib/reports/returnablePacking.js),
// one symmetric rule — the document's direction × the line's mode:
//
//                          OUT documents            IN documents
//                          Dispatch, GRN Return     GRN, Dispatch Return
//   RETURNABLE (ours)      + out with the party     − back with us
//   LOAN (theirs)          − given back to them     + received from them
//
// Billing (feature on): a Returnable / Loan empty packing line is never
// billed — a document made only of such lines is left out of every Invoicing
// screen (packingOnlyWhere), on a mixed one those lines go at rate 0
// (isNoChargePackingLine). Feature off: as before — only Purchase / Purchase
// Return Invoicing leave out documents of empty returnable drums. Stock moves
// physically as always (the drum line's qty, or the automatic packing
// voucher, lib/dispatch/packingConsumption.js).
// ============================================================

export const RETURNABLE_PACKING_FEATURE = "documents.returnablePacking";

/**
 * Voucher types whose lines carry packing besides the dispatch (which always
 * has — "dispatch.packingConsumption"): Dispatch Return, GRN, GRN Return.
 */
export const RETURNABLE_PACKING_TYPES = new Set(["saleReturn", "dispatchReturn", "grn", "grnReturn"]);

export const PACKING_NONE = "NONE"; // the form's "None" (stored as NULL)
export const PACKING_RETURNABLE = "RETURNABLE";
export const PACKING_LOAN = "LOAN";

/** The line's "Packing" choices (form dropdown + reports). */
export const PACKING_MODE_OPTIONS = [
  { value: PACKING_NONE, label: "None" },
  { value: PACKING_RETURNABLE, label: "Returnable" },
  { value: PACKING_LOAN, label: "Loan" },
];

export const PACKING_MODE_LABEL = { [PACKING_RETURNABLE]: "Returnable", [PACKING_LOAN]: "Loan" };

/**
 * A line's packing mode — RETURNABLE | LOAN | null. Reads packing_mode when
 * the line has it (a form line or a stored row); a line that only knows the
 * `returnable` tick (the dispatch while the feature is off, rows saved
 * before packing_mode) counts as RETURNABLE.
 */
export function packingModeOf(line) {
  const raw = line?.packing_mode;
  if (raw !== undefined && raw !== null && String(raw?.value ?? raw).trim() !== "") {
    const m = String(raw?.value ?? raw).trim().toUpperCase();
    return m === PACKING_LOAN ? PACKING_LOAN : m === PACKING_RETURNABLE ? PACKING_RETURNABLE : null;
  }
  if (raw !== undefined && raw !== null) return null; // "" = None chosen
  return line?.returnable === true || line?.returnable === "true" ? PACKING_RETURNABLE : null;
}

/** Form patch for a chosen mode: both columns in step. */
export const packingModePatch = (mode) => {
  const m = packingModeOf({ packing_mode: mode ?? "" });
  return { packing_mode: m ?? PACKING_NONE, returnable: m != null };
};

/** Document direction for packing: OUT (dispatch, GRN return) or IN (GRN, dispatch return). */
export const PACKING_DOC_DIRECTION = { 6: "out", 9: "out", 4: "in", 10: "in" };

const hasNoPacking = (line) =>
  line?.packing_material_code === null || line?.packing_material_code === undefined || line?.packing_material_code === "";

/**
 * An empty packing line: the item IS a packing material (its category is one
 * of `packingCategoryIds` — Settings → Production setup) and the line has no
 * packing of its own.
 */
export const isEmptyPackingLine = (line, packingCategoryIds = [], itemCategory = line?.itemDetails?.ic_id) =>
  hasNoPacking(line) && itemCategory != null && (packingCategoryIds || []).map(Number).includes(Number(itemCategory));

/**
 * A line Invoicing never bills: an empty packing line marked Returnable or
 * Loan. A GRN against a PO is a purchase of packing — billed.
 */
export const isNoChargePackingLine = (line, packingCategoryIds, { poNo = null, kind = null } = {}) =>
  packingModeOf(line) != null && isEmptyPackingLine(line, packingCategoryIds) && !(kind === "purchase" && poNo != null);

/** Prisma `Transactions` filter: an empty returnable packing line (Returnable or Loan — both tick returnable). */
export const emptyPackingLineWhere = (packingCategoryIds) => ({
  returnable: true,
  packing_material_code: null,
  itemDetails: { is: { ic_id: { in: packingCategoryIds } } },
});

/**
 * Prisma `TransactionsMaster` filter: every main line is an empty packing
 * line (and there is at least one) — nothing to bill. `grn` = also no PO (a
 * GRN against a PO is a purchase of packing, which is billed).
 */
export function packingOnlyWhere(packingCategoryIds, { grn = false } = {}) {
  return {
    ...(grn ? { po_no: null } : {}),
    transactions: {
      some: { sub_tran_id: 1 },
      every: { OR: [{ sub_tran_id: { gt: 1 } }, emptyPackingLineWhere(packingCategoryIds)] },
    },
  };
}
