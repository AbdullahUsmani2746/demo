// lib/ai/tools/reports.js — list_reports and run_report: the assistant reads
// figures ONLY through the report engine (/api/reports/[reportType], CLAUDE.md
// rule 6), as the signed-in person. The list of reports comes from
// components/Reports/config.js at run time, filtered by the person's
// permissions — a new report appears here with no change to this file.
import { z } from "zod";
import { voucherHref } from "@/lib/vouchers/voucherLink";
import { allowedReports, internalGet, mask, plain, toDMY, ToolError } from "@/lib/ai/tools/shared";

const filterKind = (f) => {
  if (f.type === "date") return "date YYYY-MM-DD";
  if (f.type === "select" || f.type === "multiselect") {
    if (Array.isArray(f.options) && f.options.length && typeof f.options[0] === "object") {
      return `one of ${f.options.slice(0, 12).map((o) => o.value).join(" | ")}`;
    }
    if (f.valueKey) return `code (${f.valueKey}) — find it with find_records`;
    return "value";
  }
  if (f.type === "checkbox" || f.type === "boolean") return "true | false";
  return f.type || "text";
};

// The find_records kind behind a code filter, read from the picker's own endpoint.
const RECORD_KIND_BY_ENDPOINT = [
  [/customer/i, "customer"],
  [/vendor/i, "vendor"],
  [/acno|accounts/i, "account"],
  [/items|products/i, "item"],
  [/godowns/i, "godown"],
];
const endpointText = (f) => (typeof f.apiEndpoint === "string" ? f.apiEndpoint : "");

/**
 * Compact per-filter hint for the run_report catalogue, so one call is enough
 * without list_reports: "date" · a find_records kind (customer, vendor,
 * account, item, godown) for codes · "code" for other pickers (list_reports
 * has them) · "a|b|c" for small fixed lists · "y/n" for ticks. Pure and
 * stable per report, so the provider's prompt cache keeps hitting.
 */
export function filterHint(f) {
  if (f.type === "date") return "date";
  if (f.type === "checkbox" || f.type === "boolean") return "y/n";
  if (f.type === "select" || f.type === "multiselect" || f.type === "normalSelect") {
    if (Array.isArray(f.options) && f.options.length && typeof f.options[0] === "object") {
      const vals = f.options.map((o) => String(o?.value ?? "")).filter((v) => v !== "");
      return vals.length && vals.length <= 6 && vals.join("|").length <= 60 ? vals.join("|") : "option";
    }
    const hit = RECORD_KIND_BY_ENDPOINT.find(([rx]) => rx.test(endpointText(f)));
    if (hit) return hit[1];
    return f.valueKey || f.apiEndpoint ? "code" : "";
  }
  return "";
}

const shortFilters = (cfg) =>
  (cfg.filters || [])
    .slice(0, 8)
    .map((f) => {
      const hint = filterHint(f);
      return `${f.name}${f.required ? "*" : ""}${hint ? `:${hint}` : ""}`;
    })
    .join(", ");

/**
 * The run_report description: every report this person may open — with each
 * report's filters (full), or key and title only (compact, phase 4: a route
 * set to "compact" on Admin → AI → Routing; about a third of the tokens).
 */
export async function reportCatalogText(ctx, { compact = false } = {}) {
  const reports = await allowedReports(ctx);
  const title = (key, cfg) => (typeof cfg.title === "string" ? cfg.title : key);
  const lines = [...reports.entries()].map(([key, cfg]) => (compact ? `- ${key}: ${title(key, cfg)}` : `- ${key}: ${title(key, cfg)} [${shortFilters(cfg)}]`));
  return lines.join("\n");
}
function defaultOf(f) {
  const d = typeof f.default === "function" ? f.default() : f.default;
  if (d == null || d === "") return null;
  if (d instanceof Date) return toDMY(d);
  if (typeof d === "object") return d.value === "" || d.value == null ? null : String(d.value);
  return String(d);
}

const RunInput = z
  .object({
    report: z.string().min(1).max(80),
    filters: z.array(z.object({ name: z.string().min(1).max(60), value: z.string().max(300) }).strict()).max(20).optional(),
    search: z.string().max(100).optional(),
  })
  .strict();

