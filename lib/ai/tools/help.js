// lib/ai/tools/help.js — search_help: the user guide (docs/user-guide/*.md,
// indexed into ai_docs by lib/ai/docs.js) through Postgres full-text search.
// ai_docs is not a business table (no off-books rows, nothing per person).
import { z } from "zod";
import prisma from "@/lib/prisma";

const Input = z.object({ query: z.string().min(2).max(200) }).strict();

export async function searchDocs(query, limit = 5) {
  const q = String(query).slice(0, 200);
  let rows = await prisma.$queryRaw`
    SELECT d.id, d.source, d.title, d.section, left(d.body, 1800) AS body, ts_rank(d.tsv, q) AS rank
      FROM ai_docs d
      CROSS JOIN websearch_to_tsquery('english', ${q}) q
     WHERE d.tsv @@ q
     ORDER BY rank DESC
     LIMIT ${limit}`;
  if (!rows.length) {
    // Any of the words (prefix match) when the whole phrase finds nothing.
    const words = q.toLowerCase().match(/[a-z0-9]{3,}/g) || [];
    if (words.length) {
      const any = [...new Set(words)].slice(0, 12).map((w) => `${w}:*`).join(" | ");
      rows = await prisma.$queryRaw`
        SELECT d.id, d.source, d.title, d.section, left(d.body, 1800) AS body, ts_rank(d.tsv, q) AS rank
          FROM ai_docs d
          CROSS JOIN to_tsquery('english', ${any}) q
         WHERE d.tsv @@ q
         ORDER BY rank DESC
         LIMIT ${limit}`;
    }
  }
  return rows.map((r) => ({ id: r.id, source: r.source, title: r.title, section: r.section, text: r.body, rank: Number(r.rank) }));
}

export const searchHelpTool = {
  name: "search_help",
  description:
    "Search the ERP user guide for how to do something (enter a voucher, run a report, approvals, settings, HR, POS …). Returns the best matching guide sections. " +
    "Use it for every how-to question and answer from what it returns.",
  input_schema: {
    type: "object",
    properties: { query: { type: "string", description: "What the person wants to do, in a few words" } },
    required: ["query"],
    additionalProperties: false,
  },
  validate: (input) => Input.parse(input ?? {}),
  async run({ query }, ctx) {
    const hits = await searchDocs(query, 5);
    for (const h of hits.slice(0, 3)) {
      ctx.sources.push({ type: "help", label: `Guide: ${h.title}${h.section ? ` › ${h.section}` : ""}`, href: null });
    }
    return { query, count: hits.length, sections: hits.map(({ rank, ...h }) => h) };
  },
};
