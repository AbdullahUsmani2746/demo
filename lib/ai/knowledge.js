// lib/ai/knowledge.js — the company knowledge base (phase 4, feature
// ai.knowledgeBase): the company's own policies, SOPs, price rules and FAQs,
// typed or uploaded (text / Markdown) on Admin → AI → Knowledge base (right
// ai.knowledge.manage). ONE writer: saveCompanyDoc / deleteCompanyDoc.
//   ai_company_docs   the documents (audited through lib/prisma.js)
//   ai_docs           their sections (kind "company", doc_id, roles) next to
//                     the user guide (kind "guide") — searched by search_help
//                     (lib/ai/tools/help.js); Reindex of the guide keeps them
// roles: empty = everyone who may use the assistant; else only people holding
// one of those roles (Super Admin always). Switched off: kept, never searched.
// PDF is not read (no text-extraction library in the project) — paste its text.
import { z } from "zod";
import prisma from "@/lib/prisma";
import { splitMarkdown } from "@/lib/ai/docs";

export const COMPANY_DOC_KIND = "company";
export const MAX_DOC_CHARS = 200_000;

export const CompanyDocInput = z
  .object({
    title: z.string().trim().min(1).max(300),
    body: z.string().trim().min(1).max(MAX_DOC_CHARS),
    roles: z.array(z.string().trim().min(1).max(50)).max(50).default([]),
    source_name: z.string().trim().max(200).nullable().optional().transform((v) => v || null),
    is_active: z.boolean().default(true),
  })
  .strict();

/** The document's sections in the search index (replaced as a whole). */
async function indexDoc(doc) {
  await prisma.aiDoc.deleteMany({ where: { kind: COMPANY_DOC_KIND, doc_id: doc.id } });
  if (!doc.is_active) return 0;
  const rows = splitMarkdown(doc.body, doc.title).map((s) => ({
    source: `company:${doc.id}`,
    title: doc.title.slice(0, 300),
    section: s.section.slice(0, 300),
    body: s.body,
    kind: COMPANY_DOC_KIND,
    doc_id: doc.id,
    roles: doc.roles || [],
  }));
  if (rows.length) await prisma.aiDoc.createMany({ data: rows });
  return rows.length;
}

export async function listCompanyDocs() {
  const docs = await prisma.aiCompanyDoc.findMany({ orderBy: [{ title: "asc" }], select: { id: true, title: true, roles: true, source_name: true, is_active: true, created_by: true, created_at: true, updated_at: true, body: true } });
  const counts = await prisma.aiDoc.groupBy({ by: ["doc_id"], where: { kind: COMPANY_DOC_KIND }, _count: { _all: true } });
  const sections = new Map(counts.map((c) => [c.doc_id, c._count._all]));
  return docs.map(({ body, ...d }) => ({ ...d, chars: body.length, sections: sections.get(d.id) || 0, preview: body.slice(0, 200) }));
}

export async function getCompanyDoc(id) {
  return prisma.aiCompanyDoc.findUnique({ where: { id } });
}

/** Create (no id) or update; → the saved document with its section count. */
export async function saveCompanyDoc(input, { id = null, userId = null } = {}) {
  const data = CompanyDocInput.parse(input);
  const doc = id
    ? await prisma.aiCompanyDoc.update({ where: { id }, data })
    : await prisma.aiCompanyDoc.create({ data: { ...data, created_by: userId } });
  const sections = await indexDoc(doc);
  return { ...doc, sections };
}

export async function deleteCompanyDoc(id) {
  await prisma.aiDoc.deleteMany({ where: { kind: COMPANY_DOC_KIND, doc_id: id } });
  await prisma.aiCompanyDoc.delete({ where: { id } });
}

/** Rebuild the index of every company document (after the guide was rebuilt, or to repair). */
export async function reindexCompanyDocs() {
  const docs = await prisma.aiCompanyDoc.findMany();
  let sections = 0;
  for (const d of docs) sections += await indexDoc(d);
  return { documents: docs.length, sections };
}
