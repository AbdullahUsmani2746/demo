"use client";
// components/ai/AssistantPanel.jsx — the AI assistant chat (lib/ai/*).
// Shown only while Settings → Features "ai.assistant" is on and the person
// holds ai.chat (the server checks both again on every request).
//   · floating button bottom-right + Ctrl+J; a sheet on the right on desktop,
//     full screen on a phone
//   · conversations (the person's own), New chat, delete
//   · the answer streams in (POST /api/ai/chat, Server-Sent Events) with a
//     small line per tool ("Running stock report…"), source chips that open the
//     report / voucher, a warning when the figures could not be verified,
//     thumbs up / down
//   · suggested questions for the current page (Admin → AI → Settings)
//   · no provider key on the server yet → a plain "not connected" message
//   · phase 3: a "draft" source (prepare_draft, feature ai.draftFromChat) is an
//     "Open draft" button that fills its form (lib/ai/drafts/openClient.js);
//     the scan button (feature ai.billScan, right ai.scan) opens the bill scan;
//     "Drafts" opens My AI drafts — nothing is ever saved from the chat
//   · Explain (feature ai.explain, lib/ai/explainClient.js openExplain()): opens
//     with the facts the ERP worked out (POST /api/ai/explain — shown even with
//     no key), then the assistant explains them (POST /api/ai/chat + explain)
//   · phase 4: an answer repeated from a moment ago (repeat-answer cache, no AI
//     cost) says so with "Ask again fresh"; voice (feature ai.voice,
//     components/ai/VoiceControls.jsx): microphone + English / Urdu picker by
//     the question box, a speaker on each answer — the browser does both
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AlertTriangle, ArrowUp, Bot, ChevronLeft, ExternalLink, FileText, History, Loader2, MessageSquarePlus, Plus, RefreshCw, ScanLine, Settings2, Sparkles, Square, ThumbsDown, ThumbsUp, Trash2, Wrench } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useFeatures } from "@/hooks/useFeatures";
import { usePermissions } from "@/hooks/usePermissions";
import { cn } from "@/lib/utils";
import Markdown, { hasUrdu } from "@/components/ai/Markdown";
import { EXPLAIN_EVENT } from "@/lib/ai/explainClient";
import { AI_PERMS, AI_PHASE3_FEATURES, AI_PHASE4_FEATURES, aiFeatureOn } from "@/lib/ai/catalog";
import { MicButton, SpeakButton, speakText, useVoice, VoiceLangSwitch } from "@/components/ai/VoiceControls";
import { openDraftInForm } from "@/lib/ai/drafts/openClient";
import ScanBillDialog from "@/components/ai/ScanBillDialog";

async function getJson(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status });
  return data;
}

/** Read an SSE response: onEvent(event, data) for each message. */
async function readSse(res, onEvent) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let event = "message";
      let data = "";
      for (const line of chunk.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      try {
        onEvent(event, data ? JSON.parse(data) : {});
      } catch {
        /* a broken event is skipped */
      }
    }
  }
}

/** A draft prepared from the chat: open it straight in its form (the person checks and saves it). */
function DraftChip({ source }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const { draft } = await getJson(`/api/ai${source.href.replace("/accounting/ai", "")}`);
      const r = openDraftInForm(draft, router.push);
      if (!r.ok) setError(r.reason);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="flex w-full flex-wrap items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 px-2 py-1.5">
      <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
      <span className="min-w-0 flex-1 truncate text-[12px] font-medium">{source.label.replace(/^Open draft: /, "")}</span>
      <Button size="sm" className="h-7 gap-1 px-2 text-xs" onClick={open} disabled={busy}>
        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <ExternalLink className="h-3 w-3" />} Open draft
      </Button>
      <Link href={source.href} className="text-[11px] text-primary underline">checks</Link>
      {error && <span className="w-full text-[11px] text-red-700">{error}</span>}
      <span className="w-full text-[10.5px] text-muted-foreground">Not saved — check it in the form and save it yourself.</span>
    </span>
  );
}

