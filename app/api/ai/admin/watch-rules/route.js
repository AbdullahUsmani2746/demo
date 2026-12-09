// /api/ai/admin/watch-rules — Admin → AI → Watch rules: list, add, change (?id=),
// delete (?id=, only a rule that found nothing — otherwise switch it off).
// Right ai.manage, features ai.assistant + ai.watch; validation in lib/ai/admin.js.
import { crudHandlers } from "@/lib/ai/admin";

export const dynamic = "force-dynamic";

const h = crudHandlers("watch-rules");
export const GET = h.GET;
export const POST = h.POST;
export const PUT = h.PUT;
export const DELETE = h.DELETE;
