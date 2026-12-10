// lib/ai/tools/forecast.js — forecast and what_if (phase 4, features
// ai.forecast / ai.whatIf). READ-ONLY and the ERP does the arithmetic: both run
// a report through the report engine as the person (aiForecast / aiWhatIf,
// lib/ai/forecast.js / lib/ai/whatIf.js) — their permissions, data scope and
// Hide off books apply — and the model only words the figures returned.
import { z } from "zod";
import { fetchReport } from "@/lib/ai/tools/reports";
import { mask, plain } from "@/lib/ai/tools/shared";
import { WHAT_IF_KINDS } from "@/lib/ai/whatIf";

const code = z.union([z.string().max(40), z.number()]).transform((v) => String(v).trim()).optional();

const ForecastInput = z
  .object({
    by: z.enum(["item", "customer"]),
    item: code,
    customer: code,
    category: code,
    months_ahead: z.coerce.number().int().min(1).max(3).optional(),
  })
  .strict();

const WhatIfInput = z
  .object({
    kind: z.enum(WHAT_IF_KINDS.map((k) => k.kind)),
    percent: z.coerce.number().min(-90).max(500).optional(),
    days: z.coerce.number().int().min(-365).max(365).optional(),
    item: code,
    category: code,
    customer: code,
    base_months: z.coerce.number().int().min(1).max(12).optional(),
  })
  .strict();

/** Report rows → compact objects with only the fields named. */
const pick = (rows, fields, max) => rows.slice(0, max).map((r) => Object.fromEntries(fields.filter((f) => r[f] !== undefined && r[f] !== null && r[f] !== "").map((f) => [f, plain(r[f])])));

export const forecastTool = {
  name: "forecast",
  description:
    "Sales forecast worked out by the ERP (Sales Forecast report): the next 1–3 months of sales quantity per item (by=item) or sales amount per " +
    "customer (by=customer), with a low–high range and the method (3-month average, trend, seasonal index). Optional item (item code from " +
    "find_records kind item), customer (code from find_records kind customer), category id. Quote its figures and its method; never make up a forecast.",
  input_schema: {
    type: "object",
    properties: {
      by: { type: "string", enum: ["item", "customer"] },
      item: { type: "string", description: "Item code (find_records kind item → code)" },
      customer: { type: "string", description: "Customer code (find_records kind customer → code)" },
      category: { type: "string", description: "Item category id (optional)" },
      months_ahead: { type: "integer", minimum: 1, maximum: 3 },
    },
    required: ["by"],
    additionalProperties: false,
  },
  validate: (input) => ForecastInput.parse(input ?? {}),
  async run(input, ctx) {
    const filters = { by: input.by, ...(input.months_ahead ? { ahead: String(input.months_ahead) } : {}) };
    if (input.item) filters.item = input.item;
    if (input.customer) filters.customer = input.customer;
    if (input.category) filters.category = input.category;
    const { body, link } = await fetchReport(ctx, "aiForecast", filters, { limit: ctx.settings.maxRowsPerTool });
    const rows = Array.isArray(body?.data) ? body.data : [];
    ctx.sources.push({ type: "report", label: "Sales Forecast", href: link });
    const fields = ["code", "name", "unit", "measure", "last_month", "avg_last3", "m1_month", "m1", "m1_low", "m1_high", "m2_month", "m2", "m2_low", "m2_high", "m3_month", "m3", "m3_low", "m3_high", "total_next", "last_year_same", "method"];
    return mask(
      {
        report: "aiForecast",
        title: "Sales Forecast",
        note: "Worked out by the ERP from monthly sales history; an estimate, with an ≈80% low–high range.",
        summary: body?.summary || null,
        total_rows: Number(body?.pagination?.total ?? rows.length),
        rows: pick(rows, fields, ctx.settings.maxRowsPerTool),
        link,
      },
      ctx.settings.maskFields,
    );
  },
};

export const whatIfTool = {
  name: "what_if",
  description:
    "What-if estimate worked out by the ERP (What-if Estimate report) on the average month of recent sales, cost and gross margin: " +
    "kind price (selling price changes by percent), purchase_rate (cost rate changes by percent), sales_qty (quantity changes by percent), " +
    "payment_days (customers pay `days` later; minus = earlier → cash tied up / freed). Optional item / customer code (find_records), category id, " +
    "base_months. Explain the before / after figures and state the assumption it returns; it is an estimate, nothing is changed.",
  input_schema: {
    type: "object",
    properties: {
      kind: { type: "string", enum: WHAT_IF_KINDS.map((k) => k.kind) },
      percent: { type: "number", description: "Change in percent, e.g. 5 or -10 (price, purchase_rate, sales_qty)" },
      days: { type: "integer", description: "Days later (payment_days); minus = earlier" },
      item: { type: "string" },
      category: { type: "string" },
      customer: { type: "string" },
      base_months: { type: "integer", minimum: 1, maximum: 12 },
    },
    required: ["kind"],
    additionalProperties: false,
  },
  validate: (input) => WhatIfInput.parse(input ?? {}),
  async run(input, ctx) {
    const filters = { kind: input.kind, percent: String(input.percent ?? 0), days: String(input.days ?? 0) };
    if (input.base_months) filters.months = String(input.base_months);
    if (input.item) filters.item = input.item;
    if (input.category) filters.category = input.category;
    if (input.customer) filters.customer = input.customer;
    const { body, link } = await fetchReport(ctx, "aiWhatIf", filters, { limit: ctx.settings.maxRowsPerTool });
    const rows = Array.isArray(body?.data) ? body.data : [];
    ctx.sources.push({ type: "report", label: "What-if Estimate", href: link });
    const fields =
      input.kind === "payment_days"
        ? ["code", "name", "sales", "daily_sales", "cash_effect"]
        : ["code", "name", "qty", "qty_new", "sales", "sales_new", "cost", "cost_new", "margin", "margin_new", "margin_change", "margin_pct", "margin_pct_new"];
    return mask(
      {
        report: "aiWhatIf",
        title: "What-if Estimate",
        summary: body?.summary || null,
        total_rows: Number(body?.pagination?.total ?? rows.length),
        largest_changes: pick(rows, fields, ctx.settings.maxRowsPerTool),
        link,
      },
      ctx.settings.maskFields,
    );
  },
};
