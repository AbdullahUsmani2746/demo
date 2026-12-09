// lib/ai/explain.js — the Explain button (feature ai.explain). SERVER ONLY.
//
// The ERP works out the FACTS, as the person (their cookies — permissions, data
// scope and "Hide off books" apply exactly as on screen):
//   report  the same report again, the period before of the same length
//           (lib/bi/periods.js), totals of its figure columns, the biggest
//           rises / falls by the report's identity columns, and the picked row
//           (lib/ai/explainCompare.js)
//   bi      the dashboard's own "Why did it change?" (bi_why → breakdownChange)
//           by up to two fields
// explainFacts() → { facts, markdown, links } is shown as it is (no AI needed);
// explainSeed() → the same tool calls for the chat (lib/ai/chat.js), so the
// model starts with their results and the figure check knows them.
import { z } from "zod";
import { fetchReport, runReportTool } from "@/lib/ai/tools/reports";
import { mask, ToolError } from "@/lib/ai/tools/shared";
import { biWhy } from "@/lib/ai/tools/bi";
import { compareReportRows, compareSummaries } from "@/lib/ai/explainCompare";
import { customPeriod, dayKey, fromDayKey, parsePeriod } from "@/lib/bi/periods";

const cell = z.union([z.string().max(300), z.number(), z.boolean(), z.null()]);

export const ExplainContext = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("report"),
      report: z.string().min(1).max(80),
      title: z.string().max(200).optional(),
      filters: z.record(z.string().max(60), z.string().max(500)).optional(),
      row: z.record(z.string().max(80), cell).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("bi"),
      dashboardId: z.number().int().positive(),
      questionId: z.number().int().positive(),
      period: z.string().min(2).max(40),
      name: z.string().max(200).optional(),
      field: z.string().max(80).optional(),
      filters: z.array(z.object({ field: z.string().max(80) }).passthrough()).max(20).optional(),
    })
    .strict(),
]);

/** The question the panel asks for a context (also the chat's question). */
export function explainQuestion(c) {
  if (c.kind === "bi") return `Explain why "${c.name || "this figure"}" changed in this period on my dashboard: what changed, the biggest contributors with their figures.`;
  const what = c.title || c.report;
  if (c.row && Object.keys(c.row).length) return `Explain this row of the ${what} report against the period before: what changed and why, with figures.`;
  return `Explain the ${what} report for these filters against the period before: what changed, the biggest contributors with their figures.`;
}

// ── dates ────────────────────────────────────────────────────────────────────
/** "2026-12-01" / "01-12-2026" → local Date, else null. */
function toDate(v) {
  const s = String(v ?? "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return fromDayKey(`${m[1]}-${m[2]}-${m[3]}`);
  m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(s);
  if (m) return fromDayKey(`${m[3]}-${m[2]}-${m[1]}`);
  return null;
}

/** The period before [from, to] of the same length; whole calendar months stay months. */
export function previousRange(from, to) {
  const lastOfMonth = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  if (from.getDate() === 1 && to.getDate() === lastOfMonth(to) && from <= to) {
    const months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth()) + 1;
    const pf = new Date(from.getFullYear(), from.getMonth() - months, 1);
    const pt = new Date(from.getFullYear(), from.getMonth(), 0);
    return { from: pf, to: pt };
  }
  // parsePeriod refuses a range ending after "now": read it as of its own end.
  const now = new Date(Math.max(Date.now(), to.getTime() + 1));
  const p = parsePeriod(customPeriod(from, to), now);
  return p ? { from: p.prev.from, to: p.prev.to } : null;
}

/** The report's from / to date filters, if it has a period. */
function periodFilters(cfg) {
  const dates = (cfg.filters || []).filter((f) => f.type === "date");
  const from = dates.find((f) => /from|start/i.test(f.name));
  const to = dates.find((f) => /(^|[^a-z])to|end|till|upto/i.test(f.name) && f !== from) || dates.find((f) => /to$/i.test(f.name) && f !== from);
  return from && to ? { from: from.name, to: to.name } : null;
}

function resolveLayout(cfg, filters) {
  try {
    return typeof cfg.layout === "function" ? cfg.layout(filters) : cfg.layout || null;
  } catch {
    return null;
  }
}
function resolveColumns(cfg, body, filters) {
  if (Array.isArray(body?.config?.columns) && body.config.columns.length) return body.config.columns;
  try {
    return typeof cfg.getColumns === "function" ? cfg.getColumns(filters) : cfg.columns || [];
  } catch {
    return cfg.columns || [];
  }
}

