// lib/ai/tools/drafts.js — prepare_draft (feature ai.draftFromChat, right
// ai.draft): the chat PREPARES a document, it never saves one. The ERP finds
// the codes (lib/ai/drafts/match.js), takes rates from its own rules (price
// list / last document), checks it, and keeps it as the person's draft
// (ai_drafts); the chat shows "Open draft" and the form opens filled in for the
// person to check and save — with every usual check on that save.
// Offered only while the feature is on and the person holds ai.draft
// (lib/ai/tools/index.js); a draft of a form also needs <form>.create.
import { z } from "zod";
import { prepareDraft } from "@/lib/ai/drafts/prepare";
import { createDraft } from "@/lib/ai/drafts/service";
import { CHAT_FORM_KEYS, DRAFT_FORMS, draftHref } from "@/lib/ai/drafts/forms";
import { ToolError } from "@/lib/ai/tools/shared";

const Line = z
  .object({
    item: z.string().max(150).optional(),
    account: z.string().max(150).optional(),
    qty: z.number().optional(),
    unit: z.string().max(20).optional(),
    rate: z.number().optional(),
    amount: z.number().optional(),
    debit: z.number().optional(),
    credit: z.number().optional(),
    narration: z.string().max(240).optional(),
  })
  .strict();

const Input = z
  .object({
    form: z.enum(CHAT_FORM_KEYS),
    party: z.string().max(150).optional(),
    cash_bank: z.string().max(150).optional(),
    ref_no: z.string().max(60).optional(),
    narration: z.string().max(400).optional(),
    rates: z.enum(["erp", "given"]).optional(),
    lines: z.array(Line).max(40),
  })
  .strict();

const codeOrName = (s) => {
  const t = String(s || "").trim();
  if (!t) return null;
  return /^\d+$/.test(t) ? { code: Number(t), name: null } : { name: t };
};

export const prepareDraftTool = {
  name: "prepare_draft",
  description:
    "Prepare (NOT save) a draft document the person then opens in the ERP form, checks and saves themselves. Use only when the person asks you to make / prepare / " +
    "enter a document. form: saleOrder (party = customer, lines = item + qty, rate optional) | purchaseOrder (party = vendor, lines = item + qty) | " +
    "payment (lines = account paid + amount; cash_bank = bank / cash paid from) | receipt (lines = account received from + amount; cash_bank = received in) | " +
    "journal (lines = account + debit or credit; must balance). Give names or codes as the person said them — the ERP finds the records, takes the rate from the " +
    "price list / last document when rates = \"erp\" or no rate is given, and returns what it matched and every doubt. Then tell the person in one or two lines " +
    "what was prepared and any doubts, and that they must open the draft (link shown by the app), check it and press Save. Never say it is saved or posted.",
  input_schema: {
    type: "object",
    properties: {
      form: { type: "string", enum: CHAT_FORM_KEYS },
      party: { type: "string", description: "Customer / vendor name or code (orders)" },
      cash_bank: { type: "string", description: "Cash or bank account name or code (payment / receipt)" },
      ref_no: { type: "string", description: "Customer PO / bill / reference number, if given" },
      narration: { type: "string" },
      rates: { type: "string", enum: ["erp", "given"], description: "erp = take the ERP's rate (price list / last order) even when one is given" },
      lines: {
        type: "array",
        items: {
          type: "object",
          properties: {
            item: { type: "string", description: "Item name or code (orders)" },
            account: { type: "string", description: "Account name or code (payment / receipt / journal)" },
            qty: { type: "number" },
            unit: { type: "string" },
            rate: { type: "number" },
            amount: { type: "number" },
            debit: { type: "number" },
            credit: { type: "number" },
            narration: { type: "string" },
          },
          additionalProperties: false,
        },
      },
    },
    required: ["form", "lines"],
    additionalProperties: false,
  },
  validate: (input) => Input.parse(input ?? {}),
  async run(input, ctx) {
    if (!ctx.canDraft) throw new ToolError("Preparing drafts is not available to this person.");
    const party = codeOrName(input.party);
    const spec = {
      form: input.form,
      rates: input.rates === "erp" ? "erp" : "document",
      header: {
        party: party ? { name: party.name, code: party.code } : null,
        cashBank: codeOrName(input.cash_bank),
        docNo: input.ref_no || null,
        narration: input.narration || null,
      },
      lines: input.lines.map((l) => {
        const item = codeOrName(l.item);
        return {
          description: item?.name ?? (item?.code != null ? String(item.code) : null),
          code: item?.code != null ? String(item.code) : null,
          account: codeOrName(l.account),
          qty: l.qty,
          unit: l.unit,
          rate: l.rate,
          amount: l.amount,
          debit: l.debit,
          credit: l.credit,
          narration: l.narration,
        };
      }),
    };
    let draft;
    try {
      const payload = await prepareDraft(spec, { session: ctx.session, settings: ctx.settings });
      const who = payload.header.party?.name || payload.lines.find((l) => l.account)?.account?.name || "";
      draft = await createDraft({
        session: ctx.session,
        kind: "chat",
        form: input.form,
        title: `${DRAFT_FORMS[input.form].label}${who ? ` — ${who}` : ""}`,
        payload,
        conversationId: ctx.conversationId || null,
        keepDays: ctx.settings.drafts.keepDays,
      });
    } catch (error) {
      if (error?.status && error.status < 500) throw new ToolError(error.message);
      throw error;
    }
    const p = draft.payload;
    ctx.sources.push({ type: "draft", label: `Open draft: ${draft.title}`, href: draftHref(draft.id) });
    return {
      draft_id: draft.id,
      form: draft.form_label,
      saved: false,
      note: "Prepared only — the person must open it, check it and press Save.",
      party: p.header.party?.name || null,
      cash_bank: p.header.cashBank?.name || null,
      lines: p.lines.map((l) =>
        Object.fromEntries(
          Object.entries({
            item: l.item?.name,
            service: l.service?.name,
            account: l.account?.name,
            qty: l.qty,
            rate: l.rate,
            rate_from: l.erpRate?.how,
            amount: l.amount,
            debit: l.debit,
            credit: l.credit,
            matched: l.match ? `${Math.round((l.match.score || 0) * 100)}% by ${l.match.how}` : null,
          }).filter(([, v]) => v !== undefined && v !== null),
        ),
      ),
      checks: p.checks.filter((c) => c.level !== "ok").map((c) => c.message),
    };
  },
};
