"use client";
// /accounting/ai/drafts/<id> — the "Open draft" link (chat answers, the drafts
// list): shows the draft's review card; "Open as draft" puts it into its form.
// Only the person's own draft (the API answers 404 for anyone else's).
import { use } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, HR_MAIN, HR_PAGE, PageHeader } from "@/components/HR/shared";
import DraftReview from "@/components/ai/DraftReview";

export default function AiDraftPage({ params }) {
  const { id } = use(params);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ai-draft", id], queryFn: () => api(`/api/ai/drafts/${id}`), retry: false });
  return (
    <div className={HR_PAGE}>
      <PageHeader
        icon={Sparkles}
        title="AI draft"
        subtitle="Prepared by the AI, checked by the ERP — not saved. Open it in the form, check it and save it yourself."
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link href="/accounting/ai/drafts" className="gap-1"><ArrowLeft className="h-4 w-4" /> My AI drafts</Link>
          </Button>
        }
      />
      <main className={HR_MAIN}>
        <section className="mx-auto max-w-3xl rounded-xl border border-border bg-background p-3 sm:p-5">
          {q.isLoading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>}
          {q.error && <p className="text-sm text-red-700">{q.error.message}</p>}
          {q.data?.draft && (
            <DraftReview
              draft={q.data.draft}
              onChanged={(d) => (d ? window.location.assign(`/accounting/ai/drafts/${d.id}`) : qc.invalidateQueries({ queryKey: ["ai-draft", id] }))}
            />
          )}
        </section>
      </main>
    </div>
  );
}
