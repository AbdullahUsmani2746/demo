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
// Phase 4: a route may be limited to some tools (ai_routes.tools, Admin → AI →
// Routing — "skills"): only those are sent, and the report catalogue of
// run_report is built only when run_report is one of them (compact = key and
// title only, ai_routes.catalog). forecast / what_if run the report engine
// (reports aiForecast / aiWhatIf) — offered only while ai.forecast / ai.whatIf
// are on and the person may open that report.
import { ZodError } from "zod";
import { listReportsTool, reportCatalogText, runReportTool } from "@/lib/ai/tools/reports";
import { findRecordsTool, getVoucherTool } from "@/lib/ai/tools/records";
import { searchHelpTool } from "@/lib/ai/tools/help";
import { biWhyTool } from "@/lib/ai/tools/bi";
import { approvalContextTool } from "@/lib/ai/tools/approvals";
import { prepareDraftTool } from "@/lib/ai/tools/drafts";
import { forecastTool, whatIfTool } from "@/lib/ai/tools/forecast";
import { allowedReports, ToolError } from "@/lib/ai/tools/shared";
import { aiFeature } from "@/lib/ai/features";
import { can } from "@/lib/auth/permissions";
import { AI_PERMS, AI_PHASE3_FEATURES, AI_PHASE4_FEATURES } from "@/lib/ai/catalog";

const TOOLS = [approvalContextTool, biWhyTool, findRecordsTool, forecastTool, getVoucherTool, listReportsTool, prepareDraftTool, runReportTool, searchHelpTool, whatIfTool].sort((a, b) => a.name.localeCompare(b.name));
const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

/** Tools offered only to some people: name → async (ctx) → boolean. */
const GATED = {
  [prepareDraftTool.name]: async (ctx) => {
    if (ctx.canDraft === undefined) ctx.canDraft = (await aiFeature(AI_PHASE3_FEATURES.draftFromChat)) && (await can(ctx.session, AI_PERMS.draft));
    return ctx.canDraft;
  },
  [forecastTool.name]: async (ctx) => (await aiFeature(AI_PHASE4_FEATURES.forecast)) && (await allowedReports(ctx)).has("aiForecast"),
  [whatIfTool.name]: async (ctx) => (await aiFeature(AI_PHASE4_FEATURES.whatIf)) && (await allowedReports(ctx)).has("aiWhatIf"),
};

/** Tool names a route may use: null = every tool (ai_routes.tools empty). */
export const routeToolSet = (route) => (Array.isArray(route?.tools) && route.tools.length ? new Set(route.tools) : null);

/**
 * The tool definitions for this person and route (run_report lists their
 * reports). Order fixed by name. ctx.allowedTools keeps the route's limit for
 * runTool (a model asking for a tool it was not given is refused).
 */
export async function toolDefsFor(ctx, route = null) {
  const allowed = routeToolSet(route);
  ctx.allowedTools = allowed;
  const offered = [];
  for (const t of TOOLS) {
    if (allowed && !allowed.has(t.name)) continue;
    if (!GATED[t.name] || (await GATED[t.name](ctx))) offered.push(t);
  }
  const compact = route?.catalog === "compact";
  // The catalogue (the largest part of the tool list) only when run_report is offered.
  const catalog = offered.some((t) => t.name === runReportTool.name) ? await reportCatalogText(ctx, { compact }) : "";
  const note = compact ? " (Compact list: filters are not shown — call list_reports with the report key when you need them.)" : "";
  return offered.map((t) => ({
    name: t.name,
    description: t.name === runReportTool.name ? `${t.description}${note}\n${catalog || "(none — this person may not open any report)"}` : t.description,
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
  if (name === "forecast") return `Working out the ${input?.by === "customer" ? "customer" : "item"} sales forecast…`;
  if (name === "what_if") return "Working out the what-if estimate…";
  return `Using ${name}…`;
}

const MAX_RESULT_CHARS = 24_000;

/** Run one tool call → { id, name, content (string), isError, data }. */
export async function runTool(call, ctx) {
  const tool = BY_NAME.get(call.name);
  if (tool && GATED[tool.name] && !(await GATED[tool.name](ctx))) return { id: call.id, name: call.name, isError: true, content: `The tool "${call.name}" is not available to this person.`, data: null };
  if (!tool) return { id: call.id, name: call.name, isError: true, content: `Unknown tool "${call.name}".`, data: null };
  if (ctx.allowedTools && !ctx.allowedTools.has(tool.name)) {
    return { id: call.id, name: call.name, isError: true, content: `The tool "${call.name}" is not offered for this kind of question.`, data: null };
  }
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
