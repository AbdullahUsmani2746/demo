// lib/ai/requestCtx.js — the tool context (lib/ai/tools/shared.js) for an API
// request: the person's session and cookies, so every read the AI code makes
// through the app's own API runs exactly as that person on screen.
import { getAiSettings } from "@/lib/ai/settings";

/** Where tools reach this server: AI_INTERNAL_URL when set, else the request's own origin. */
export const internalOrigin = (req) => (process.env.AI_INTERNAL_URL || new URL(req.url).origin).replace(/\/$/, "");

export async function toolCtx(req, session) {
  return {
    session,
    cookie: req.headers.get("cookie") || "",
    origin: internalOrigin(req),
    settings: await getAiSettings(),
    sources: [],
    signal: req.signal,
  };
}
