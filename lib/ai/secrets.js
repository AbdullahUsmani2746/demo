// lib/ai/secrets.js — AI provider API keys kept ENCRYPTED in the database
// (ai_providers.api_key_enc). SERVER ONLY.
//
//   AES-256-GCM (node:crypto), a new random 12-byte IV per encryption, the
//   16-byte auth tag kept with it:  v1:<iv b64>:<tag b64>:<ciphertext b64>
//   Master key: ONLY the env variable AI_SECRETS_KEY — 32 random bytes,
//   base64 (`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`).
//   One per server; losing it means entering the keys again. Never another
//   secret as a fallback.
//
// No master key → encryptSecret throws SecretsError("the server's
// AI_SECRETS_KEY is not set") and decryptSecret returns null (the stored key
// "cannot be read"). Messages never contain a key, the plain text or the
// master key, and nothing here logs.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const SECRETS_ENV = "AI_SECRETS_KEY";
const VERSION = "v1";

export class SecretsError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "SecretsError";
    this.status = status;
  }
}

/** The master key (Buffer of 32 bytes) or null, with why not. */
export function masterKeyStatus() {
  const raw = process.env[SECRETS_ENV];
  if (!raw) return { key: null, reason: `the server's ${SECRETS_ENV} is not set` };
  let buf;
  try {
    buf = Buffer.from(String(raw).trim(), "base64");
  } catch {
    buf = null;
  }
  if (!buf || buf.length !== 32) return { key: null, reason: `the server's ${SECRETS_ENV} is not 32 bytes in base64` };
  return { key: buf, reason: null };
}

/** May keys be saved / read on this server? */
export const secretsReady = () => Boolean(masterKeyStatus().key);

/** Plain text → "v1:iv:tag:ciphertext". Throws SecretsError without a valid master key. */
export function encryptSecret(plain) {
  const { key, reason } = masterKeyStatus();
  if (!key) throw new SecretsError(`A key cannot be saved: ${reason}.`, 503);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64"), tag.toString("base64"), ct.toString("base64")].join(":");
}

/** "v1:…" → plain text, or null when it cannot be read (no / other master key, damaged value). */
export function decryptSecret(stored) {
  if (!stored || typeof stored !== "string") return null;
  const { key } = masterKeyStatus();
  if (!key) return null;
  const parts = stored.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION) return null;
  try {
    const iv = Buffer.from(parts[1], "base64");
    const tag = Buffer.from(parts[2], "base64");
    const ct = Buffer.from(parts[3], "base64");
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** A key typed on the screen → trimmed, checked (no spaces, sane length). Throws SecretsError. */
export function cleanApiKey(value) {
  const key = String(value ?? "").trim();
  if (key.length < 8) throw new SecretsError("That does not look like an API key (too short).");
  if (key.length > 500) throw new SecretsError("That does not look like an API key (too long).");
  if (/\s/.test(key)) throw new SecretsError("An API key has no spaces or line breaks.");
  return key;
}

/** The last 4 characters, the only part ever shown. */
export const lastFour = (key) => String(key).slice(-4);
