// lib/ai/providers/errors.js — one error shape for every provider adapter, so
// the orchestrator (lib/ai/chat.js) decides "try the next model" the same way
// whichever SDK failed.
export class AiProviderError extends Error {
  constructor(message, { kind = "unknown", status = null, retryable = false } = {}) {
    super(message);
    this.name = "AiProviderError";
    this.kind = kind;
    this.status = status;
    this.retryable = retryable;
  }
}