const ListInput = z
  .object({
    search: z.string().max(100).optional(),
    report: z.string().max(80).optional(),
  })
  .strict();

/**
 * Run a report through the report engine as the person (cookies forwarded):
 * the filters checked against the report's own list (unknown ones ignored,
 * dates → dd-MM-yyyy, defaults filled in, required ones enforced).
 *   filters: [{ name, value }] or { name: value }
 * → { cfg, body, given (Map), ignored, link }. Shared by run_report and the
 * Explain facts (lib/ai/explain.js).
 */
export async function fetchReport(ctx, report, filters, { limit = 25, page = 1, search } = {}) {
  const reports = await allowedReports(ctx);
  const cfg = reports.get(report);
  if (!cfg) throw new ToolError(`Report "${report}" does not exist or is not available to this person. Use list_reports.`);
  const list = Array.isArray(filters) ? filters : Object.entries(filters || {}).map(([name, value]) => ({ name, value: value == null ? "" : String(value) }));
  const known = new Map((cfg.filters || []).map((f) => [f.name, f]));
  const given = new Map();
  const ignored = [];
  for (const { name, value } of list) {
    if (!known.has(name)) ignored.push(name);
    else if (value !== "") given.set(name, known.get(name).type === "date" ? toDMY(value) : value);
  }
  for (const f of cfg.filters || []) {
    if (!given.has(f.name)) {
      const d = defaultOf(f);
      if (d != null) given.set(f.name, d);
    }
  }
  const missing = (cfg.filters || []).filter((f) => f.required && !given.has(f.name)).map((f) => f.name);
  if (missing.length) throw new ToolError(`Required filter(s) missing: ${missing.join(", ")}. Call list_reports with report "${report}" for their values.`);

  const qs = new URLSearchParams(given);
  const link = `/accounting/reports/${report}?${qs.toString()}`;
  qs.set("page", String(page));
  qs.set("limit", String(limit));
  if (search) qs.set("search", search);
  const body = await internalGet(ctx, `/api/reports/${encodeURIComponent(report)}?${qs.toString()}`);
  return { cfg, body, given, ignored, link };
}

export const listReportsTool = {
  name: "list_reports",
  description:
    "List the ERP reports this person may open. With `report` = a report key: that report's description, every filter (name, type, required, allowed values) and its columns. " +
    "With `search`: reports whose key or title contains the words. Use it before run_report when you are not sure of a report's filters.",
  input_schema: {
    type: "object",
    properties: {
      search: { type: "string", description: "Words to find in report keys / titles" },
      report: { type: "string", description: "One report key for its full filter list" },
    },
    additionalProperties: false,
  },
  validate: (input) => ListInput.parse(input ?? {}),
  async run(input, ctx) {
    const reports = await allowedReports(ctx);
    if (input.report) {
      const cfg = reports.get(input.report);
      if (!cfg) throw new ToolError(`Report "${input.report}" does not exist or is not available to this person.`);
      return {
        report: input.report,
        title: cfg.title,
        description: cfg.description || null,
        filters: (cfg.filters || []).map((f) => ({
          name: f.name,
          label: typeof f.label === "string" ? f.label : f.name,
          type: filterKind(f),
          required: Boolean(f.required),
          default: defaultOf(f),
        })),
        columns: (cfg.columns || []).map((c) => c.headerName || c.field).filter((x) => typeof x === "string").slice(0, 40),
      };
    }
    const words = String(input.search || "").toLowerCase().split(/\s+/).filter(Boolean);
    const rows = [...reports.entries()]
      .filter(([key, cfg]) => !words.length || words.every((w) => `${key} ${cfg.title || ""} ${cfg.description || ""}`.toLowerCase().includes(w)))
      .slice(0, 60)
      .map(([key, cfg]) => ({ report: key, title: cfg.title, description: cfg.description ? String(cfg.description).slice(0, 160) : null }));
    return { count: rows.length, reports: rows };
  },
};

