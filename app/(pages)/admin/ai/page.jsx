"use client";
// /admin/ai — Admin → AI assistant (right ai.manage; /admin/* area includes it,
// lib/auth/sessionGuard.js). The screen: components/ai/admin/AiAdmin.jsx.
import AiAdmin from "@/components/ai/admin/AiAdmin";

export default function AdminAiPage() {
  return <AiAdmin />;
}
