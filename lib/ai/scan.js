// lib/ai/scan.js — SERVER ONLY. Bill scan → draft (feature ai.billScan).
//   1. the AI reads the file into JSON (lib/ai/extract.js) — the file itself
//      is never stored, only its name / type / size on the draft
//   2. the ERP matches and checks it (lib/ai/drafts/prepare.js + the bill's
//      own arithmetic, lib/ai/drafts/match.js checkArithmetic)
//   3. a draft is written (lib/ai/drafts/service.js) for the review card;
//      "Open as draft" fills the form, the person saves it
// The same reading can be prepared as another form without a second AI call
// (draftFromExtraction).
import { aiExtract, SCAN_DOC_KINDS } from "@/lib/ai/extract";
import { checkArithmetic } from "@/lib/ai/drafts/match";
import { prepareDraft } from "@/lib/ai/drafts/prepare";
import { createDraft, draftFormError } from "@/lib/ai/drafts/service";
import { DRAFT_FORMS } from "@/lib/ai/drafts/forms";

const err = (message, status) => Object.assign(new Error(message), { status });

/** The form a document kind opens in unless the person picks another. */
export const DEFAULT_FORM_FOR = { vendor_bill: "grn", customer_po: "saleOrder", payment_slip: "payment" };

/** File checks against Admin → AI → Drafts & scans. null = fine. */
export function scanFileError(file, settings) {
  if (!file || typeof file.arrayBuffer !== "function") return "Choose a photo or PDF of the document.";
  const type = String(file.type || "").toLowerCase();
  if (!settings.scan.types.includes(type)) return `This kind of file (${type || "unknown"}) is not accepted — use ${settings.scan.types.map((t) => t.split("/")[1].toUpperCase()).join(", ")}.`;
  const max = settings.scan.maxFileMb * 1024 * 1024;
  if (file.size > max) return `The file is larger than ${settings.scan.maxFileMb} MB — take a smaller photo or scan at a lower resolution.`;
  if (!file.size) return "The file is empty.";
  return null;
}

/** What the AI read → the spec prepareDraft takes, for the chosen form. */
export function specFromExtraction(x, form) {
  const total = x?.total ?? x?.payment?.amount ?? null;
  const header = {
    party: { name: x?.party?.name || null, ntn: x?.party?.ntn || x?.party?.strn || null },
    docNo: x?.document_no || x?.payment?.cheque_no || null,
    docDate: x?.date || null,
    total,
    chequeNo: x?.payment?.cheque_no || null,
    cashBank: x?.payment?.bank ? { name: x.payment.bank } : null,
  };
  const docLines = Array.isArray(x?.lines) ? x.lines : [];
  let lines;
  if (DRAFT_FORMS[form]?.lineKind === "account") {
    // A payment / receipt: one line, the party, the document's total.
    lines = form === "journal" ? [] : [{ amount: x?.payment?.amount ?? total }];
  } else {
    lines = docLines.map((l) => ({ description: l.description, code: l.code, qty: l.qty, unit: l.unit, rate: l.rate, amount: l.amount, taxRate: l.tax_rate }));
  }
  return { form, header, lines, rates: "document" };
}

/** Prepare + check + save a draft from a reading. */
export async function draftFromExtraction({ session, settings, extracted, form, docKind, source, model }) {
  const why = await draftFormError(session, form);
  if (why) throw err(why, 403);
  const payload = await prepareDraft(specFromExtraction(extracted, form), { session, settings });
  const arithmetic = checkArithmetic(extracted, settings.scan.amountTolerance);
  const unreadable = (Array.isArray(extracted?.unreadable) ? extracted.unreadable : []).slice(0, 10).map((u) => ({ level: "warn", field: "unreadable", message: `Could not be read with confidence: ${String(u).slice(0, 120)}` }));
  payload.checks = [...unreadable, ...arithmetic, ...payload.checks];
  payload.extracted = extracted;
  payload.docKind = docKind;
  payload.model = model || null;
  const party = payload.header.party?.name || extracted?.party?.name || "unknown party";
  const title = `${DRAFT_FORMS[form].label} — ${party}${payload.header.docNo ? ` · ${payload.header.docNo}` : ""}`;
  return createDraft({ session, kind: "scan", form, title, payload, source, keepDays: settings.drafts.keepDays });
}

/** The whole scan: file → AI reading → ERP draft. */
export async function scanToDraft({ session, settings, file, form, docKind, signal }) {
  const kind = SCAN_DOC_KINDS[docKind] ? docKind : "vendor_bill";
  const target = form || DEFAULT_FORM_FOR[kind];
  if (!DRAFT_FORMS[target]?.scan.length) throw err(`A scan cannot be prepared as “${target}”.`, 400);
  // Refuse a form the person cannot save BEFORE paying for a reading.
  const why = await draftFormError(session, target);
  if (why) throw err(why, 403);
  const fileError = scanFileError(file, settings);
  if (fileError) throw err(fileError, 400);
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  const read = await aiExtract({ subject: session, file: { mediaType: String(file.type).toLowerCase(), data, name: file.name }, docKind: kind, signal });
  return draftFromExtraction({
    session,
    settings,
    extracted: read.data,
    form: target,
    docKind: kind,
    source: { name: file.name || "scan", type: file.type, size: file.size },
    model: read.model,
  });
}
