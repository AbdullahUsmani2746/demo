// lib/ai/providers/anthropic.js — Claude through the official SDK.
// Normalised in / out (lib/ai/providers/index.js):
//   messages: { role: "user", content, attachments?: [{ mediaType, data (base64) }] } | { role: "user", toolResults: [{ id, content, isError }] }
//           | { role: "assistant", text, toolCalls: [{ id, name, input }], native }
//   returns  { text, toolCalls, usage: { in, out, cachedIn, cacheWrite }, stopReason, native }
// Streaming: messages.stream() + finalMessage(); text deltas go to onText.
// Prompt caching: the stable system prompt carries cache_control (tools render
// before it, so both are cached; tool order is fixed by lib/ai/tools), and the
// top-level cache_control moves the breakpoint along the tool loop.
// Thinking: left at the model's default (adaptive on current Claude models —
// never budget_tokens, never "disabled"); depth through output_config.effort
// from the model row, sent only when set. tool_choice stays "auto".
import Anthropic from "@anthropic-ai/sdk";
import { AiProviderError } from "@/lib/ai/providers/errors";
import { resolveProviderKey } from "@/lib/ai/registry";

function toAnthropicMessages(messages) {
  const out = [];
  for (const m of messages) {
    if (m.role === "assistant") {
      // The same model's own content (incl. thinking blocks) goes back unchanged.
      if (m.native?.provider === "anthropic" && Array.isArray(m.native.content)) {
        out.push({ role: "assistant", content: m.native.content });
        continue;
      }
      const content = [];
      if (m.text) content.push({ type: "text", text: m.text });
      for (const tc of m.toolCalls || []) content.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.input ?? {} });
      out.push({ role: "assistant", content: content.length ? content : [{ type: "text", text: "…" }] });
    } else if (Array.isArray(m.toolResults)) {
      out.push({
        role: "user",
        content: m.toolResults.map((r) => ({ type: "tool_result", tool_use_id: r.id, content: String(r.content ?? ""), ...(r.isError ? { is_error: true } : {}) })),
      });
    } else if (Array.isArray(m.attachments) && m.attachments.length) {
      // A scanned bill (lib/ai/extract.js): images as image blocks, a PDF as a document block, then the text.
      const blocks = m.attachments.map((a) =>
        a.mediaType === "application/pdf"
          ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: a.data } }
          : { type: "image", source: { type: "base64", media_type: a.mediaType, data: a.data } },
      );
      out.push({ role: "user", content: [...blocks, { type: "text", text: String(m.content ?? "") }] });
    } else {
      out.push({ role: "user", content: String(m.content ?? "") });
    }
  }
  return out;
}

const STOP = { end_turn: "end", stop_sequence: "end", tool_use: "tool_use", max_tokens: "max_tokens", refusal: "refusal", pause_turn: "pause" };

// Typed SDK errors, most specific first (APIConnectionError is a subclass of APIError).
function mapError(error) {
  if (error instanceof AiProviderError) return error;
  if (error?.name === "AbortError") return new AiProviderError("The request was stopped.", { kind: "aborted", retryable: false });
  if (error instanceof Anthropic.AuthenticationError) return new AiProviderError("The Anthropic API key was refused (check the key on the server).", { kind: "auth", status: 401 });
  if (error instanceof Anthropic.PermissionDeniedError) return new AiProviderError("The Anthropic account may not use this model.", { kind: "permission", status: 403 });
  if (error instanceof Anthropic.NotFoundError) return new AiProviderError("Model not found — check the model id on Admin → AI → Models.", { kind: "not_found", status: 404 });
  if (error instanceof Anthropic.RateLimitError) return new AiProviderError("The AI provider is busy (rate limit). Try again shortly.", { kind: "rate_limit", status: 429, retryable: true });
  if (error instanceof Anthropic.BadRequestError) return new AiProviderError(`The AI provider refused the request: ${error.message}`, { kind: "bad_request", status: 400 });
  if (error instanceof Anthropic.InternalServerError) return new AiProviderError("The AI provider had an error. Try again shortly.", { kind: "server", status: error.status, retryable: true });
  if (error instanceof Anthropic.APIConnectionError) return new AiProviderError("Could not reach the AI provider.", { kind: "connection", retryable: true });
  if (error instanceof Anthropic.APIError) return new AiProviderError(`AI provider error ${error.status ?? ""}: ${error.message}`.trim(), { kind: "api", status: error.status, retryable: true });
  return new AiProviderError(error?.message || "AI request failed.", { kind: "unknown", retryable: true });
}

