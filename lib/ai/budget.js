// lib/ai/budget.js — monthly AI spend limits (ai_budgets, Admin → AI → Budgets).
// A budget applies to the whole company, to everyone holding a role, or to one
// person. Spend = this calendar month's cost of answers (ai_messages.cost).
// Any applicable budget used up → the question is refused with a plain
// message; the lowest max_tier among them caps the models (cheaper ones only).
import prisma from "@/lib/prisma";
import { rolesOf } from "@/lib/auth/roles";
import { tierRank } from "@/lib/ai/catalog";

const monthStart = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1);
};

async function spend(where) {
  const r = await prisma.aiMessage.aggregate({ where: { ...where, created_at: { gte: monthStart() } }, _sum: { cost: true } });
  return Number(r._sum.cost || 0);
}

async function usersOfRole(code) {
  const users = await prisma.user.findMany({
    where: { OR: [{ role: code }, { extraRoles: { some: { role_code: code } } }] },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

const money = (n) => `USD ${Number(n).toFixed(2)}`;

/** { allowed, message, maxTier } for this person now. */
export async function checkBudget(session, budgets) {
  const userId = session.user.id;
  const roles = new Set(rolesOf(session));
  const applicable = budgets.filter(
    (b) => b.scope === "company" || (b.scope === "user" && b.scope_value === userId) || (b.scope === "role" && roles.has(b.scope_value)),
  );
  let maxTier = null;
  for (const b of applicable) {
    if (b.max_tier && (maxTier === null || tierRank(b.max_tier) < tierRank(maxTier))) maxTier = b.max_tier;
    if (b.monthly_limit == null) continue;
    const limit = Number(b.monthly_limit);
    let used;
    if (b.scope === "company") used = await spend({});
    else if (b.scope === "user") used = await spend({ user_id: userId });
    else used = await spend({ user_id: { in: await usersOfRole(b.scope_value) } });
    if (used >= limit) {
      const who = b.scope === "company" ? "the company" : b.scope === "role" ? `the role ${b.scope_value}` : "you";
      return {
        allowed: false,
        maxTier,
        message: `The AI budget for ${who} this month (${money(limit)}) is used up (${money(used)}). An administrator can raise it on Admin → AI → Budgets.`,
      };
    }
  }
  return { allowed: true, maxTier, message: null };
}
