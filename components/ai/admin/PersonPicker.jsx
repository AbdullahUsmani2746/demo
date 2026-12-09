"use client";
// components/ai/admin/PersonPicker.jsx — pick one login (Admin → AI: budgets,
// per-person morning summary). GET /api/ai/admin/people (right ai.manage).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { api, NativeSelect } from "@/components/HR/shared";

export default function PersonPicker({ value, onChange }) {
  const [search, setSearch] = useState("");
  const q = useQuery({ queryKey: ["ai-admin", "people", search], queryFn: () => api(`/api/ai/admin/people?search=${encodeURIComponent(search)}`) });
  const people = q.data?.people || [];
  return (
    <div className="space-y-1.5">
      <Input placeholder="Search name or email…" value={search} onChange={(e) => setSearch(e.target.value)} />
      <NativeSelect value={value || ""} onChange={(e) => onChange(e.target.value)} className="w-full">
        <option value="">Pick a person…</option>
        {value && !people.some((p) => p.id === value) && <option value={value}>{value}</option>}
        {people.map((p) => (
          <option key={p.id} value={p.id}>{p.name || p.email} — {p.email}</option>
        ))}
      </NativeSelect>
    </div>
  );
}
