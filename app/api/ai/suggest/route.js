// GET /api/ai/suggest?form=<type>&party=<acno>&keys=<id,id…> — "Suggestions
// while filling forms" (feature ai.formSuggest, lib/ai/suggest.js): this
// party's last rate / usual qty / godown / last narration from the company's
// own documents. No AI, no tokens. Signed in + the form's own <type>.create
// right (the strip is only on that form); vouchers are read within the
// person's document scope; Hide off books applies.
import { NextResponse } from "next/server";
import { aiRoute } from "@/lib/ai/route";
import { AI_PHASE3_FEATURES } from "@/lib/ai/catalog";
import { getAiSettings } from "@/lib/ai/settings";
import { formSuggestions } from "@/lib/ai/suggest";
import { SUGGEST_FORMS } from "@/lib/ai/suggestForms";
import { can } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

export const GET = aiRoute(
  null,
  async (req, { session }) => {
    const q = new URL(req.url).searchParams;
    const form = q.get("form") || "";
    if (!SUGGEST_FORMS[form]) return NextResponse.json({ error: `No suggestions for “${form}”.` }, { status: 400 });
    if (!(await can(session, `${form}.create`))) return NextResponse.json({ error: "Not available to you." }, { status: 403 });
    const party = Number(q.get("party")) || null;
    const keys = String(q.get("keys") || "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0);
    const settings = (await getAiSettings()).formSuggest;
    return NextResponse.json(await formSuggestions({ session, form, party, keys, settings }));
  },
  { features: [AI_PHASE3_FEATURES.formSuggest] },
);
