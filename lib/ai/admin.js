// lib/ai/admin.js — Admin → AI: the tables the assistant runs on, edited as
// data (right ai.manage). One CRUD shape for providers, models, routes and
// budgets: zod-validated, written through `prisma` (audited, rule 10), the
// registry cache cleared after each change. API keys are never returned: a
// key saved on the screen is stored encrypted (lib/ai/secrets.js, PUT
// /api/ai/admin/providers/[id]/key) and only "set · ends with …last4 · by ·
// when" and the source in use are shown (providerPublic drops api_key_enc).
import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { aiRoute, idParam, jsonBody } from "@/lib/ai/route";
import { AI_BUDGET_SCOPES, AI_CATALOG_MODES, AI_EFFORTS, AI_PERMS, AI_PROVIDER_KINDS, AI_TIERS, AI_TOOL_NAMES, keyEnvError } from "@/lib/ai/catalog";
import { clearRegistry, KEY_SOURCES, modelView, providerKeyStatus, providerPublic } from "@/lib/ai/registry";
import { FINDING_SEVERITIES } from "@/lib/ai/catalog";
import { resolveWatchParams, WATCH_KINDS, watchKind } from "@/lib/ai/watch/kinds";

const code = z.string().trim().min(1).max(40).regex(/^[a-z0-9_.-]+$/i, "letters, digits, _ . - only");
const money = z.coerce.number().min(0).max(100000);