export const runReportTool = {
  name: "run_report",
  // The catalogue of reports is appended per person (lib/ai/tools/index.js).
  description:
    "Run one ERP report exactly as the person would on screen (their permissions, data scope and settings apply) and get its summary, first rows and total row count. " +
    "Give the report key and its filters as name/value pairs; dates as YYYY-MM-DD; codes (account, item, godown …) from find_records. " +
    "Filters marked * are required; missing ones take the report's default. After a filter's name: date = YYYY-MM-DD; customer / vendor / account / item / godown = " +
    "a code from find_records of that kind; a|b|c = one of those values; y/n = true or false; code / option = see list_reports. " +
    "Call run_report straight away when the filters listed are enough; list_reports only when they are not. " +
    "Reports available to this person (key: title [filters]):",
  input_schema: {
    type: "object",
    properties: {
      report: { type: "string", description: "Report key, e.g. sale, stock, accountLedger" },
      filters: {
        type: "array",
        description: "Filters as name/value pairs",
        items: {
          type: "object",
          properties: { name: { type: "string" }, value: { type: "string" } },
          required: ["name", "value"],
          additionalProperties: false,
        },
      },
      search: { type: "string", description: "Optional text to search the report rows for" },
    },
    required: ["report"],
    additionalProperties: false,
  },
  validate: (input) => RunInput.parse(input ?? {}),
  async run(input, ctx) {
    const { cfg, body, given, ignored, link } = await fetchReport(ctx, input.report, input.filters || [], {
      limit: ctx.settings.maxRowsPerTool,
      search: input.search,
    });
    const maxRows = ctx.settings.maxRowsPerTool;
    const columns = (body?.config?.columns || cfg.columns || []).filter((c) => c && c.field && c.hide !== true);
    const extra = (body?.config?.extraColumns || []).filter((c) => c && c.field);
    const cols = [...columns, ...extra].slice(0, 30);
    const rows = Array.isArray(body?.data) ? body.data.slice(0, maxRows) : [];
    // A table, not one object per row: the column names go once (fewer tokens
    // per question), and columns empty on every row shown are left out.
    // Masked fields (Settings → aiSettings.maskFields) by column name or field — mask() below sees only the table.
    const masked = cols.map((c) => {
      const probe = { [c.field]: 1, [typeof c.headerName === "string" ? c.headerName : c.field]: 1 };
      return Object.values(mask(probe, ctx.settings.maskFields)).includes("•••");
    });
    const cells = rows.map((r) => cols.map((c, i) => {
      const v = plain(r[c.field]);
      return masked[i] && v !== null && v !== "" ? "•••" : v;
    }));
    const keep = cols.map((_, i) => cells.some((row) => row[i] !== null && row[i] !== ""));
    const header = cols.filter((_, i) => keep[i]).map((c) => (typeof c.headerName === "string" ? c.headerName : c.field));
    const hasType = rows.some((r) => r.row_type);
    const hrefs = rows.map((r) => (r.tran_id && r.tran_code ? voucherHref(r) : null));
    const hasHref = hrefs.some(Boolean);
    const shaped = cells.map((row, n) => [
      ...row.filter((_, i) => keep[i]).map((v) => (v === "" ? null : v)),
      ...(hasType ? [rows[n].row_type || null] : []),
      ...(hasHref ? [hrefs[n]] : []),
    ]);
    const columnNames = [...header, ...(hasType ? ["row_type"] : []), ...(hasHref ? ["open"] : [])];
    const total = Number(body?.pagination?.total ?? rows.length);
    const title = typeof cfg.title === "string" ? cfg.title : input.report;
    ctx.sources.push({ type: "report", label: title, href: link, filters: Object.fromEntries(given) });
    return mask(
      {
        report: input.report,
        title,
        filters_used: Object.fromEntries(given),
        ...(ignored.length ? { ignored_filters: ignored } : {}),
        summary: body?.summary && typeof body.summary === "object" ? body.summary : null,
        total_rows: total,
        rows_shown: shaped.length,
        ...(total > shaped.length ? { note: `Only the first ${shaped.length} of ${total} rows are shown; the full report is at the link.` } : {}),
        columns: columnNames,
        rows: shaped,
        link,
      },
      ctx.settings.maskFields,
    );
  },
};
