// lib/ai/drafts/service.js — SERVER ONLY. The ONE writer of ai_drafts.
// A draft belongs to the person who made it (nobody else reads it), may be
// made only for a form the person may save (<type>.create), and is dropped
// after aiSettings.drafts.keepDays. Writing a draft never touches business
// data: the form is filled in the person's browser and saved by them.
import prisma from "@/lib/prisma";
import { can } from "@/lib/auth/permissions";
import { buildUiState, draftFormHref, draftHref, draftPermission, DRAFT_FORMS } from "@/lib/ai/drafts/forms";
import { DRAFT_STATUSES } from "@/lib/ai/catalog";

const err = (message, status) => Object.assign(new Error(message), { status });

/** null when this person may prepare a draft of this form, else why not. */
export async function draftFormError(session, form) {
  if (!DRAFT_FORMS[form]) return `An AI draft cannot be made for “${form}”.`;
  if (!(await can(session, draftPermission(form)))) return `You may not create a ${DRAFT_FORMS[form].label}, so no draft of one can be prepared for you.`;
  return null;
}

// Expired drafts go, at most once an hour per server.
let lastPrune = 0;
async function pruneExpired() {
  if (Date.now() - lastPrune < 3_600_000) return;
  lastPrune = Date.now();
  try {
    await prisma.aiDraft.deleteMany({ where: { expires_at: { lt: new Date() } } });
  } catch (error) {
    console.error("[ai] draft clean-up failed:", error?.message);
  }
}

/**
 * @param {object} a { session, kind: "scan"|"chat", form, title, payload (lib/ai/drafts/prepare.js), source: { name, type, size } | null, conversationId, keepDays }
 */
export async function createDraft({ session, kind, form, title, payload, source = null, conversationId = null, keepDays = 7 }) {
  const why = await draftFormError(session, form);
  if (why) throw err(why, 403);
  pruneExpired();
  const ui_state = buildUiState(form, payload, { source });
  const row = await prisma.aiDraft.create({
    data: {
      user_id: String(session.user.id),
      kind,
      form,
      tran_code: DRAFT_FORMS[form].tranCode,
      title: String(title || DRAFT_FORMS[form].label).slice(0, 200),
      payload,
      ui_state,
      source_name: source?.name ? String(source.name).slice(0, 200) : null,
      source_type: source?.type ? String(source.type).slice(0, 60) : null,
      source_size: Number.isFinite(source?.size) ? Math.round(source.size) : null,
      conversation_id: conversationId || null,
      expires_at: new Date(Date.now() + keepDays * 86_400_000),
    },
  });
  return draftView(row);
}

/** A draft as the API returns it (with where it opens). */
export function draftView(d) {
  const def = DRAFT_FORMS[d.form];
  return {
    id: d.id,
    kind: d.kind,
    form: d.form,
    form_label: def?.label || d.form,
    title: d.title,
    status: d.status,
    payload: d.payload,
    ui_state: d.ui_state,
    source: d.source_name ? { name: d.source_name, type: d.source_type, size: d.source_size } : null,
    created_at: d.created_at,
    expires_at: d.expires_at,
    used_at: d.used_at,
    href: draftHref(d.id),
    form_href: draftFormHref(d.form, d.id),
  };
}

/** The person's own drafts (open first). */
export async function listDrafts(session, { status = "open", take = 50 } = {}) {
  pruneExpired();
  const rows = await prisma.aiDraft.findMany({
    where: { user_id: String(session.user.id), expires_at: { gte: new Date() }, ...(status ? { status } : {}) },
    orderBy: { created_at: "desc" },
    take,
  });
  return rows.map((d) => {
    const v = draftView(d);
    const checks = v.payload?.checks || [];
    return { ...v, ui_state: undefined, payload: undefined, lines: (v.payload?.lines || []).length, errors: checks.filter((c) => c.level === "error").length, warnings: checks.filter((c) => c.level === "warn").length };
  });
}

/** One of the person's own drafts (404 for anyone else's). */
export async function getDraft(session, id) {
  const d = await prisma.aiDraft.findFirst({ where: { id, user_id: String(session.user.id) } });
  if (!d) throw err("Draft not found (it may have expired, or it is someone else's).", 404);
  return d;
}

/** open → used (the form was saved from it) / discarded; used and discarded stay as they are. */
export async function setDraftStatus(session, id, status) {
  if (!DRAFT_STATUSES.includes(status) || status === "open") throw err("Status must be used or discarded.", 400);
  const d = await getDraft(session, id);
  if (d.status !== "open") return draftView(d);
  const row = await prisma.aiDraft.update({ where: { id: d.id }, data: { status, used_at: status === "used" ? new Date() : null } });
  return draftView(row);
}
