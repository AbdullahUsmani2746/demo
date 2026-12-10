"use client";
// components/ai/VoiceControls.jsx — voice in the AI chat (phase 4, feature
// ai.voice). Everything is done by the BROWSER (Web Speech API): speech →
// text with SpeechRecognition, text → speech with speechSynthesis — no server
// call, no AI cost, nothing recorded. Language English / Urdu (ur-PK), chosen
// in the panel and remembered on this browser only (localStorage, a per-viewer
// convenience). A browser without support gets no button and one line saying
// why; the assistant replies in the language the question is in either way.
import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Square, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const VOICE_LANGS = [
  { value: "en-US", label: "English" },
  { value: "ur-PK", label: "اردو" },
];
const KEY = "ai.voice.lang";

const recognitionClass = () => (typeof window === "undefined" ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null);
const synthesis = () => (typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null);

/** { lang, setLang, canListen, canSpeak, why } — support is known only in the browser. */
export function useVoice() {
  const [lang, setLangState] = useState("en-US");
  const [support, setSupport] = useState({ canListen: false, canSpeak: false, ready: false });
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(KEY);
      if (VOICE_LANGS.some((l) => l.value === saved)) setLangState(saved);
    } catch {
      /* private window: default language */
    }
    setSupport({ canListen: Boolean(recognitionClass()), canSpeak: Boolean(synthesis()), ready: true });
  }, []);
  const setLang = (v) => {
    setLangState(v);
    try {
      window.localStorage.setItem(KEY, v);
    } catch {
      /* not remembered — fine */
    }
  };
  const why = !support.ready
    ? null
    : !support.canListen && !support.canSpeak
      ? "Voice is not available in this browser (use Chrome or Edge, or Safari on a phone)."
      : !support.canListen
        ? "Speaking a question is not available in this browser (use Chrome or Edge); answers can still be read aloud."
        : null;
  return { lang, setLang, ...support, why };
}

/** The microphone: one question by speech; the text goes into the box to check before sending. */
export function MicButton({ lang, onText, disabled }) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState(null);
  const recRef = useRef(null);
  useEffect(() => () => recRef.current?.abort?.(), []);
  const Rec = recognitionClass();
  if (!Rec) return null;
  const start = () => {
    setError(null);
    const rec = new Rec();
    rec.lang = lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const text = Array.from(e.results).map((r) => r[0]?.transcript || "").join(" ").trim();
      if (text) onText(text);
    };
    rec.onerror = (e) => setError(e.error === "not-allowed" ? "Microphone not allowed — allow it in the browser." : e.error === "no-speech" ? "Nothing heard." : `Voice: ${e.error}`);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };
  return (
    <span className="relative">
      <Button
        type="button"
        size="icon"
        variant={listening ? "default" : "outline"}
        className={cn("h-11 w-11 shrink-0", listening && "animate-pulse")}
        onClick={listening ? () => recRef.current?.stop() : start}
        disabled={disabled}
        aria-label={listening ? "Stop listening" : "Speak the question"}
        title={error || (listening ? "Listening… (click to stop)" : "Speak the question")}
      >
        {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
      </Button>
      {error && <span className="absolute -top-5 left-0 whitespace-nowrap text-[10.5px] text-red-700">{error}</span>}
    </span>
  );
}

/** Markdown → plain words for reading aloud. */
const plainText = (md) =>
  String(md || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_`>|]/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

/** Read an answer aloud in its own script's language (Urdu script → ur-PK), else the chosen one. */
export function SpeakButton({ text, lang }) {
  const [speaking, setSpeaking] = useState(false);
  const synth = synthesis();
  useEffect(() => () => synth?.cancel(), [synth]);
  if (!synth || !text) return null;
  const toggle = () => {
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(plainText(text).slice(0, 4000));
    u.lang = /[؀-ۿ]/.test(text) ? "ur-PK" : lang || "en-US";
    const voice = synth.getVoices().find((v) => v.lang?.toLowerCase().startsWith(u.lang.slice(0, 2).toLowerCase()));
    if (voice) u.voice = voice;
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    synth.cancel();
    synth.speak(u);
    setSpeaking(true);
  };
  return (
    <button type="button" aria-label={speaking ? "Stop reading" : "Read aloud"} title={speaking ? "Stop reading" : "Read aloud"} onClick={toggle} className={cn("rounded p-1 hover:bg-muted", speaking && "text-primary")}>
      {speaking ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
    </button>
  );
}
