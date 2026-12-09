// /api/ai/admin/docs/reindex — Admin → AI → Help index.
//   GET  → what is indexed (sections per guide file)
//   POST → rebuild ai_docs from docs/user-guide/*.md (lib/ai/docs.js)
// Right ai.manage.
import { NextResponse } from "next/server";
import { aiRoute } from "@/lib/ai/route";
import { AI_PERMS } from "@/lib/ai/catalog";
import { docsIndexStatus, reindexDocs } from "@/lib/ai/docs";

export const dynamic = "force-dynamic";

export const GET = aiRoute(AI_PERMS.manage, async () => NextResponse.json({ files: await docsIndexStatus() }));

export const POST = aiRoute(AI_PERMS.manage, async () => {
  const result = await reindexDocs();
  return NextResponse.json({ ...result, files: await docsIndexStatus(), message: `Indexed ${result.sections} sections from ${result.files} guide files.` });
});
