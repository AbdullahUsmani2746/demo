// lib/ai/requestCtx.js — the tool context (lib/ai/tools/shared.js) for an API
// request: the person's session and cookies, so every read the AI code makes
// through the app's own API runs exactly as that person on screen.
import { getAiSettings } from "@/lib/ai/settings";

/**
 * Where tools reach this server: AI_INTERNAL_URL when set; on the production
 * server (node server.js, PORT set) this process itself on loopback — the
 * request's public address (https://<site>) often cannot be reached from
 * inside the container; otherwise (next dev) the request's own origin.
 */
export const internalOrigin = (req) => {
  if (process.env.AI_INTERNAL_URL) return process.env.AI_INTERNAL_URL.replace(/\/$/, "");
  if (process.env.NODE_ENV === "production" && process.env.PORT) return `http://127.0.0.1:${process.env.PORT}`;
  return new URL(req.url).origin;
};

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
