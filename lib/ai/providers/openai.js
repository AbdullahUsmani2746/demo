// lib/ai/providers/openai.js — OpenAI and every OpenAI-compatible server
// (OpenRouter, Groq, Together, local Ollama / vLLM …): the provider row's
// base_url points the official SDK at it. Chat Completions with function
// tools, streamed; the same normalised in / out as lib/ai/providers/anthropic.js.
import OpenAI from "openai";
import { AiProviderError } from "@/lib/ai/providers/errors";
import { resolveProviderKey } from "@/lib/ai/registry";

function toOpenAiMessages(system, messages) {
  const out = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "assistant") {
      const msg = { role: "assistant", content: m.text || null };
      if (m.toolCalls?.length) {
        msg.tool_calls = m.toolCalls.map((tc) => ({ id: tc.id, type: "function", function: { name: tc.name, arguments: JSON.stringify(tc.input ?? {}) } }));
      }
      out.push(msg);
    } else if (Array.isArray(m.toolResults)) {
      for (const r of m.toolResults) {
        out.push({ role: "tool", tool_call_id: r.id, content: (r.isError ? "ERROR: " : "") + String(r.content ?? "") });
      }
    } else if (Array.isArray(m.attachments) && m.attachments.length) {
      // Images go as data URLs; a PDF is not part of Chat Completions — refused
      // cleanly so the next model in the route's chain (e.g. Claude) reads it.
      if (m.attachments.some((a) => !String(a.mediaType).startsWith("image/"))) {
        throw new AiProviderError("This provider reads images only — a PDF needs a model of a provider that reads documents (e.g. Claude).", { kind: "unsupported" });
      }
      out.push({
        role: "user",
        content: [
          ...m.attachments.map((a) => ({ type: "image_url", image_url: { url: `data:${a.mediaType};base64,${a.data}` } })),
          { type: "text", text: String(m.content ?? "") },
        ],
      });
    } else {
      out.push({ role: "user", content: String(m.content ?? "") });
    }
  }
  return out;
}

const STOP = { stop: "end", tool_calls: "tool_use", function_call: "tool_use", length: "max_tokens", content_filter: "refusal" };

// Typed SDK errors, most specific first (APIConnectionError extends APIError).
function mapError(error) {
  if (error instanceof AiProviderError) return error;
  if (error?.name === "AbortError" || error instanceof OpenAI.APIUserAbortError) return new AiProviderError("The request was stopped.", { kind: "aborted" });
  if (error instanceof OpenAI.AuthenticationError) return new AiProviderError("The provider refused the API key (check the key on the server).", { kind: "auth", status: 401 });
  if (error instanceof OpenAI.PermissionDeniedError) return new AiProviderError("The provider account may not use this model.", { kind: "permission", status: 403 });
  if (error instanceof OpenAI.NotFoundError) return new AiProviderError("Model not found — check the model id on Admin → AI → Models.", { kind: "not_found", status: 404 });
  if (error instanceof OpenAI.RateLimitError) return new AiProviderError("The AI provider is busy (rate limit). Try again shortly.", { kind: "rate_limit", status: 429, retryable: true });
  if (error instanceof OpenAI.BadRequestError) return new AiProviderError(`The AI provider refused the request: ${error.message}`, { kind: "bad_request", status: 400 });
  if (error instanceof OpenAI.InternalServerError) return new AiProviderError("The AI provider had an error. Try again shortly.", { kind: "server", status: error.status, retryable: true });
  if (error instanceof OpenAI.APIConnectionError) return new AiProviderError("Could not reach the AI provider.", { kind: "connection", retryable: true });
  if (error instanceof OpenAI.APIError) return new AiProviderError(`AI provider error ${error.status ?? ""}: ${error.message}`.trim(), { kind: "api", status: error.status, retryable: true });
  return new AiProviderError(error?.message || "AI request failed.", { kind: "unknown", retryable: true });
}

function parseArgs(raw) {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? v : { __invalid: raw };
  } catch {
    return { __invalid: String(raw).slice(0, 500) };
  }
}

export function openaiAdapter(provider) {
  const apiKey = resolveProviderKey(provider).key;
  const client = new OpenAI({ apiKey, ...(provider.base_url ? { baseURL: provider.base_url } : {}), maxRetries: 2 });
  // OpenAI itself takes max_completion_tokens; compatible servers mostly still read max_tokens.
  const official = !provider.base_url;

  return {
    async chat({ model, system, messages, tools = [], maxTokens, onText, signal }) {
      const limit = maxTokens || model.max_output_tokens || 4096;
      const params = {
        model: model.model_id,
        messages: toOpenAiMessages(system, messages),
        stream: true,
        stream_options: { include_usage: true },
        ...(official ? { max_completion_tokens: limit } : { max_tokens: limit }),
      };
      if (tools.length) {
        params.tools = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } }));
        params.tool_choice = "auto";
      }
      if (model.effort) params.reasoning_effort = model.effort;

      let text = "";
      let finish = null;
      let usage = null;
      const calls = new Map(); // index → { id, name, args }
      try {
        const stream = await client.chat.completions.create(params, signal ? { signal } : undefined);
        for await (const chunk of stream) {
          if (chunk.usage) usage = chunk.usage;
          const choice = chunk.choices?.[0];
          if (!choice) continue;
          const delta = choice.delta || {};
          if (typeof delta.content === "string" && delta.content) {
            text += delta.content;
            onText?.(delta.content);
          }
          for (const tc of delta.tool_calls || []) {
            const cur = calls.get(tc.index) || { id: null, name: "", args: "" };
            if (tc.id) cur.id = tc.id;
            if (tc.function?.name) cur.name += tc.function.name;
            if (tc.function?.arguments) cur.args += tc.function.arguments;
            calls.set(tc.index, cur);
          }
          if (choice.finish_reason) finish = choice.finish_reason;
        }
      } catch (error) {
        throw mapError(error);
      }

      const toolCalls = [...calls.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([i, c]) => ({ id: c.id || `call_${i}`, name: c.name, input: parseArgs(c.args) }));
      const cached = usage?.prompt_tokens_details?.cached_tokens || 0;
      return {
        text,
        toolCalls,
        usage: { in: Math.max(0, (usage?.prompt_tokens || 0) - cached), out: usage?.completion_tokens || 0, cachedIn: cached, cacheWrite: 0 },
        stopReason: toolCalls.length && finish !== "length" ? "tool_use" : STOP[finish] || "end",
        stopDetail: null,
        native: null,
      };
    },
  };
}
