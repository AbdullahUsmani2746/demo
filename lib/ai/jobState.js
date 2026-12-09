// lib/ai/jobState.js — where the AI background jobs keep their place
// (ai_job_state): last run time and watermark (last voucher tran_id looked at)
// per job / watch rule. Bookkeeping only — not audited (lib/audit/logger.js),
// like the notification inbox; the findings and decisions themselves are.
import prisma from "@/lib/prisma";

export async function getJobState(code) {
  return prisma.aiJobState.findUnique({ where: { code } });
}

export async function setJobState(code, data) {
  return prisma.aiJobState.upsert({
    where: { code },
    update: { ...data, updated_at: new Date() },
    create: { code, ...data },
  });
}
