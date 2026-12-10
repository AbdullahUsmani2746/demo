// /api/ai/admin/knowledge — Admin → AI → Knowledge base (lib/ai/knowledge.js).
//   GET                 → { docs: [{ id, title, roles, chars, sections, preview, … }] }
//   GET ?id=            → { doc } (with its text)
//   POST { title, body, roles?, source_name?, is_active? } → { doc }
//   PUT ?id= { … }      → { doc }
//   DELETE ?id=         → { ok }
// Right ai.knowledge.manage; features ai.assistant + ai.knowledgeBase. Audited
// through lib/prisma.js (ai_company_docs); the search index (ai_docs) is not.
import { NextResponse } from "next/server";
import { aiRoute, idParam, jsonBody } from "@/lib/ai/route";
import { AI_PERMS, AI_PHASE4_FEATURES } from "@/lib/ai/catalog";
import { deleteCompanyDoc, getCompanyDoc, listCompanyDocs, saveCompanyDoc } from "@/lib/ai/knowledge";

export const dynamic = "force-dynamic";

const opts = { features: [AI_PHASE4_FEATURES.knowledgeBase] };
const pick = ({ title, body, roles, source_name, is_active }) => ({ title, body, roles, source_name, is_active });

export const GET = aiRoute(
  AI_PERMS.knowledge,
  async (req) => {
    const raw = new URL(req.url).searchParams.get("id");
    if (raw) {
      const doc = await getCompanyDoc(idParam(raw));
      if (!doc) return NextResponse.json({ error: "Document not found." }, { status: 404 });
      return NextResponse.json({ doc });
    }
    return NextResponse.json({ docs: await listCompanyDocs() });
  },
  opts,
);

export const POST = aiRoute(
  AI_PERMS.knowledge,
  async (req, { session }) => NextResponse.json({ doc: await saveCompanyDoc(pick(await jsonBody(req)), { userId: session.user.id }) }, { status: 201 }),
  opts,
);

export const PUT = aiRoute(
  AI_PERMS.knowledge,
  async (req) => {
    const id = idParam(new URL(req.url).searchParams.get("id"));
    try {
      return NextResponse.json({ doc: await saveCompanyDoc(pick(await jsonBody(req)), { id }) });
    } catch (error) {
      if (error?.code === "P2025") return NextResponse.json({ error: "Document not found." }, { status: 404 });
      throw error;
    }
  },
  opts,
);

export const DELETE = aiRoute(
  AI_PERMS.knowledge,
  async (req) => {
    const id = idParam(new URL(req.url).searchParams.get("id"));
    try {
      await deleteCompanyDoc(id);
    } catch (error) {
      if (error?.code === "P2025") return NextResponse.json({ error: "Document not found." }, { status: 404 });
      throw error;
    }
    return NextResponse.json({ ok: true });
  },
  opts,
);