// ── report ───────────────────────────────────────────────────────────────────
async function reportFacts(ctx, c) {
  const maxRows = ctx.settings.explain.maxRows;
  const top = ctx.settings.explain.topContributors;
  const filters = { ...(c.filters || {}) };
  const cur = await fetchReport(ctx, c.report, filters, { limit: maxRows });
  const cfg = cur.cfg;
  const given = Object.fromEntries(cur.given);
  const pf = periodFilters(cfg);
  let prev = null;
  let range = null;
  let prevRange = null;
  if (pf) {
    const from = toDate(cur.given.get(pf.from));
    const to = toDate(cur.given.get(pf.to));
    if (from && to && from <= to) {
      range = { from: dayKey(from), to: dayKey(to) };
      const p = previousRange(from, to);
      if (p) {
        prevRange = { from: dayKey(p.from), to: dayKey(p.to) };
        prev = await fetchReport(ctx, c.report, { ...given, [pf.from]: prevRange.from, [pf.to]: prevRange.to }, { limit: maxRows });
      }
    }
  }
  const curRows = Array.isArray(cur.body?.data) ? cur.body.data : [];
  const prevRows = prev && Array.isArray(prev.body?.data) ? prev.body.data : null;
  const total = Number(cur.body?.pagination?.total ?? curRows.length);
  const prevTotal = prev ? Number(prev.body?.pagination?.total ?? prevRows.length) : null;
  const cmp = compareReportRows({
    columns: resolveColumns(cfg, cur.body, given),
    layout: resolveLayout(cfg, given),
    current: curRows,
    previous: prevRows,
    top,
    row: c.row || null,
  });
  const title = typeof cfg.title === "string" ? cfg.title : c.report;
  const facts = mask(
    {
      report: c.report,
      title,
      filters_used: given,
      period: range,
      previous_period: prevRange,
      rows: { current: total, previous: prevTotal, compared_current: curRows.length, compared_previous: prevRows ? prevRows.length : null },
      ...(total > curRows.length || (prevTotal ?? 0) > (prevRows?.length ?? 0)
        ? { note: `Only the first ${maxRows} rows of each period were compared; open the report for the rest.` }
        : {}),
      summary: compareSummaries(cur.body?.summary, prev?.body?.summary),
      totals: cmp.totals,
      contributors: cmp.contributors,
      picked_row: cmp.row,
    },
    ctx.settings.maskFields,
  );
  const links = [{ label: `${title}${range ? ` (${range.from} – ${range.to})` : ""}`, href: cur.link }];
  if (prev) links.push({ label: `${title} (${prevRange.from} – ${prevRange.to})`, href: prev.link });
  return { facts, links, prevFilters: prev ? { ...given, [pf.from]: prevRange.from, [pf.to]: prevRange.to } : null, given };
}

// ── dashboard figure ─────────────────────────────────────────────────────────
async function biFacts(ctx, c) {
  const first = await biWhy(ctx, { dashboard_id: c.dashboardId, question_id: c.questionId, period: c.period, field: c.field, filters: c.filters || [] });
  const breakdowns = [first];
  const second = first.other_fields?.[0];
  if (second && !c.field) {
    try {
      breakdowns.push(await biWhy(ctx, { dashboard_id: c.dashboardId, question_id: c.questionId, period: c.period, field: second.key, filters: c.filters || [] }));
    } catch {
      /* one breakdown is enough */
    }
  }
  const facts = {
    figure: c.name || null,
    measure: first.measure,
    period: first.period,
    previous_period: first.previous,
    total: first.total,
    breakdowns: breakdowns.map((b) => ({ by: b.by, rises: b.rises.slice(0, ctx.settings.explain.topContributors), falls: b.falls.slice(0, ctx.settings.explain.topContributors) })),
  };
  return { facts, links: [{ label: "Dashboard", href: `/dashboard/insights?id=${c.dashboardId}&period=${encodeURIComponent(c.period)}` }], breakdowns };
}

/** The facts of a context, worked out by the ERP. */
export async function explainFacts(ctx, context) {
  const c = ExplainContext.parse(context);
  const out = c.kind === "bi" ? await biFacts(ctx, c) : await reportFacts(ctx, c);
  return { kind: c.kind, question: explainQuestion(c), facts: out.facts, links: out.links, markdown: factsMarkdown(c.kind, out.facts, out.links) };
}

/**
 * For the chat: the tool calls the answer starts from (run as the person) and
 * the computed comparison. → { calls: [{ id, name, input }], results: [{ id, name, content, isError, data }], facts }
 */
