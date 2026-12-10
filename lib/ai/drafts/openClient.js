// lib/ai/drafts/openClient.js — BROWSER. "Open as draft": the draft's form
// state goes into the form's own unsaved-draft slot (hooks/useFormCookies.js —
// the same slot Approvals → "Edit" fills for a held request) and the form's
// page opens with ?aiDraft=<id>; components/Category/Modal.jsx opens the form,
// which restores that state, shows that the AI prepared it, and marks the
// draft used once the person saves (PATCH /api/ai/drafts/<id>).
import { DRAFT_FORMS, draftFormHref, formStorageKey } from "@/lib/ai/drafts/forms";

export const AI_DRAFT_PARAM = "aiDraft";

/** The ?aiDraft= id on the current page, or null. */
export function currentAiDraftId() {
  if (typeof window === "undefined") return null;
  const n = Number(new URLSearchParams(window.location.search).get(AI_DRAFT_PARAM));
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Put the draft into its form and go there. `push` = router.push / replace.
 * Returns false (with the reason) when the browser storage is blocked or the
 * person keeps an unsaved form of the same kind.
 */
export function openDraftInForm(draft, push) {
  if (!draft?.ui_state || !DRAFT_FORMS[draft.form]) return { ok: false, reason: "This draft cannot be opened in a form." };
  const key = formStorageKey(draft.form);
  try {
    const existing = localStorage.getItem(key);
    if (existing) {
      let hasData = false;
      try {
        const v = JSON.parse(existing);
        hasData = Boolean(v?.mainLines?.some((l) => l && Object.values(l).some((x) => x !== "" && x != null)));
      } catch {
        hasData = false;
      }
      if (hasData && !window.confirm(`You have an unsaved ${DRAFT_FORMS[draft.form].label} form. Replace it with this AI draft?`)) {
        return { ok: false, reason: "Kept your unsaved form." };
      }
    }
    localStorage.setItem(key, JSON.stringify({ formType: draft.form, ...draft.ui_state, savedAt: Date.now() }));
  } catch {
    return { ok: false, reason: "Could not prepare the form (browser storage blocked)." };
  }
  push(draftFormHref(draft.form, draft.id));
  // Already on that form's page (e.g. scanned from its own toolbar): the page
  // does not mount again, so its form is told directly.
  setTimeout(() => window.dispatchEvent(new CustomEvent(AI_DRAFT_EVENT, { detail: { form: draft.form, id: draft.id } })), 150);
  return { ok: true };
}

/** Window event: a draft was put into a form's slot (components/Category/Modal.jsx listens). */
export const AI_DRAFT_EVENT = "bizlogist:ai-draft";

/** After the form saved it (or the person threw it away). Never blocks. */
export async function markAiDraft(id, status) {
  try {
    await fetch(`/api/ai/drafts/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
  } catch {
    /* the draft simply stays open until it expires */
  }
}

/** Drop ?aiDraft= from the address bar (after a save). */
export function clearAiDraftParam() {
  if (typeof window === "undefined") return;
  const u = new URL(window.location.href);
  if (!u.searchParams.has(AI_DRAFT_PARAM)) return;
  u.searchParams.delete(AI_DRAFT_PARAM);
  window.history.replaceState(null, "", u);
}
