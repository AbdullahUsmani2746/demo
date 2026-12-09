// /api/ai/admin/providers — Admin → AI (providers): list, add, change (?id=), delete (?id=).
// Right ai.manage, feature ai.assistant; validation and rules in lib/ai/admin.js.
import { crudHandlers } from "@/lib/ai/admin";

export const dynamic = "force-dynamic";

const h = crudHandlers("providers");
export const GET = h.GET;
export const POST = h.POST;
export const PUT = h.PUT;
export const DELETE = h.DELETE;