export async function explainSeed(ctx, context) {
  const c = ExplainContext.parse(context);
  const calls = [];
  const results = [];
  const add = (name, input, data) => {
    const id = `toolu_explain_${calls.length + 1}`;
    calls.push({ id, name, input });
    let content = JSON.stringify(data);
    if (content.length > 24_000) content = `${content.slice(0, 24_000)}… [cut]`;
    results.push({ id, name, content, isError: false, data });
  };
  if (c.kind === "bi") {
    const { facts, breakdowns } = await biFacts(ctx, c);
    breakdowns.forEach((b, i) =>
      add("bi_why", { dashboard_id: c.dashboardId, question_id: c.questionId, period: c.period, field: b.by_key, filters: c.filters || [] }, b),
    );
    return { calls, results, facts, question: explainQuestion(c) };
  }
  const { facts, prevFilters, given } = await reportFacts(ctx, c);
  const asList = (obj) => Object.entries(obj).map(([name, value]) => ({ name, value: String(value) }));
  const runInput = (f) => ({ report: c.report, filters: asList(f) });
  add("run_report", runInput(given), await runReportTool.run(runReportTool.validate(runInput(given)), ctx));
  if (prevFilters) add("run_report", runInput(prevFilters), await runReportTool.run(runReportTool.validate(runInput(prevFilters)), ctx));
  return { calls, results, facts, question: explainQuestion(c) };
}

// ── facts as text (shown as they are; no AI) ─────────────────────────────────
const fmt = (n) => (n == null || n === "" ? "–" : typeof n === "number" ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(n));
const signed = (n) => (n == null ? "–" : `${n > 0 ? "+" : ""}${fmt(n)}`);
const pctText = (p) => (p == null ? "" : ` (${p > 0 ? "+" : ""}${fmt(p)}%)`);
const esc = (s) => String(s ?? "").replace(/\|/g, "/").replace(/\n/g, " ");

function moverTable(list, { withPrev = true } = {}) {
  if (!list?.length) return "";
  const head = withPrev ? "| | This period | Before | Change |\n|---|---:|---:|---:|" : "| | Figure | Share |\n|---|---:|---:|";
  const lines = list.map((x) =>
    withPrev ? `| ${esc(x.name)} | ${fmt(x.current)} | ${fmt(x.previous)} | ${signed(x.change)} |` : `| ${esc(x.name)} | ${fmt(x.current)} | ${x.share_pct == null ? "" : `${fmt(x.share_pct)}%`} |`,
  );
  return `${head}\n${lines.join("\n")}`;
}

export function factsMarkdown(kind, f, links = []) {
  const out = [];
  if (kind === "bi") {
    out.push(`**${f.figure || f.measure || "Figure"}** — ${f.period ? `${f.period.from} – ${f.period.to}` : ""} against ${f.previous_period ? `${f.previous_period.from} – ${f.previous_period.to}` : "the period before"}`);
    out.push(`Now **${fmt(f.total?.current)}**, before ${fmt(f.total?.previous)}: ${signed(f.total?.change)}${pctText(f.total?.change_pct)}.`);
    for (const b of f.breakdowns || []) {
      if (b.rises?.length) out.push(`**Biggest rises by ${b.by}**\n\n${moverTable(b.rises)}`);
      if (b.falls?.length) out.push(`**Biggest falls by ${b.by}**\n\n${moverTable(b.falls)}`);
    }
  } else {
    out.push(`**${f.title}**${f.period ? ` — ${f.period.from} – ${f.period.to}` : ""}${f.previous_period ? ` against ${f.previous_period.from} – ${f.previous_period.to}` : ""}`);
    if (f.picked_row) {
      out.push(`**Row: ${esc(f.picked_row.name)}**${f.picked_row.found_in_previous === false ? " (not in the period before)" : ""}`);
      out.push(
        f.picked_row.figures
          .map((x) => `- ${x.measure}: ${fmt(x.current)}${x.previous != null ? `, before ${fmt(x.previous)} → ${signed(x.change)}${pctText(x.change_pct)}` : ""}`)
          .join("\n"),
      );
    }
    if (f.totals?.length) {
      out.push(
        "**Totals**\n" +
          f.totals.map((x) => `- ${x.measure}: ${fmt(x.current)}${x.previous != null ? `, before ${fmt(x.previous)} → ${signed(x.change)}${pctText(x.change_pct)}` : ""}`).join("\n"),
      );
    }
    const c = f.contributors;
    if (c?.rises?.length) out.push(`**Biggest rises in ${c.measure} by ${c.by}**\n\n${moverTable(c.rises)}`);
    if (c?.falls?.length) out.push(`**Biggest falls in ${c.measure} by ${c.by}**\n\n${moverTable(c.falls)}`);
    if (c?.largest?.length) out.push(`**Largest ${c.measure} by ${c.by}**\n\n${moverTable(c.largest, { withPrev: false })}`);
    if (!f.previous_period) out.push("_This report has no period to compare with; the largest rows are shown._");
    if (f.note) out.push(`_${f.note}_`);
  }
  if (links.length) out.push(links.map((l) => `[${esc(l.label)}](${l.href})`).join(" · "));
  return out.filter(Boolean).join("\n\n");
}

export { ToolError };
