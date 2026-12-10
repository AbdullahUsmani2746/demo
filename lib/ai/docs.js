// lib/ai/docs.js — the user guide as the assistant's help index (ai_docs).
// Source: docs/user-guide/*.md in the repository. Reindex splits each file by
// its headings (## / ###) into sections and replaces the whole index (the
// index is rebuilt from files — not audited, lib/audit/logger.js).
import fs from "node:fs/promises";
import path from "node:path";
import prisma from "@/lib/prisma";

export const DOCS_DIR = path.join(process.cwd(), "docs", "user-guide");

const MAX_BODY = 6000;

/** One markdown file → [{ title, section, body }]. Pure. */
export function splitMarkdown(text, fallbackTitle) {
  const lines = String(text).replace(/\r\n/g, "\n").split("\n");
  let title = fallbackTitle;
  let h2 = "";
  let section = "";
  let buf = [];
  const out = [];
  const flush = () => {
    const body = buf.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (body) {
      for (let i = 0; i < body.length; i += MAX_BODY) out.push({ title, section, body: body.slice(i, i + MAX_BODY) });
    }
    buf = [];
  };
  for (const line of lines) {
    const m = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) {
      flush();
      const level = m[1].length;
      const text = m[2].trim();
      if (level === 1) {
        title = text;
        h2 = "";
        section = "";
      } else if (level === 2) {
        h2 = text;
        section = text;
      } else {
        section = h2 ? `${h2} › ${text}` : text;
      }
      continue;
    }
    buf.push(line);
  }
  flush();
  return out;
}

/** Rebuild ai_docs from docs/user-guide/*.md → { files, sections }. */
export async function reindexDocs() {
  let names = [];
  try {
    names = (await fs.readdir(DOCS_DIR)).filter((n) => n.toLowerCase().endsWith(".md")).sort();
  } catch {
    throw Object.assign(new Error("docs/user-guide was not found on the server."), { status: 404 });
  }
  const rows = [];
  for (const name of names) {
    const text = await fs.readFile(path.join(DOCS_DIR, name), "utf8");
    const fallback = name.replace(/^\d+-/, "").replace(/\.md$/i, "").replace(/-/g, " ");
    for (const s of splitMarkdown(text, fallback)) {
      rows.push({ source: name, title: s.title.slice(0, 300), section: s.section.slice(0, 300), body: s.body });
    }
  }
  // Only the guide is replaced: the company documents (kind "company", lib/ai/knowledge.js) stay.
  await prisma.$transaction([prisma.aiDoc.deleteMany({ where: { kind: "guide" } }), prisma.aiDoc.createMany({ data: rows.map((r) => ({ ...r, kind: "guide" })) })]);
  return { files: names.length, sections: rows.length };
}

/** What is indexed now, per file. */
export async function docsIndexStatus() {
  const rows = await prisma.aiDoc.groupBy({ by: ["source"], where: { kind: "guide" }, _count: { _all: true }, orderBy: { source: "asc" } });
  return rows.map((r) => ({ source: r.source, sections: r._count._all }));
}