export const ENTITIES = {
  providers: {
    model: "aiProvider",
    label: "provider",
    orderBy: [{ id: "asc" }],
    schema: z
      .object({
        code,
        name: z.string().trim().min(1).max(100),
        kind: z.enum(AI_PROVIDER_KINDS.map((k) => k.value)),
        base_url: z
          .string()
          .trim()
          .max(500)
          .nullable()
          .optional()
          .transform((v) => v || null)
          .refine((v) => !v || /^https?:\/\/[^\s]+$/i.test(v), "must start with http:// or https://"),
        api_key_env: z.string().trim().max(80).default(""),
        key_source: z.enum(KEY_SOURCES).default("auto"),
        // Phase 4: a local / private server (routes marked "private only") and the batch API price cut (0.5 = half).
        is_local: z.boolean().default(false),
        batch_discount: z.coerce.number().min(0).max(1).default(0),
        is_active: z.boolean().default(true),
      })
      .strict()
      .superRefine((v, c) => {
        // A key kept only in the database needs no env variable; otherwise its name must be a valid one.
        if (v.key_source === "database" && !v.api_key_env) return;
        const e = keyEnvError(v.api_key_env);
        if (e) c.addIssue({ code: z.ZodIssueCode.custom, path: ["api_key_env"], message: e });
      }),
    view: (r) => ({ ...providerPublic(r), batch_discount: Number(r.batch_discount) || 0, ...providerKeyStatus(r) }),
    async decorate(rows) {
      const ids = [...new Set(rows.map((r) => r.api_key_set_by).filter(Boolean))];
      if (!ids.length) return rows;
      const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } });
      const nameOf = new Map(users.map((u) => [u.id, u.name || u.email]));
      return rows.map((r) => ({ ...r, api_key_set_by_name: r.api_key_set_by ? nameOf.get(r.api_key_set_by) || r.api_key_set_by : null }));
    },
    async inUse(id) {
      const n = await prisma.aiModel.count({ where: { provider_id: id } });
      return n ? `${n} model(s) use this provider — remove or move them first, or switch the provider off.` : null;
    },
  },
  models: {
    model: "aiModel",
    label: "model",
    orderBy: [{ sort_order: "asc" }, { id: "asc" }],
    // The key fields are read only to work out "ready"; the view drops api_key_enc.
    include: { provider: { select: { id: true, code: true, name: true, kind: true, api_key_env: true, is_active: true, key_source: true, api_key_enc: true, api_key_last4: true } } },
    schema: z
      .object({
        provider_id: z.coerce.number().int().positive(),
        model_id: z.string().trim().min(1).max(120),
        label: z.string().trim().min(1).max(100),
        tier: z.enum(AI_TIERS),
        input_cost_per_m: money,
        output_cost_per_m: money,
        cached_input_cost_per_m: money.default(0),
        max_output_tokens: z.coerce.number().int().min(16).max(200000),
        context_tokens: z.coerce.number().int().min(0).max(10000000).nullable().optional(),
        supports_tools: z.boolean().default(true),
        supports_vision: z.boolean().default(false),
        effort: z.enum(AI_EFFORTS).nullable().optional().or(z.literal("").transform(() => null)),
        is_active: z.boolean().default(true),
        sort_order: z.coerce.number().int().min(0).max(100000).default(0),
      })
      .strict(),
    view: (r) => ({
      ...modelView(r),
      provider: providerPublic(r.provider),
      provider_ready: r.provider ? providerKeyStatus(r.provider).ready : false,
      provider_reason: r.provider ? providerKeyStatus(r.provider).reason : null,
    }),
    async inUse(id) {
      const routes = await prisma.aiRoute.findMany({ where: { model_ids: { has: id } }, select: { code: true } });
      return routes.length ? `Used by route(s) ${routes.map((r) => r.code).join(", ")} — take it out of them first, or switch the model off.` : null;
    },
  },
  routes: {
    model: "aiRoute",
    label: "route",
    orderBy: [{ priority: "asc" }, { id: "asc" }],
    schema: z
      .object({
        code,
        label: z.string().trim().min(1).max(100),
        description: z.string().trim().max(2000).default(""),
        keywords: z.array(z.string().trim().min(1).max(60)).max(200).default([]).transform((a) => [...new Set(a.map((k) => k.toLowerCase()))]),
        priority: z.coerce.number().int().min(0).max(100000).default(100),
        model_ids: z.array(z.coerce.number().int().positive()).max(10).default([]),
        max_tool_rounds: z.coerce.number().int().min(0).max(20).default(6),
        // Phase 4: the tools this route may use (none ticked = every tool), how run_report lists
        // the reports, words added to the instructions for this route, and "private only".
        tools: z.array(z.enum(AI_TOOL_NAMES.map((t) => t.name))).max(20).default([]).transform((a) => [...new Set(a)].sort()),
        catalog: z.enum(AI_CATALOG_MODES.map((m) => m.value)).default("full"),
        instructions: z.string().trim().max(2000).nullable().optional().transform((v) => v || null),
        private_only: z.boolean().default(false),
        is_active: z.boolean().default(true),
      })
      .strict(),
    async check(data) {
      if (!data.model_ids?.length) return null;
      const found = await prisma.aiModel.count({ where: { id: { in: data.model_ids } } });
      return found === new Set(data.model_ids).size ? null : "One of the chosen models does not exist.";
    },
  },
  budgets: {
    model: "aiBudget",
    label: "budget",
    orderBy: [{ scope: "asc" }, { id: "asc" }],
    schema: z
      .object({
        scope: z.enum(AI_BUDGET_SCOPES),
        scope_value: z.string().trim().max(100).nullable().optional().transform((v) => v || null),
        monthly_limit: money.nullable().optional(),
        max_tier: z.enum(AI_TIERS).nullable().optional().or(z.literal("").transform(() => null)),
        is_active: z.boolean().default(true),
      })
      .strict()
      .superRefine((v, c) => {
        if (v.scope !== "company" && !v.scope_value) c.addIssue({ code: z.ZodIssueCode.custom, path: ["scope_value"], message: "Pick the role or the person." });
        if (v.scope === "company" && v.scope_value) c.addIssue({ code: z.ZodIssueCode.custom, path: ["scope_value"], message: "A company budget has no role / person." });
      }),
    async check(data) {
      if (data.scope === "role" && !(await prisma.appRole.findUnique({ where: { code: data.scope_value }, select: { code: true } }))) return "No such role.";
      if (data.scope === "user" && !(await prisma.user.findUnique({ where: { id: data.scope_value }, select: { id: true } }))) return "No such user.";
      return null;
    },
  },
  // Watch rules (feature ai.watch): the kind is code (lib/ai/watch/detectors.js),
  // its numbers are this row's params, checked against the kind's list.
  "watch-rules": {
    model: "aiWatchRule",
    label: "watch rule",
    orderBy: [{ id: "asc" }],
    features: ["ai.watch"],
    schema: z
      .object({
        code,
        label: z.string().trim().min(1).max(150),
        kind: z.enum(WATCH_KINDS.map((k) => k.kind)),
        params: z.record(z.string(), z.any()).optional().default({}),
        severity: z.enum(FINDING_SEVERITIES).default("medium"),
        description: z.string().trim().max(1000).nullable().optional().transform((v) => v || null),
        is_active: z.boolean().default(false),
      })
      .strict()
      .transform((v) => ({ ...v, params: resolveWatchParams(v.kind, v.params) })),
    view: (r) => ({ ...r, kind_label: watchKind(r.kind)?.label || r.kind, params: resolveWatchParams(r.kind, r.params) }),
    async inUse(id) {
      const n = await prisma.aiFinding.count({ where: { rule_id: id } });
      return n ? `${n} finding(s) came from this rule and stay on record — switch the rule off instead.` : null;
    },
  },
};

