// lib/ai/tools/index.js — the assistant's tools. READ-ONLY: every tool reads
// through the report engine, the voucher list API (both as the person,
// cookies forwarded) or `prisma` reads; none writes business data. Phase 3's
// prepare_draft only keeps a DRAFT for the person (ai_drafts) — offered only
// while feature ai.draftFromChat is on and the person holds ai.draft.
// Each tool: { name, description, input_schema (additionalProperties: false),
// validate(input) → parsed (zod), run(input, ctx) → JSON-able result }.
// A tool error goes back to the model as an error result — never to the
// person as a crash. Tool order is fixed (sorted by name) so the provider's
// prompt cache keeps hitting.
import { ZodError } from "zod";
import { listReportsTool, reportCatalogText, runReportTool } from "@/lib/ai/tools/reports";
import { findRecordsTool, getVoucherTool } from "@/lib/ai/tools/records";
import { searchHelpTool } from "@/lib/ai/tools/help";
import { biWhyTool } from "@/lib/ai/tools/bi";
import { approvalContextTool } from "@/lib/ai/tools/approvals";
import { prepareDraftTool } from "@/lib/ai/tools/drafts";
import { ToolError } from "@/lib/ai/tools/shared";
import { aiFeature } from "@/lib/ai/features";
import { can } from "@/lib/auth/permissions";
import { AI_PERMS, AI_PHASE3_FEATURES } from "@/lib/ai/catalog";

const TOOLS = [approvalContextTool, biWhyTool, findRecordsTool, getVoucherTool, listReportsTool, prepareDraftTool, runReportTool, searchHelpTool].sort((a, b) => a.name.localeCompare(b.name));
const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

/** Tools offered only to some people: name → async (ctx) → boolean. */
const GATED = {
  [prepareDraftTool.name]: async (ctx) => {
    if (ctx.canDraft === undefined) ctx.canDraft = (await aiFeature(AI_PHASE3_FEATURES.draftFromChat)) && (await can(ctx.session, AI_PERMS.draft));
    return ctx.canDraft;
  },
};

/** The tool definitions for this person (run_report lists their reports). Order fixed by name. */
export async function toolDefsFor(ctx) {
  const catalog = await reportCatalogText(ctx);
  const offered = [];
  for (const t of TOOLS) if (!GATED[t.name] || (await GATED[t.name](ctx))) offered.push(t);
  return offered.map((t) => ({
    name: t.name,
    description: t.name === runReportTool.name ? `${t.description}\n${catalog || "(none — this person may not open any report)"}` : t.description,
    input_schema: t.input_schema,
  }));
}

/** Human line for the chat panel ("Running Stock report…"). */
export function toolStatusText(name, input) {
  if (name === "run_report") return `Running ${input?.report || "a"} report…`;
  if (name === "find_records") return `Looking up ${input?.kind || "records"} "${input?.query ?? ""}"…`;
  if (name === "get_voucher") return "Opening the voucher…";
  if (name === "list_reports") return "Checking which reports are available…";
  if (name === "search_help") return "Searching the user guide…";
  if (name === "bi_why") return "Breaking the dashboard figure down…";
  if (name === "approval_context") return "Working out the facts of the approval…";
  if (name === "prepare_draft") return `Preparing a ${input?.form || "document"} draft (not saved)…`;
  return `Using ${name}…`;
}

const MAX_RESULT_CHARS = 24_000;

/** Run one tool call → { id, name, content (string), isError, data }. */
export async function runTool(call, ctx) {
  const tool = BY_NAME.get(call.name);
  if (tool && GATED[tool.name] && !(await GATED[tool.name](ctx))) return { id: call.id, name: call.name, isError: true, content: `The tool "${call.name}" is not available to this person.`, data: null };
  if (!tool) return { id: call.id, name: call.name, isError: true, content: `Unknown tool "${call.name}".`, data: null };
  try {
    if (call.input?.__invalid !== undefined) throw new ToolError("The tool input was not valid JSON.");
    const input = tool.validate(call.input);
    const data = await tool.run(input, ctx);
    let content = JSON.stringify(data);
    if (content.length > MAX_RESULT_CHARS) content = `${content.slice(0, MAX_RESULT_CHARS)}… [cut: ask with narrower filters]`;
    return { id: call.id, name: call.name, isError: false, content, data };
  } catch (error) {
    const message =
      error instanceof ZodError
        ? `Invalid input: ${error.issues.map((i) => `${i.path.join(".") || "input"} ${i.message}`).join("; ")}`
        : error instanceof ToolError
          ? error.message
          : "The tool failed on the server.";
    if (!(error instanceof ToolError) && !(error instanceof ZodError)) console.error(`[ai] tool ${call.name} failed:`, error);
    return { id: call.id, name: call.name, isError: true, content: message, data: null };
  }
}