function SourceChips({ sources }) {
  if (!sources?.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {sources.map((s, i) =>
        s.type === "draft" && s.href ? (
          <DraftChip key={i} source={s} />
        ) : s.href ? (
          <Link key={i} href={s.href} className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-primary/30 bg-primary/5 px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10">
            <FileText className="h-3 w-3 shrink-0" />
            <span className="truncate">{s.label}</span>
          </Link>
        ) : (
          <span key={i} className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
            <FileText className="h-3 w-3 shrink-0" />
            <span className="truncate">{s.label}</span>
          </span>
        ),
      )}
    </div>
  );
}

function AssistantMessage({ m, onRate, onFresh, voice }) {
  return (
    <div className="flex gap-2">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Bot className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        {m.tools?.length > 0 && (
          <div className="mb-1.5 space-y-0.5">
            {m.tools.map((t) => (
              <p key={t.id} className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                {t.status === "running" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wrench className={cn("h-3 w-3", t.status === "error" && "text-amber-600")} />}
                {t.text}
                {t.status === "error" && <span className="text-amber-700">(not available)</span>}
              </p>
            ))}
          </div>
        )}
        {m.facts && (
          <p className="mb-1 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            Worked out by the ERP{m.factsNote ? ` · ${m.factsNote}` : ""}
          </p>
        )}
        {m.error ? (
          <p className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{m.error}</p>
        ) : m.text ? (
          <Markdown text={m.text} />
        ) : m.pending ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Thinking…
          </p>
        ) : null}
        {m.verified === false && (
          <p className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11.5px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Some figures could not be checked against the reports{m.unverified?.length ? ` (${m.unverified.slice(0, 5).join(", ")})` : ""}. Open the source report before relying on them.
          </p>
        )}
        {m.truncated && (
          <p className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11.5px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            The answer was cut short. Ask for a narrower answer, or open the source report.
          </p>
        )}
        {m.fromCache && !m.pending && (
          <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted-foreground">
            <History className="h-3.5 w-3.5" />
            Same answer as {new Date(m.fromCache.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} — no AI cost.
            {onFresh && (
              <button type="button" onClick={onFresh} className="inline-flex items-center gap-1 font-semibold text-primary underline">
                <RefreshCw className="h-3 w-3" /> Ask again fresh
              </button>
            )}
          </p>
        )}
        <SourceChips sources={m.sources} />
        {m.id && !m.pending && !m.error && (
          <div className="mt-1.5 flex items-center gap-1 text-muted-foreground">
            {m.model && <span className="mr-1 text-[10.5px]">{m.model}</span>}
            {voice?.canSpeak && <SpeakButton text={m.text} lang={voice.lang} />}
            <button type="button" aria-label="Good answer" onClick={() => onRate(m, m.rating === 1 ? 0 : 1)} className={cn("rounded p-1 hover:bg-muted", m.rating === 1 && "text-emerald-600")}>
              <ThumbsUp className="h-3.5 w-3.5" />
            </button>
            <button type="button" aria-label="Bad answer" onClick={() => onRate(m, m.rating === -1 ? 0 : -1)} className={cn("rounded p-1 hover:bg-muted", m.rating === -1 && "text-red-600")}>
              <ThumbsDown className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ChatBody({ pathname, convId, setConvId, explain, onExplainTaken, canScan = false, hasDrafts = false, voiceOn = false }) {
  const voiceState = useVoice();
  const voice = voiceOn ? voiceState : null;
  // The language of a question that came from the microphone (cleared once sent).
  const spokenRef = useRef(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [status, setStatus] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [showList, setShowList] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef(null);
  const endRef = useRef(null);

  const loadList = useCallback(async () => {
    try {
      setConversations((await getJson("/api/ai/conversations")).conversations || []);
    } catch {
      setConversations([]);
    }
  }, []);

  useEffect(() => {
    getJson(`/api/ai/status?page=${encodeURIComponent(pathname || "")}`)
      .then(setStatus)
      .catch((e) => setStatus({ ready: false, message: e.message, suggestions: [] }));
    loadList();
  }, [pathname, loadList]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  // Reopening the panel shows the conversation it was closed on.
  useEffect(() => {
    if (!convId) return;
    getJson(`/api/ai/conversations/${convId}`)
      .then((d) => setMessages(d.messages || []))
      .catch(() => setConvId(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openConversation = async (id) => {
    setShowList(false);
    setConvId(id);
    try {
      const d = await getJson(`/api/ai/conversations/${id}`);
      setMessages(d.messages || []);
    } catch (e) {
      setMessages([{ role: "assistant", error: e.message }]);
    }
  };

  const newChat = () => {
    abortRef.current?.abort();
    setConvId(null);
    setMessages([]);
    setShowList(false);
  };

  const removeConversation = async (id) => {
    try {
      await getJson(`/api/ai/conversations/${id}`, { method: "DELETE" });
      if (id === convId) newChat();
      loadList();
    } catch {
      /* stays in the list */
    }
  };

  const rate = async (m, rating) => {
    setMessages((list) => list.map((x) => (x === m ? { ...x, rating } : x)));
    try {
      await getJson("/api/ai/feedback", { method: "POST", body: JSON.stringify({ messageId: m.id, rating }) });
    } catch {
      /* the thumb stays as clicked; it is only feedback */
    }
  };

  const ask = async (q, opts = {}) => {
    const question = String(q ?? input).trim();
    if (!question || (busy && !opts.explain)) return;
    // Spoken in Urdu → the answer in Urdu, read aloud (components/ai/VoiceControls.jsx).
    const spoken = opts.explain ? null : opts.spoken !== undefined ? opts.spoken : spokenRef.current;
    spokenRef.current = null;
    let answerText = "";
    let failed = false;
    setInput("");
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const answer = { role: "assistant", text: "", tools: [], sources: [], pending: true };
    setMessages((list) => [...list, ...(opts.silent ? [] : [{ role: "user", text: question }]), answer]);
    const patch = (fn) =>
      setMessages((list) => {
        const copy = [...list];
        copy[copy.length - 1] = fn({ ...copy[copy.length - 1] });
        return copy;
      });
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          conversationId: opts.explain ? null : convId,
          page: pathname,
          pageTitle: typeof document !== "undefined" ? document.title : null,
          ...(opts.explain ? { explain: opts.explain } : {}),
          ...(opts.fresh ? { fresh: true } : {}),
          ...(spoken && spoken.toLowerCase().startsWith("ur") ? { spokenLanguage: "ur" } : {}),
        }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        let msg = `Request failed (${res.status})`;
        try {
          msg = (await res.json()).error || msg;
        } catch {
          /* keep the status text */
        }
        throw new Error(msg);
      }
      await readSse(res, (event, data) => {
        if (event === "meta") {
          if (data.conversationId) setConvId(data.conversationId);
          patch((m) => ({ ...m, model: data.model }));
        } else if (event === "text") {
          answerText += data.delta || "";
          patch((m) => ({ ...m, text: (m.text || "") + (data.delta || "") }));
        } else if (event === "reset") {
          answerText = "";
          patch((m) => ({ ...m, text: "" }));
        }
        else if (event === "tool")
          patch((m) => {
            const tools = [...(m.tools || [])];
            const i = tools.findIndex((t) => t.id === data.id);
            if (i >= 0) tools[i] = data;
            else tools.push(data);
            return { ...m, tools };
          });
        else if (event === "sources") patch((m) => ({ ...m, sources: data.sources || [] }));
        else if (event === "done") patch((m) => ({ ...m, pending: false, id: data.messageId, verified: data.verified, unverified: data.unverified, model: data.model, rating: 0, fromCache: data.fromCache || null, truncated: Boolean(data.truncated) }));
        else if (event === "error") {
          failed = true;
          patch((m) => ({ ...m, pending: false, error: data.message || "The assistant could not answer." }));
        }
      });
      patch((m) => ({ ...m, pending: false }));
      // A spoken question gets a spoken answer (when the browser has the voice).
      if (spoken && !failed && answerText.trim() && voice?.canSpeak) speakText(answerText, spoken);
      loadList();
    } catch (e) {
      patch((m) => ({ ...m, pending: false, error: e.name === "AbortError" ? "Stopped." : e.message }));
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  // Explain: the ERP's facts first (no key needed), then the assistant's words.
  const explainRun = useRef(0);
  useEffect(() => {
    if (!explain) return;
    onExplainTaken();
    const run = ++explainRun.current;
    const stale = () => run !== explainRun.current;
    (async () => {
      abortRef.current?.abort();
      setConvId(null);
      setShowList(false);
      setMessages([{ role: "assistant", pending: true, text: "", tools: [] }]);
      setBusy(true);
      let facts;
      try {
        facts = await getJson("/api/ai/explain", { method: "POST", body: JSON.stringify({ context: explain }) });
      } catch (e) {
        if (!stale()) setMessages([{ role: "assistant", error: e.message }]);
        setBusy(false);
        return;
      }
      if (stale()) return;
      setMessages([
        { role: "user", text: facts.question },
        { role: "assistant", text: facts.markdown, facts: true, sources: (facts.links || []).map((l) => ({ type: "report", label: l.label, href: l.href })) },
      ]);
      let st = status;
      try {
        st = st || (await getJson(`/api/ai/status?page=${encodeURIComponent(pathname || "")}`));
      } catch {
        st = null;
      }
      setBusy(false);
      if (stale()) return;
      if (st?.ready) ask(facts.question, { explain, silent: true });
      else
        setMessages((list) =>
          list.map((m, i) => (i === list.length - 1 ? { ...m, factsNote: "the AI is not connected, so these are the figures only" } : m)),
        );
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [explain]);

  const notReady = status && !status.ready;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2.5 pr-12">
        {showList ? (
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setShowList(false)} aria-label="Back to the chat">
            <ChevronLeft className="h-4 w-4" />
          </Button>
        ) : (
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#800000] to-[#5c0000] text-white">
            <Sparkles className="h-4 w-4" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <SheetTitle className="text-sm font-semibold">{showList ? "Your conversations" : "AI assistant"}</SheetTitle>
          <SheetDescription className="truncate text-[11px]">Answers from your reports — read-only</SheetDescription>
        </div>
        {!showList && (
          <>
            {hasDrafts && (
              <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" asChild>
                <Link href="/accounting/ai/drafts">Drafts</Link>
              </Button>
            )}
            <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => setShowList(true)}>
              History
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={newChat} aria-label="New chat">
              <MessageSquarePlus className="h-4 w-4" />
            </Button>
          </>
        )}
      </div>

      {showList ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          <Button variant="outline" size="sm" className="mb-2 w-full justify-start gap-2" onClick={newChat}>
            <Plus className="h-4 w-4" /> New chat
          </Button>
          {conversations.length === 0 && <p className="p-3 text-center text-sm text-muted-foreground">No conversations yet.</p>}
          {conversations.map((c) => (
            <div key={c.id} className={cn("group flex items-center gap-1 rounded-md px-2 py-2 hover:bg-muted", c.id === convId && "bg-muted")}>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openConversation(c.id)}>
                <p className="truncate text-sm">{c.title}</p>
                <p className="text-[11px] text-muted-foreground">{new Date(c.updated_at).toLocaleString()}</p>
              </button>
              <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground" onClick={() => removeConversation(c.id)} aria-label="Delete conversation">
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3">
            {notReady && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                <p className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  {status.message || "The AI assistant is not available right now."}
                </p>
                {status.can?.manage && (
                  <Link href="/admin/ai" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary underline">
                    <Settings2 className="h-3.5 w-3.5" /> Open Admin → AI
                  </Link>
                )}
              </div>
            )}
            {!notReady && messages.length === 0 && (
              <div className="space-y-3 pt-2">
                <p className="text-sm text-muted-foreground">
                  Ask about your figures (sales, stock, ledgers, outstanding …) or how to do something in the ERP. Answers come only from the reports you may open.
                </p>
                {status?.suggestions?.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    {status.suggestions.map((s) => (
                      <button key={s} type="button" onClick={() => ask(s)} className="rounded-lg border border-border bg-background px-3 py-2 text-left text-sm hover:border-primary/40 hover:bg-primary/5">
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {messages.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className="flex justify-end">
                  <p dir="auto" lang={hasUrdu(m.text) ? "ur" : undefined} className={cn("max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-sm text-primary-foreground", hasUrdu(m.text) && "urdu-text")}>{m.text}</p>
                </div>
              ) : (
                <AssistantMessage key={i} m={m} onRate={rate} voice={voice} onFresh={messages[i - 1]?.role === "user" && !busy ? () => ask(messages[i - 1].text, { fresh: true, spoken: null }) : null} />
              ),
            )}
            <div ref={endRef} />
          </div>
          <form
            className="border-t border-border p-2"
            onSubmit={(e) => {
              e.preventDefault();
              ask();
            }}
          >
            <div className="flex items-end gap-2">
              {canScan && (
                <Button type="button" size="icon" variant="outline" className="h-11 w-11 shrink-0" onClick={() => setScanOpen(true)} aria-label="Scan a bill into a draft" title="Scan a bill into a draft">
                  <ScanLine className="h-4 w-4" />
                </Button>
              )}
              <Textarea
                value={input}
                onChange={(e) => {
                  // A box cleared by hand is a new, typed question.
                  if (!e.target.value.trim()) spokenRef.current = null;
                  setInput(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    ask();
                  }
                }}
                rows={2}
                dir="auto"
                maxLength={status?.maxQuestionChars || 4000}
                disabled={notReady}
                placeholder={notReady ? "Not connected yet" : "Ask a question… (Enter to send)"}
                className={cn("min-h-[44px] flex-1 resize-none text-sm", hasUrdu(input) && "urdu-text")}
              />
              {voice?.canListen && !busy && <MicButton lang={voice.lang} disabled={notReady} onText={(t, lang) => {
                    spokenRef.current = lang;
                    setInput((v) => (v ? `${v} ${t}` : t));
                  }} />}
              {busy ? (
                <Button type="button" size="icon" variant="outline" className="h-11 w-11 shrink-0" onClick={() => abortRef.current?.abort()} aria-label="Stop">
                  <Square className="h-4 w-4" />
                </Button>
              ) : (
                <Button type="submit" size="icon" className="h-11 w-11 shrink-0" disabled={!input.trim() || notReady} aria-label="Send">
                  <ArrowUp className="h-4 w-4" />
                </Button>
              )}
            </div>
            {voice && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                {(voice.canListen || voice.canSpeak) && (
                  <span className="flex items-center gap-1.5">
                    Voice
                    <VoiceLangSwitch lang={voice.lang} setLang={voice.setLang} disabled={busy} />
                  </span>
                )}
                {voice.why && <span>{voice.why}</span>}
              </div>
            )}
          </form>
        </>
      )}
      {canScan && <ScanBillDialog open={scanOpen} onOpenChange={setScanOpen} />}
    </div>
  );
}

export default function AssistantPanel() {
  const features = useFeatures();
  const { can, loading } = usePermissions();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [convId, setConvId] = useState(null);
  const [explain, setExplain] = useState(null);
  const enabled = features.on("ai.assistant") && !loading && can("ai.chat");

  // An Explain button anywhere (lib/ai/explainClient.js) opens the panel with its context.
  useEffect(() => {
    if (!enabled) return undefined;
    const onExplain = (e) => {
      if (!e.detail) return;
      setExplain({ ...e.detail });
      setOpen(true);
    };
    window.addEventListener(EXPLAIN_EVENT, onExplain);
    return () => window.removeEventListener(EXPLAIN_EVENT, onExplain);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);

  if (!enabled) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="AI assistant (Ctrl+J)"
        aria-label="Open the AI assistant"
        className={cn(
          "fixed bottom-4 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#800000] to-[#5c0000] text-white shadow-lg shadow-red-900/30 transition hover:scale-105 print:hidden",
          open && "hidden",
        )}
      >
        <Sparkles className="h-5 w-5" />
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-md md:max-w-lg">
          {open && (
            <ChatBody
              pathname={pathname}
              convId={convId}
              setConvId={setConvId}
              explain={explain}
              onExplainTaken={() => setExplain(null)}
              canScan={aiFeatureOn(features, AI_PHASE3_FEATURES.billScan) && can(AI_PERMS.scan)}
              voiceOn={aiFeatureOn(features, AI_PHASE4_FEATURES.voice)}
              hasDrafts={aiFeatureOn(features, AI_PHASE3_FEATURES.billScan) || aiFeatureOn(features, AI_PHASE3_FEATURES.draftFromChat)}
            />
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
