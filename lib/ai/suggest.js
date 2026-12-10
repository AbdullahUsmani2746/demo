// lib/ai/suggest.js — SERVER ONLY. "Suggestions while filling forms" (feature
// ai.formSuggest): this party's last rate for an item, the usual quantity and
// godown, the last narration — worked out from the company's own documents,
// no AI and no tokens. Forms and their fields: lib/ai/suggestForms.js.
// Reads through `prisma` (Hide off books applies) and, for vouchers, the
// person's document scope (lib/auth/documentScope.js) — a suggestion never
// shows a document the person could not open.
import prisma from "@/lib/prisma";
import { documentScopeWhere } from "@/lib/auth/documentScope";
import { voucherHref, voucherLabel } from "@/lib/vouchers/voucherLink";
import { SUGGEST_FORMS } from "@/lib/ai/suggestForms";

const median = (xs) => {
  const s = xs.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mode = (xs) => {
  const c = new Map();
  for (const x of xs) if (x != null) c.set(x, (c.get(x) || 0) + 1);
  let best = null;
  for (const [k, v] of c) if (!best || v > best[1]) best = [k, v];
  return best ? best[0] : null;
};
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

async function godownNames(ids) {
  const list = [...new Set(ids.filter((x) => x != null))];
  if (!list.length) return new Map();
  const rows = await prisma.godown.findMany({ where: { id: { in: list } }, select: { id: true, godown: true } });
  return new Map(rows.map((g) => [g.id, g.godown]));
}

/**
 * @param {object} a { session, form, party (id|null), keys: [line key ids], settings: aiSettings.formSuggest }
 * @returns {{ party: { narration, godown } | null, lines: { [key]: { lastRate, lastRateDate, lastAmount, usualQty, usualGodown, lastNarration, lastDoc, count } } }}
 */
export async function formSuggestions({ session, form, party, keys = [], settings }) {
  const cfg = SUGGEST_FORMS[form];
  if (!cfg) return { party: null, lines: {} };
  const since = new Date(Date.now() - settings.lookbackDays * 86_400_000);
  const docs = settings.documents;
  const ids = [...new Set(keys.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 40);
  if (cfg.partyField && !party) return { party: null, lines: {} };
  return cfg.source === "order" ? orderSuggestions(cfg, party, ids, since, docs) : voucherSuggestions(session, cfg, party, ids, since, docs);
}

async function voucherSuggestions(session, cfg, party, ids, since, docs) {
  const scope = [];
  for (const tc of cfg.tranCodes) scope.push(...(await documentScopeWhere(session, tc)));
  const masterWhere = {
    tran_code: { in: cfg.tranCodes },
    dated: { gte: since },
    ...(cfg.partyField ? { pycd: Number(party) } : {}),
    ...(scope.length ? { AND: scope } : {}),
  };
  const out = { party: null, lines: {} };
  const godownIds = [];

  if (cfg.partyField) {
    const masters = await prisma.transactionsMaster.findMany({
      where: masterWhere,
      orderBy: [{ dated: "desc" }, { tran_id: "desc" }],
      take: docs,
      select: { rmk: true, godown: true },
    });
    const g = mode(masters.map((m) => m.godown));
    godownIds.push(g);
    out.party = { narration: masters.find((m) => m.rmk && String(m.rmk).trim())?.rmk || null, godownId: g, documents: masters.length };
  }

  if (ids.length) {
    const rows = await prisma.transactions.findMany({
      where: {
        [cfg.lineKey]: { in: ids },
        OR: [{ sub_tran_id: 1 }, { sub_tran_id: null }],
        transactionsMaster: masterWhere,
      },
      orderBy: { tran_id: "desc" },
      take: 400,
      select: {
        [cfg.lineKey]: true,
        qty: true,
        rate: true,
        damt: true,
        camt: true,
        godown: true,
        narration1: true,
        transactionsMaster: { select: { tran_id: true, tran_code: true, dated: true, godown: true, rmk: true, vr_no: true, grn_no: true, dispatch_no: true } },
      },
    });
    for (const id of ids) {
      const mine = rows.filter((r) => r[cfg.lineKey] === id);
      if (!mine.length) continue;
      const recent = mine.slice(0, docs);
      const priced = mine.find((r) => Number(r.rate) > 0);
      const last = mine[0];
      const m = last.transactionsMaster;
      const g = mode(recent.map((r) => r.godown ?? r.transactionsMaster.godown));
      godownIds.push(g);
      out.lines[id] = {
        lastRate: priced ? Number(priced.rate) : null,
        lastRateDate: priced ? day(priced.transactionsMaster.dated) : null,
        lastAmount: Number(last.damt) || Number(last.camt) || null,
        usualQty: median(recent.map((r) => Number(r.qty))),
        godownId: g,
        lastNarration: last.narration1 || m.rmk || null,
        lastDoc: { label: `${voucherLabel(m.tran_code) || "Voucher"} ${m.grn_no || m.dispatch_no || m.vr_no || m.tran_id} · ${day(m.dated)}`, href: voucherHref(m) },
        count: mine.length,
      };
    }
  }
  return withGodownNames(out, godownIds);
}

async function orderSuggestions(cfg, party, ids, since, docs) {
  const masterWhere = { party_code: Number(party), order_catagory: cfg.orderCategory, dated: { gte: since } };
  const masters = await prisma.orderMaster.findMany({
    where: masterWhere,
    orderBy: [{ dated: "desc" }, { order_no: "desc" }],
    take: docs,
    select: { godown: true, additional_instructions: true },
  });
  const pg = mode(masters.map((m) => m.godown));
  const out = { party: { narration: masters.find((m) => m.additional_instructions?.trim())?.additional_instructions || null, godownId: pg, documents: masters.length }, lines: {} };
  const godownIds = [pg];
  if (ids.length) {
    const rows = await prisma.orderDetail.findMany({
      where: { itcd: { in: ids }, orderMaster: masterWhere },
      orderBy: { order_no: "desc" },
      take: 400,
      select: { itcd: true, qty: true, rate: true, orderMaster: { select: { order_no: true, dated: true, godown: true } } },
    });
    const tranCode = cfg.orderCategory * 100;
    for (const id of ids) {
      const mine = rows.filter((r) => r.itcd === id);
      if (!mine.length) continue;
      const recent = mine.slice(0, docs);
      const priced = mine.find((r) => Number(r.rate) > 0);
      const o = mine[0].orderMaster;
      const g = mode(recent.map((r) => r.orderMaster.godown));
      godownIds.push(g);
      out.lines[id] = {
        lastRate: priced ? Number(priced.rate) : null,
        lastRateDate: priced ? day(priced.orderMaster.dated) : null,
        lastAmount: null,
        usualQty: median(recent.map((r) => Number(r.qty))),
        godownId: g,
        lastNarration: null,
        lastDoc: { label: `${voucherLabel(tranCode) || "Order"} #${o.order_no} · ${day(o.dated)}`, href: voucherHref({ tran_code: tranCode, tran_id: o.order_no }) },
        count: mine.length,
      };
    }
  }
  return withGodownNames(out, godownIds);
}

async function withGodownNames(out, ids) {
  const names = await godownNames(ids);
  const ref = (id) => (id != null ? { code: id, name: names.get(id) || String(id) } : null);
  if (out.party) {
    out.party.godown = ref(out.party.godownId);
    delete out.party.godownId;
  }
  for (const v of Object.values(out.lines)) {
    v.usualGodown = ref(v.godownId);
    delete v.godownId;
  }
  return out;
}

/** The party's usual godown on a form (drafts use it when the document names none). */
export async function usualGodown({ session, form, party, settings }) {
  if (!party || !SUGGEST_FORMS[form]?.partyField) return null;
  const s = await formSuggestions({ session, form, party, keys: [], settings });
  return s.party?.godown || null;
}