/** One Messages request (shared by chat and the batch API). */
function buildParams({ model, system, messages, tools = [], maxTokens }) {
  const params = {
    model: model.model_id,
    max_tokens: maxTokens || model.max_output_tokens || 4096,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: toAnthropicMessages(messages),
    cache_control: { type: "ephemeral" },
  };
  if (tools.length) {
    params.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema }));
    params.tool_choice = { type: "auto" };
  }
  if (model.effort) params.output_config = { effort: model.effort };
  return params;
}

/** A finished Message → the normalised result. */
function normalise(message) {
  const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  const toolCalls = message.content.filter((b) => b.type === "tool_use").map((b) => ({ id: b.id, name: b.name, input: b.input ?? {} }));
  const u = message.usage || {};
  return {
    text,
    toolCalls,
    usage: {
      in: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0),
      out: u.output_tokens || 0,
      cachedIn: u.cache_read_input_tokens || 0,
      cacheWrite: u.cache_creation_input_tokens || 0,
    },
    stopReason: STOP[message.stop_reason] || "end",
    stopDetail: message.stop_reason === "refusal" ? message.stop_details?.explanation || null : null,
    native: { provider: "anthropic", content: message.content },
  };
}

export function anthropicAdapter(provider) {
  const apiKey = resolveProviderKey(provider).key;
  const client = new Anthropic({ apiKey, ...(provider.base_url ? { baseURL: provider.base_url } : {}), maxRetries: 2 });

  return {
    // Message Batches (lib/ai/batch.js): background texts at the batch price.
    //   createBatch([{ id, model, system, messages, maxTokens }]) → { id }
    //   batchStatus(id) → { ended }
    //   batchResults(id) → [{ id, ok, result | error }]
    //   cancelBatch(id)
    batch: {
      async createBatch(requests) {
        try {
          const b = await client.messages.batches.create({ requests: requests.map((r) => ({ custom_id: r.id, params: buildParams(r) })) });
          return { id: b.id };
        } catch (error) {
          throw mapError(error);
        }
      },
      async batchStatus(id) {
        try {
          const b = await client.messages.batches.retrieve(id);
          return { ended: b.processing_status === "ended", counts: b.request_counts };
        } catch (error) {
          throw mapError(error);
        }
      },
      async batchResults(id) {
        const out = [];
        try {
          for await (const r of await client.messages.batches.results(id)) {
            if (r.result.type === "succeeded") out.push({ id: r.custom_id, ok: true, result: normalise(r.result.message) });
            else out.push({ id: r.custom_id, ok: false, error: r.result.type === "errored" ? r.result.error?.error?.message || r.result.error?.type || "errored" : r.result.type });
          }
        } catch (error) {
          throw mapError(error);
        }
        return out;
      },
      async cancelBatch(id) {
        try {
          await client.messages.batches.cancel(id);
        } catch {
          /* already ended */
        }
      },
    },

    async chat({ model, system, messages, tools = [], maxTokens, onText, signal }) {
      const params = buildParams({ model, system, messages, tools, maxTokens });

      let message;
      try {
        const stream = client.messages.stream(params, signal ? { signal } : undefined);
        if (onText) stream.on("text", (delta) => onText(delta));
        message = await stream.finalMessage();
      } catch (error) {
        throw mapError(error);
      }

      return normalise(message);
    },
  };
}