const bad = (error, status = 400) => NextResponse.json({ error }, { status });

/** GET / POST / PUT / DELETE for one entity of ENTITIES. PUT and DELETE take ?id= or body.id. */
export function crudHandlers(key) {
  const e = ENTITIES[key];
  const opts = { features: e.features || [] };
  const delegate = () => prisma[e.model];
  const view = (r) => (e.view ? e.view(r) : r);
  const writeErr = (error) => {
    if (error?.code === "P2002") return bad(`This ${e.label} already exists (same code / model id).`, 409);
    if (error?.code === "P2003") return bad(`This ${e.label} is still referenced.`, 409);
    throw error;
  };

  return {
    GET: aiRoute(AI_PERMS.manage, async () => {
      const rows = await delegate().findMany({ orderBy: e.orderBy, ...(e.include ? { include: e.include } : {}) });
      const shown = rows.map(view);
      return NextResponse.json({ rows: e.decorate ? await e.decorate(shown) : shown });
    }, opts),
    POST: aiRoute(AI_PERMS.manage, async (req) => {
      const data = e.schema.parse(await jsonBody(req));
      const why = e.check ? await e.check(data) : null;
      if (why) return bad(why);
      try {
        const row = await delegate().create({ data, ...(e.include ? { include: e.include } : {}) });
        clearRegistry();
        return NextResponse.json({ row: view(row) }, { status: 201 });
      } catch (error) {
        return writeErr(error);
      }
    }, opts),
    PUT: aiRoute(AI_PERMS.manage, async (req) => {
      const body = await jsonBody(req);
      const id = idParam(new URL(req.url).searchParams.get("id") ?? body.id);
      const {
        id: _drop, created_at: _c, updated_at: _u, provider: _p, kind_label: _k,
        // read-only / key fields — a key changes only through PUT …/providers/[id]/key
        api_key_enc: _e, api_key_last4: _l, api_key_set_at: _sa, api_key_set_by: _sb, api_key_set_by_name: _sn, key_saved: _ks,
        ready: _r, keySet: _kset, source: _src, reason: _rs, provider_ready: _pr, provider_reason: _prr,
        ...rest
      } = body;
      const data = e.schema.parse(rest);
      const why = e.check ? await e.check(data) : null;
      if (why) return bad(why);
      try {
        const row = await delegate().update({ where: { id }, data, ...(e.include ? { include: e.include } : {}) });
        clearRegistry();
        return NextResponse.json({ row: view(row) });
      } catch (error) {
        if (error?.code === "P2025") return bad(`No such ${e.label}.`, 404);
        return writeErr(error);
      }
    }, opts),
    DELETE: aiRoute(AI_PERMS.manage, async (req) => {
      const id = idParam(new URL(req.url).searchParams.get("id"));
      const why = e.inUse ? await e.inUse(id) : null;
      if (why) return bad(why, 409);
      try {
        await delegate().delete({ where: { id } });
        clearRegistry();
        return NextResponse.json({ ok: true });
      } catch (error) {
        if (error?.code === "P2025") return bad(`No such ${e.label}.`, 404);
        return writeErr(error);
      }
    }, opts),
  };
}
