// lib/ai/writing.js — SERVER ONLY. Writing help on long text fields (feature
// ai.writingHelp): Improve / Shorter / Formal / Urdu ↔ English. Through
// aiWrite() (lib/ai/write.js) on the "writing" route, so budgets, the usage log
// and the figure check apply: the TEXT the person wrote is the only source of
// figures — a version that adds a number not in it is retried, then returned
// marked unverified. It is only ever a suggestion; the screen never puts it in
// by itself.
import { aiWrite } from "@/lib/ai/write";
import { WRITING_ROUTE } from "@/lib/ai/catalog";

export const WRITING_MODES = {
  improve: { label: "Improve", task: "Rewrite the TEXT clearly and correctly (spelling, grammar, wording), keeping its meaning, tone and length.", language: "the same language as the TEXT" },
  shorter: { label: "Shorter", task: "Make the TEXT shorter and to the point, keeping every fact, name, number and date.", language: "the same language as the TEXT" },
  formal: { label: "Formal", task: "Rewrite the TEXT in a polite, formal business tone suitable for an official document or letter, keeping every fact.", language: "the same language as the TEXT" },
  urdu: { label: "To Urdu", task: "Translate the TEXT into Urdu (Urdu script). Keep names, codes, numbers and dates exactly as written.", language: "Urdu" },
  english: { label: "To English", task: "Translate the TEXT into English. Keep names, codes, numbers and dates exactly as written. Roman Urdu counts as Urdu.", language: "English" },
};

// Stable (cached by the provider).
const SYSTEM = [
  "You help people write short business texts inside an ERP (voucher narrations, remarks, HR letters, notification texts).",
  "You get a TASK and the person's TEXT. Reply with ONLY the rewritten text — no quotes, no preamble, no explanation, no Markdown.",
  "Never add a fact, figure, name or date that is not in the TEXT; never drop one unless the task is to shorten and it is repeated.",
  "Keep placeholders such as {name}, {{amount}} or <date> exactly as they are.",
].join("\n");

/** → { text, verified, unverified, model } | { skipped } */
export async function writingHelp({ session, text, mode, maxChars }) {
  const m = WRITING_MODES[mode];
  if (!m) throw Object.assign(new Error(`Unknown writing help “${mode}”.`), { status: 400 });
  const t = String(text || "").trim();
  if (!t) throw Object.assign(new Error("There is no text to work on."), { status: 400 });
  if (t.length > maxChars) throw Object.assign(new Error(`The text is too long for writing help (at most ${maxChars} characters).`), { status: 400 });
  const words = Math.min(400, Math.max(30, Math.ceil(t.split(/\s+/).length * 1.6)));
  return aiWrite({
    route: WRITING_ROUTE,
    subject: session,
    task: m.task,
    facts: t,
    factsLabel: "TEXT",
    maxWords: words,
    language: m.language,
    title: "Writing help",
    system: SYSTEM,
  });
}
