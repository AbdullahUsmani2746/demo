// lib/ai/extract.js — the AI READS a document (photo / PDF of a bill, a
// customer PO, a payment slip) and returns its contents as JSON. Nothing
// else: matching to the company's records, arithmetic and duplicate checks are
// the ERP's (lib/ai/drafts/match.js) — never the model's.
//
//   aiExtract({ subject, file: { mediaType, data (base64), name }, signal })
//     → { data, model, cost } | throws AiExtractError (status, message)
//
// Same registry, budgets, adapters and usage log as every other AI call: the
// route "scan" (seeded: a basic model first, then a standard one) — only its
// models marked "Reads images" (ai_models.supports_vision). A model whose
// answer is not valid JSON, or a provider that cannot read this file kind, moves
// to the next model of the chain.
import { anyModelReady, getRegistry, routeChain } from "@/lib/ai/registry";
import { checkBudget } from "@/lib/ai/budget";
import { adapterFor, costOf } from "@/lib/ai/providers";
import { logAiUse } from "@/lib/ai/write";
import { NOT_CONNECTED_MESSAGE, SCAN_ROUTE } from "@/lib/ai/catalog";

export class AiExtractError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** What a scan may be (the person picks; the model is told which). */
export const SCAN_DOC_KINDS = {
  vendor_bill: "a supplier's bill / invoice (goods or services bought by the company)",
  customer_po: "a customer's purchase order (goods the customer wants to buy from the company)",
  payment_slip: "a payment / deposit slip, cheque or bank advice (money paid or received)",
};

// Stable (cached by the provider): the shape the ERP reads, nothing else.
const SYSTEM = [
  "You read business documents (bills, invoices, purchase orders, payment slips) photographed or scanned in Pakistan and return their contents as JSON.",
  "Return ONLY one JSON object, no prose, no Markdown fences, in exactly this shape (use null when a value is not on the document):",
  "{",
  '  "doc_type": "vendor_bill" | "customer_po" | "payment_slip" | "other",',
  '  "party": { "name": string|null, "ntn": string|null, "strn": string|null, "address": string|null, "phone": string|null },',
  '  "document_no": string|null,   // bill / invoice / PO / slip / cheque number as printed',
  '  "date": "YYYY-MM-DD"|null,',
  '  "currency": string|null,',
  '  "lines": [ { "description": string, "code": string|null, "qty": number|null, "unit": string|null, "rate": number|null, "amount": number|null, "tax_rate": number|null, "tax_amount": number|null } ],',
  '  "subtotal": number|null, "tax_total": number|null, "other_charges": number|null, "total": number|null,',
  '  "payment": { "mode": "cash"|"cheque"|"bank_transfer"|"online"|null, "bank": string|null, "cheque_no": string|null, "amount": number|null },',
  '  "notes": string|null,',
  '  "unreadable": [string]          // every value you could not read with confidence',
  "}",
  "Rules: copy numbers exactly as printed (no rounding, no thousands separators, minus for credits); never compute a value that is not printed — leave it null;",
  "never guess a name, number or date — put what you could not read in unreadable; party = the OTHER business on the document (not the company receiving it, when that is clear);",
  "dates as YYYY-MM-DD (Pakistani documents write day/month/year).",
].join("\n");

const stripFences = (t) => String(t || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();

/** The model's answer → an object, or null. */
export function parseExtraction(text) {
  const t = stripFences(text);
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const v = JSON.parse(t.slice(start, end + 1));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

export async function aiExtract({ subject, file, docKind = "vendor_bill", signal } = {}) {
  let registry;
  try {
    registry = await getRegistry();
  } catch (error) {
    throw new AiExtractError(`The AI tables are not available (${error?.code || error?.message}).`, 503);
  }
  if (!anyModelReady(registry)) throw new AiExtractError(NOT_CONNECTED_MESSAGE, 503);
  const budget = await checkBudget(subject, registry.budgets);
  if (!budget.allowed) throw new AiExtractError(budget.message, 429);
  const route = registry.routes.find((r) => r.code === SCAN_ROUTE);
  if (!route) throw new AiExtractError("The AI route “scan” is not set up (Admin → AI → Routing).", 503);
  const chain = routeChain(registry, route, { maxTier: budget.maxTier, needTools: false }).filter((m) => m.supports_vision);
  if (!chain.length) throw new AiExtractError("No AI model that reads images is set up on the “scan” route (Admin → AI → Models: “Reads images”).", 503);

  const kindText = SCAN_DOC_KINDS[docKind] || SCAN_DOC_KINDS.vendor_bill;
  const messages = [
    {
      role: "user",
      content: `The person says this is ${kindText}. Read it and return the JSON.`,
      attachments: [{ mediaType: file.mediaType, data: file.data }],
    },
  ];
  const started = Date.now();
  const totals = { in: 0, out: 0, cachedIn: 0, cost: 0 };
  const errors = [];
  let result = null;
  for (const model of chain) {
    try {
      const r = await adapterFor(model.provider).chat({ model, system: SYSTEM, messages, tools: [], maxTokens: Math.max(2048, Math.min(model.max_output_tokens || 4096, 8192)), signal });
      totals.in += r.usage.in || 0;
      totals.out += r.usage.out || 0;
      totals.cachedIn += r.usage.cachedIn || 0;
      totals.cost += costOf(model, r.usage);
      if (r.stopReason === "refusal") throw new Error(r.stopDetail || "declined");
      const data = parseExtraction(r.text);
      if (!data) throw new Error("the answer was not valid JSON");
      result = { data, model };
      break;
    } catch (error) {
      if (signal?.aborted) break;
      errors.push(`${model.label}: ${error?.message || error}`);
    }
  }
  await logAiUse({
    userId: subject?.user?.id,
    routeCode: route.code,
    title: "Bill scans",
    question: `Scan (${docKind}): ${String(file.name || "file").slice(0, 120)}`,
    text: result ? JSON.stringify(result.data).slice(0, 4000) : "",
    modelId: (result?.model || chain[chain.length - 1]).id,
    totals,
    started,
    error: result ? null : errors.join(" | ").slice(0, 2000) || "No answer",
  });
  if (!result) throw new AiExtractError(`The document could not be read. ${errors[errors.length - 1] || ""}`.trim(), 502);
  return { data: result.data, model: result.model.label, cost: totals.cost };
}
