// lib/ai/tools/records.js — find_records (masters by name / code) and
// get_voucher (one document, read through the voucher list API as the person).
// Masters are read through `prisma` (lib/prisma.js), so "Hide off books"
// applies; they are the same lists every entry form offers its users.
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getCustomerMacnos, getVendorMacnos } from "@/lib/accounts/partyMacnos";
import { voucherHref, voucherLabel } from "@/lib/vouchers/voucherLink";
import { internalGet, mask, plain, ToolError } from "@/lib/ai/tools/shared";

const KINDS = ["account", "customer", "vendor", "item", "godown"];

const FindInput = z
  .object({
    kind: z.enum(KINDS),
    query: z.string().min(1).max(100),
    limit: z.number().int().min(1).max(25).optional(),
  })
  .strict();

export const findRecordsTool = {
  name: "find_records",
  description:
    "Find accounts, customers, vendors, items or godowns by part of their name or by their code. Returns codes and names — use the code in run_report filters. " +
    "kind: account (any ledger account) | customer | vendor | item | godown.",
  input_schema: {
    type: "object",
    properties: {
      kind: { type: "string", enum: KINDS },
      query: { type: "string", description: "Part of the name, or the code" },
      limit: { type: "integer", description: "Most rows to return (default 10, at most 25)" },
    },
    required: ["kind", "query"],
    additionalProperties: false,
  },
  validate: (input) => FindInput.parse(input ?? {}),
  async run({ kind, query, limit = 10 }, ctx) {
    const q = query.trim();
    const n = /^\d+$/.test(q) ? Number(q) : null;
    const like = { contains: q, mode: "insensitive" };
    let rows = [];
    if (kind === "account" || kind === "customer" || kind === "vendor") {
      const groups = kind === "customer" ? await getCustomerMacnos() : kind === "vendor" ? await getVendorMacnos() : null;
      if (groups && !groups.length) throw new ToolError(`No ${kind} account group is set in Account Settings.`);
      const found = await prisma.aCNO.findMany({
        where: { ...(groups ? { macno: { in: groups } } : {}), OR: [{ acname: like }, ...(n != null ? [{ acno: n }] : [])] },
        select: { acno: true, acname: true, city: true, macno: true, mainAccount: { select: { macname: true } } },
        orderBy: { acname: "asc" },
        take: limit,
      });
      rows = found.map((a) => ({ code: a.acno, name: a.acname, group: a.mainAccount?.macname ?? a.macno, city: a.city || null }));
    } else if (kind === "item") {
      const found = await prisma.item.findMany({
        where: { OR: [{ item: like }, { code: like }, ...(n != null ? [{ itcd: n }] : [])] },
        select: { itcd: true, item: true, code: true, unit: true },
        orderBy: { item: "asc" },
        take: limit,
      });
      rows = found.map((i) => ({ code: i.itcd, name: i.item, item_code: i.code || null, unit: i.unit || null }));
    } else if (kind === "godown") {
      const found = await prisma.godown.findMany({
        where: { OR: [{ godown: like }, ...(n != null ? [{ id: n }] : [])] },
        select: { id: true, godown: true, is_active: true },
        orderBy: { godown: "asc" },
        take: limit,
      });
      rows = found.map((g) => ({ code: g.id, name: g.godown, closed: !g.is_active || undefined }));
    }
    return mask({ kind, query: q, count: rows.length, rows }, ctx.settings.maskFields);
  },
};

const VoucherInput = z
  .object({
    tran_id: z.number().int().positive().optional(),
    tran_code: z.number().int().positive().optional(),
    number: z.string().max(40).optional(),
  })
  .strict();

const NUMBER_FIELDS = ["vr_no", "invoice_no", "grn_no", "dispatch_no", "manual_no", "so_no"];

/** /accounting/<category>/<type>?view=<id> → <type> (the voucher list API's type). */
const typeOfHref = (href) => (/^\/accounting\/[^/]+\/([A-Za-z]+)\?view=/.exec(href || "") || [])[1] || null;

export const getVoucherTool = {
  name: "get_voucher",
  description:
    "Open one voucher / document read-only: by tran_id (with its tran_code when known), or by tran_code + its number (voucher no, invoice no, GRN no, dispatch no). " +
    "tran_code: 1 receipt, 2 payment, 3 journal, 4 GRN, 6 dispatch, 7 material issue, 8 production, 9 GRN return, 10 dispatch return, 11 transfer, 21 service invoice. " +
    "Returns the header, its lines and a link that opens it.",
  input_schema: {
    type: "object",
    properties: {
      tran_id: { type: "integer", description: "The voucher's internal id (tran_id) from a report row" },
      tran_code: { type: "integer", description: "The document type code" },
      number: { type: "string", description: "The voucher / invoice / GRN / dispatch number" },
    },
    additionalProperties: false,
  },
  validate: (input) => VoucherInput.parse(input ?? {}),
  async run({ tran_id, tran_code, number }, ctx) {
    if (!tran_id && !(tran_code && number)) throw new ToolError("Give tran_id, or tran_code with number.");
    let code = tran_code;
    if (tran_id && !code) {
      const row = await prisma.transactionsMaster.findFirst({ where: { tran_id }, select: { tran_code: true } });
      if (!row) throw new ToolError(`No voucher ${tran_id} (or it is not visible).`);
      code = row.tran_code;
    }
    const probe = voucherHref({ tran_code: code, tran_id: tran_id || 1 });
    const type = typeOfHref(probe);
    if (!type) throw new ToolError(`Documents of type ${code} cannot be opened here; use run_report instead.`);

    let doc;
    if (tran_id) {
      const body = await internalGet(ctx, `/api/voucher/${type}?id=${tran_id}&limit=1`);
      doc = body?.data?.[0];
    } else {
      const body = await internalGet(ctx, `/api/voucher/${type}?search=${encodeURIComponent(number)}&limit=50`);
      const want = String(number).trim().toLowerCase();
      doc = (body?.data || []).find((d) => NUMBER_FIELDS.some((f) => d[f] != null && String(d[f]).trim().toLowerCase() === want));
    }
    if (!doc) throw new ToolError("Voucher not found, or not available to this person.");

    const href = voucherHref(doc);
    const label = voucherLabel(doc.tran_code) || "Voucher";
    ctx.sources.push({ type: "voucher", label: `${label} ${doc.vr_no ?? doc.invoice_no ?? doc.tran_id}`, href });
    const header = {
      document: label,
      tran_id: doc.tran_id,
      tran_code: doc.tran_code,
      vr_no: doc.vr_no ?? null,
      invoice_no: doc.invoice_no || null,
      dated: plain(doc.dated),
      party: doc.acno?.acname ?? null,
      party_code: doc.pycd ?? null,
      godown: doc.godownDetails?.godown ?? null,
      to_godown: doc.godown2Details?.godown ?? null,
      remarks: doc.rmk || null,
      entered_by: doc.user?.name || null,
    };
    const lines = (doc.transactions || []).slice(0, 60).map((l) => {
      const o = {
        account: l.acnoDetails?.acname ?? null,
        item: l.itemDetails?.item ?? null,
        qty: plain(l.qty),
        unit: l.unit || null,
        rate: plain(l.rate),
        debit: plain(l.damt),
        credit: plain(l.camt),
        narration: l.narration1 || null,
      };
      return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== "" && v !== 0));
    });
    return mask({ header, lines, line_count: (doc.transactions || []).length, link: href }, ctx.settings.maskFields);
  },
};
