"use client";
// components/ai/ExplainButton.jsx — the "Explain" button (feature ai.explain,
// with ai.assistant, right ai.chat). Hidden — not disabled — when off.
// useExplainEnabled() for screens that draw their own button.
import { Sparkles } from "lucide-react";
import { useFeatures } from "@/hooks/useFeatures";
import { usePermissions } from "@/hooks/usePermissions";
import { aiFeatureOn } from "@/lib/ai/catalog";
import { openExplain } from "@/lib/ai/explainClient";
import { cn } from "@/lib/utils";

export function useExplainEnabled() {
  const features = useFeatures();
  const { can, loading } = usePermissions();
  return aiFeatureOn(features, "ai.explain") && !loading && can("ai.chat");
}

export default function ExplainButton({ context, getContext, label = "Explain", className, compact = false, title = "Explain with the AI assistant" }) {
  const enabled = useExplainEnabled();
  if (!enabled) return null;
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        openExplain(getContext ? getContext() : context);
      }}
      className={cn(
        compact
          ? "inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#800000]/25 bg-background/90 text-[#800000] shadow-sm hover:bg-[#800000]/10 print:hidden"
          : "inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#800000]/30 bg-background px-2.5 text-[12.5px] font-medium text-[#800000] hover:bg-[#800000]/5 print:hidden",
        className,
      )}
    >
      <Sparkles className="h-3.5 w-3.5" />
      {!compact && label}
    </button>
  );
}
