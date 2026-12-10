"use client";
// components/ai/FormSuggestions.jsx — "Suggestions while filling forms"
// (feature ai.formSuggest; GET /api/ai/suggest; no AI, no tokens). Shown
// INSIDE the form, never as an extra panel (nothing to scroll past):
//   • a line's empty Rate / Qty / Amount / narration box shows this party's
//     last rate / usual qty … faded, like a placeholder, with a small ↵ —
//     click ↵ or press Tab in that box to take it; hover ↵ for the date and
//     the document it came from;
//   • an empty header Godown / Narration gets one small line under it
//     ("Usual: … Use").
// Nothing changes unless the person takes a value. A box that is read-only
// (e.g. the rate of a Free of Cost order) gets no hint. Which forms and fields:
// lib/ai/suggestForms.js. Wiring: components/Category/Form.jsx
// (useFormSuggestions → LineHint around a line input, MasterHint under a
// header field).
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { CornerDownLeft, History } from "lucide-react";
import { useFeatures } from "@/hooks/useFeatures";
import { AI_PHASE3_FEATURES, aiFeatureOn } from "@/lib/ai/catalog";
import { pickedId, SUGGEST_FORMS } from "@/lib/ai/suggestForms";

const nf = (v) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 4 });
const isEmpty = (v) => v == null || String(v).trim() === "" || Number(v) === 0;
const godownValue = (g) => (g ? { value: String(g.code), label: `${g.code} - ${g.name}` } : null);
const since = (x) => [x.lastDoc?.label, x.count > 1 ? `${x.count} documents` : null].filter(Boolean).join(" · ");

/**
 * The suggestions for this form, fetched once per party + set of line keys.
 * → { line(index, fieldName, lineData) → hint | null, master(fieldName) → hint | null }
 *   hint = { value, text, title }
 */
export function useFormSuggestions({ type, mode, masterData, mainLines }) {
  const features = useFeatures();
  const cfg = SUGGEST_FORMS[type];
  const on = Boolean(cfg) && mode !== "view" && aiFeatureOn(features, AI_PHASE3_FEATURES.formSuggest);
  const party = on && cfg.partyField ? pickedId(masterData?.[cfg.partyField]) : null;
  const keys = useMemo(
    () => (on ? [...new Set((mainLines || []).map((l) => pickedId(l?.[cfg.lineKey])).filter(Boolean))].sort((a, b) => a - b) : []),
    [on, mainLines, cfg],
  );
  const ready = on && (!cfg.partyField || party) && (keys.length > 0 || party);
  const q = useQuery({
    queryKey: ["ai-suggest", type, party, keys.join(",")],
    queryFn: async () => {
      const res = await fetch(`/api/ai/suggest?form=${type}&party=${party || ""}&keys=${keys.join(",")}`);
      if (!res.ok) return null;
      return res.json();
    },
    enabled: Boolean(ready),
    staleTime: 60_000,
    retry: false,
    placeholderData: (prev) => prev,
  });
  const s = ready ? q.data : null;

  const line = (index, fieldName, data) => {
    if (!s || !data) return null;
    const key = pickedId(data[cfg.lineKey]);
    const x = key ? s.lines?.[key] : null;
    if (!x || !isEmpty(data[fieldName])) return null;
    if (fieldName === cfg.rateField && x.lastRate != null)
      return { value: x.lastRate, text: nf(x.lastRate), title: `Last rate ${nf(x.lastRate)}${x.lastRateDate ? ` on ${x.lastRateDate}` : ""} — ${since(x)}` };
    if (fieldName === cfg.qtyField && x.usualQty != null) return { value: x.usualQty, text: nf(x.usualQty), title: `Usual qty for this party — ${since(x)}` };
    if (fieldName === cfg.amountField && x.lastAmount != null) return { value: x.lastAmount, text: nf(x.lastAmount), title: `Last amount — ${since(x)}` };
    if (fieldName === cfg.lineNarrationField && x.lastNarration) return { value: x.lastNarration, text: String(x.lastNarration).slice(0, 40), title: `Last narration: ${x.lastNarration}` };
    return null;
  };

  const master = (fieldName) => {
    const p = s?.party;
    if (!p) return null;
    if (fieldName === cfg.godownField && p.godown && !pickedId(masterData?.[fieldName]))
      return { value: godownValue(p.godown), text: p.godown.name, title: `Godown used most on this party's last ${p.documents || ""} documents` };
    if (fieldName === cfg.narrationField && p.narration && !String(masterData?.[fieldName] || "").trim())
      return { value: p.narration, text: String(p.narration).slice(0, 80), title: `Last narration: ${p.narration}` };
    return null;
  };

  return { line, master };
}

/**
 * Around a line input: the hint faded inside the empty box + a ↵ to take it.
 * Tab in the box also takes it (and moves on as usual).
 */
export function LineHint({ hint, onUse, children, box = "input" }) {
  // box "input" = the form's 38px input with its icon on the left; "textarea" = no icon, text from the top.
  const area = box === "textarea" ? "top-0 h-9 left-3 right-8" : "top-0 h-[38px] left-8 right-8";
  if (!hint) return children;
  return (
    <div
      className="relative"
      onKeyDownCapture={(e) => {
        if (e.key === "Tab" && !e.shiftKey && !e.altKey && !e.ctrlKey) onUse();
      }}
    >
      {children}
      <span className={`pointer-events-none absolute ${area} flex items-center overflow-hidden whitespace-nowrap text-[12.5px] italic text-muted-foreground/60`}>
        {hint.text}
      </span>
      <button
        type="button"
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onUse}
        title={`${hint.title}\nClick or press Tab to use it.`}
        aria-label={`Use ${hint.text}`}
        className="absolute right-1.5 top-[9px] flex h-5 w-5 items-center justify-center rounded text-primary/70 hover:bg-primary/10 hover:text-primary"
      >
        <CornerDownLeft className="h-3 w-3" />
      </button>
    </div>
  );
}

/** Under an empty header field: "Usual: <value> · Use". */
export function MasterHint({ hint, onUse }) {
  if (!hint) return null;
  return (
    <p className="mt-1 flex min-w-0 items-center gap-1 text-[11.5px] text-muted-foreground" title={hint.title}>
      <History className="h-3 w-3 shrink-0 text-primary/70" />
      <span className="truncate">
        Usual: <span className="italic">{hint.text}</span>
      </span>
      <button type="button" onClick={onUse} className="shrink-0 rounded px-1 font-semibold text-primary hover:bg-primary/10">
        Use
      </button>
    </p>
  );
}
