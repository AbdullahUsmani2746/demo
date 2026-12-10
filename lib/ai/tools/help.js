// lib/ai/tools/help.js — search_help: the user guide (docs/user-guide/*.md,
// indexed into ai_docs by lib/ai/docs.js) and — phase 4, while feature
// ai.knowledgeBase is on — the company's own documents (Admin → AI →
// Knowledge base, lib/ai/knowledge.js; a document limited to some roles only
// for people holding one of them) through Postgres full-text search.
// ai_docs is not a business table (no off-books rows).
import { z } from "zod";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { aiFeature } from "@/lib/ai/features";
import { AI_PHASE4_FEATURES } from "@/lib/ai/catalog";
import { hasFullAccess } from "@/lib/auth/permissions";
import { rolesOf } from "@/lib/auth/roles";

const Input = z.object({ query: z.string().min(2).max(200) }).strict();

/**
 * scope: { company: false } = the guide only; { company: true, roles: null }
 * = every company document too; { company: true, roles: [...] } = company
 * documents open to everyone or to one of these roles.
 */
export async function searchDocs(query, limit = 5, scope = { company: false }) {
  const q = String(query).slice(0, 200);
  const roles = (scope.roles || []).map(String);
  const kinds = !scope.company
    ? Prisma.sql`d.kind = 'guide'`
    : scope.roles === null
      ? Prisma.sql`d.kind IN ('guide', 'company')`
      : roles.length
        ? Prisma.sql`(d.kind = 'guide' OR (d.kind = 'company' AND (cardinality(d.roles) = 0 OR d.roles && ARRAY[${Prisma.join(roles)}]::text[])))`
        : Prisma.sql`(d.kind = 'guide' OR (d.kind = 'company' AND cardinality(d.roles) = 0))`;
  let rows = await prisma.$queryRaw`
    SELECT d.id, d.source, d.kind, d.title, d.section, left(d.body, 1800) AS body, ts_rank(d.tsv, q) AS rank
      FROM ai_docs d
      CROSS JOIN websearch_to_tsquery('english', ${q}) q
     WHERE d.tsv @@ q AND ${kinds}
     ORDER BY rank DESC
     LIMIT ${limit}`;
  if (!rows.length) {
    // Any of the words (prefix match) when the whole phrase finds nothing.
    const words = q.toLowerCase().match(/[a-z0-9]{3,}/g) || [];
    if (words.length) {
      const any = [...new Set(words)].slice(0, 12).map((w) => `${w}:*`).join(" | ");
      rows = await prisma.$queryRaw`
        SELECT d.id, d.source, d.kind, d.title, d.section, left(d.body, 1800) AS body, ts_rank(d.tsv, q) AS rank
          FROM ai_docs d
          CROSS JOIN to_tsquery('english', ${any}) q
         WHERE d.tsv @@ q AND ${kinds}
         ORDER BY rank DESC
         LIMIT ${limit}`;
    }
  }
  return rows.map((r) => ({ id: r.id, source: r.source, kind: r.kind, title: r.title, section: r.section, text: r.body, rank: Number(r.rank) }));
}

/** What this person may search: the guide, plus the company documents open to them while the feature is on. */
async function scopeFor(ctx) {
  if (ctx._helpScope) return ctx._helpScope;
  const on = await aiFeature(AI_PHASE4_FEATURES.knowledgeBase);
  ctx._helpScope = !on ? { company: false } : hasFullAccess(ctx.session) ? { company: true, roles: null } : { company: true, roles: rolesOf(ctx.session) };
  return ctx._helpScope;
}

export const searchHelpTool = {
  name: "search_help",
  description:
    "Search the ERP user guide (and the company's own documents — policies, SOPs, price rules, FAQs — when there are any) for how to do " +
    "something or what the company's rule is. Returns the best matching sections; kind \"company\" = a company document. Answer from what it " +
    "returns and name the document.",
  input_schema: {
    type: "object",
    properties: { query: { type: "string", description: "What the person wants to do or know, in a few words" } },
    required: ["query"],
    additionalProperties: false,
  },
  validate: (input) => Input.parse(input ?? {}),
  async run({ query }, ctx) {
    const hits = await searchDocs(query, 5, await scopeFor(ctx));
    for (const h of hits.slice(0, 3)) {
      const label = h.kind === "company" ? `Company document: ${h.title}` : `Guide: ${h.title}`;
      ctx.sources.push({ type: h.kind === "company" ? "company_doc" : "help", label: `${label}${h.section ? ` › ${h.section}` : ""}`, href: null });
    }
    return { query, count: hits.length, sections: hits.map(({ rank, id, ...h }) => h) };
  },
};
