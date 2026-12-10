"use client";
// components/ai/VoiceControls.jsx — voice in the AI chat (phase 4, feature
// ai.voice). Everything is done by the BROWSER (Web Speech API): speech →
// text with SpeechRecognition, text → speech with speechSynthesis — no server
// call, no AI cost, nothing recorded. Language English / Urdu (ur-PK), chosen
// with the switch beside the box and remembered on this browser only
// (localStorage, a per-viewer convenience).
// A question spoken in Urdu is sent with spokenLanguage "ur" → the answer comes
// in Urdu (lib/ai/prompt.js replyLanguageOf) and is read aloud by itself when
// the browser has an Urdu voice (Microsoft Edge has one; Chrome usually not —
// then one line says so). A browser without support gets no button and one
// line saying why.
import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Square, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const VOICE_LANGS = [
  { value: "en-US", label: "English", short: "EN" },
  { value: "ur-PK", label: "اردو", short: "اردو" },
];
const KEY = "ai.voice.lang";
const URDU_TEXT = /[؀-ۿ]/;

const recognitionClass = () => (typeof window === "undefined" ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null);
const synthesis = () => (typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null);
const isUrdu = (lang) => String(lang || "").toLowerCase().startsWith("ur");

/** The browser's voice for a language ("ur-PK" → any Urdu voice), or null. */
function voiceFor(lang) {
  const synth = synthesis();
  if (!synth) return null;
  const want = String(lang || "").toLowerCase();
  const voices = synth.getVoices();
  return voices.find((v) => v.lang?.toLowerCase().replace("_", "-") === want) || voices.find((v) => v.lang?.toLowerCase().startsWith(want.slice(0, 2))) || null;
}

/** Markdown → plain words for reading aloud. */
const plainText = (md) =>
  String(md || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_`>|]/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Read a text aloud — Urdu-script text in Urdu, else the chosen language.
 * → true when started; false when the browser cannot (no speech, or no voice
 * for Urdu: an English voice would only spell the letters out).
 */
export function speakText(text, lang, { onEnd } = {}) {
  const synth = synthesis();
  if (!synth || !text) return false;
  const want = URDU_TEXT.test(text) ? "ur-PK" : lang || "en-US";
  const voice = voiceFor(want);
  if (isUrdu(want) && !voice) return false;
  const u = new SpeechSynthesisUtterance(plainText(text).slice(0, 4000));
  u.lang = want;
  if (voice) u.voice = voice;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  synth.cancel();
  synth.speak(u);
  return true;
}
export const stopSpeaking = () => synthesis()?.cancel();

/** { lang, setLang, canListen, canSpeak, hasUrduVoice, why } — support is known only in the browser. */
export function useVoice() {
  const [lang, setLangState] = useState("en-US");
  const [support, setSupport] = useState({ canListen: false, canSpeak: false, hasUrduVoice: false, ready: false });
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(KEY);
      if (VOICE_LANGS.some((l) => l.value === saved)) setLangState(saved);
    } catch {
      /* private window: default language */
    }
    const synth = synthesis();
    // Voices arrive late in Chrome / Edge (voiceschanged).
    const read = () => setSupport({ canListen: Boolean(recognitionClass()), canSpeak: Boolean(synth), hasUrduVoice: Boolean(voiceFor("ur-PK")), ready: true });
    read();
    synth?.addEventListener?.("voiceschanged", read);
    return () => synth?.removeEventListener?.("voiceschanged", read);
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
        : isUrdu(lang) && !support.hasUrduVoice
          ? "Urdu answers come as text: this browser has no Urdu voice to read them aloud (Microsoft Edge has one)."
          : null;
  return { lang, setLang, ...support, why };
}

/** English | اردو — the language the microphone listens in (and answers are spoken in). */
export function VoiceLangSwitch({ lang, setLang, disabled }) {
  return (
    <div role="radiogroup" aria-label="Voice language" className="inline-flex overflow-hidden rounded-full border border-border text-[11px]">
      {VOICE_LANGS.map((l) => {
        const on = l.value === lang;
        return (
          <button
            key={l.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => setLang(l.value)}
            title={l.label}
            className={cn("px-2.5 py-0.5 font-semibold transition-colors", on ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-muted")}
          >
            {l.short}
          </button>
        );
      })}
    </div>
  );
}

/** The microphone: one question by speech; the text goes into the box to check before sending. onText(text, lang). */
export function MicButton({ lang, onText, disabled }) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState(null);
  const recRef = useRef(null);
  useEffect(() => () => recRef.current?.abort?.(), []);
  const Rec = recognitionClass();
  if (!Rec) return null;
  const start = () => {
    setError(null);
    stopSpeaking();
    const rec = new Rec();
    rec.lang = lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const text = Array.from(e.results).map((r) => r[0]?.transcript || "").join(" ").trim();
      if (text) onText(text, lang);
    };
    rec.onerror = (e) =>
      setError(
        e.error === "not-allowed"
          ? "Microphone not allowed — allow it in the browser."
          : e.error === "no-speech"
            ? "Nothing heard."
            : e.error === "language-not-supported"
              ? "This browser cannot listen in this language."
              : `Voice: ${e.error}`,
      );
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };
  const label = isUrdu(lang) ? "اردو میں بولیں" : "Speak the question";
  return (
    <span className="relative">
      <Button
        type="button"
        size="icon"
        variant={listening ? "default" : "outline"}
        className={cn("h-11 w-11 shrink-0", listening && "animate-pulse")}
        onClick={listening ? () => recRef.current?.stop() : start}
        disabled={disabled}
        aria-label={listening ? "Stop listening" : label}
        title={error || (listening ? "Listening… (click to stop)" : label)}
      >
        {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
      </Button>
      {error && <span className="absolute -top-5 right-0 whitespace-nowrap text-[10.5px] text-red-700">{error}</span>}
    </span>
  );
}

/** Read an answer aloud (Urdu script → Urdu voice), or stop. */
export function SpeakButton({ text, lang }) {
  const [speaking, setSpeaking] = useState(false);
  const [note, setNote] = useState(null);
  useEffect(() => () => stopSpeaking(), []);
  if (!synthesis() || !text) return null;
  const toggle = () => {
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    const started = speakText(text, lang, { onEnd: () => setSpeaking(false) });
    setSpeaking(started);
    setNote(started ? null : "No Urdu voice in this browser (Microsoft Edge has one).");
  };
  return (
    <button
      type="button"
      aria-label={speaking ? "Stop reading" : "Read aloud"}
      title={note || (speaking ? "Stop reading" : "Read aloud")}
      onClick={toggle}
      className={cn("rounded p-1 hover:bg-muted", speaking && "text-primary", note && "text-amber-600")}
    >
      {speaking ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
    </button>
  );
}
