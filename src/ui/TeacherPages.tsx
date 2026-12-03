"use client";
// Your teachers' OneNote pages as Apollo keeps them: per subject and section, the useful bits it pulled out of each
// page and roughly where they're tagged. Read-only (the originals stay in OneNote).
import { useEffect, useMemo, useState } from "react";
import { RichText } from "./RichText";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
export function TeacherPages({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<A[] | null>(null);
  const [subject, setSubject] = useState("all");
  const [q, setQ] = useState("");
  useEffect(() => { void fetch("/api/notes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "teacher_index" }) }).then((r) => r.json()).then((j) => setRows(Array.isArray(j) ? j : [])).catch(() => setRows([])); }, []);
  const subs = useMemo(() => [...new Set((rows ?? []).map((r) => r.subject ?? "Other"))].sort(), [rows]);
  const shown = (rows ?? []).filter((r) => (subject === "all" || (r.subject ?? "Other") === subject) && (!q || `${r.title} ${r.section} ${r.nuggets.map((n: A) => n.excerpt).join(" ")}`.toLowerCase().includes(q.toLowerCase())));
  const bySection = useMemo(() => { const m = new Map<string, A[]>(); for (const r of shown) { const k = `${r.subject ?? "Other"} › ${r.section ?? "—"}`; m.set(k, [...(m.get(k) ?? []), r]); } return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })); }, [shown]);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2000, background: "rgba(0,0,0,.5)", display: "grid", placeItems: "center", padding: 12 }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(900px, 100%)", maxHeight: "90vh", overflow: "auto", background: "var(--bg)", borderRadius: 14, padding: 16, display: "grid", gap: 10, alignContent: "start" }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}><b style={{ flex: 1 }}>📘 Teacher OneNote: what Apollo kept</b><button className="pill" onClick={onClose}>Close</button></div>
        <small className="label">Only the useful bits from each page, roughly tagged to spec topics. The originals stay in OneNote.</small>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" style={{ flex: "1 1 180px", height: 32, padding: "0 10px", borderRadius: 8, background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)" }} />
          {["all", ...subs].map((s) => <button key={s} className="pill" data-active={subject === s} onClick={() => setSubject(s)}>{s === "all" ? "All" : s}</button>)}
        </div>
        {!rows ? <span className="label">Loading…</span> : !shown.length ? <span className="label">Nothing pulled yet.</span> : bySection.map(([sec, ps]) => (
          <div key={sec} style={{ display: "grid", gap: 4 }}>
            <small className="label">{sec}</small>
            {ps.map((p) => (
              <details key={p.id} style={{ padding: "6px 10px", borderRadius: 10, background: "var(--surface)" }}>
                <summary style={{ cursor: "pointer" }}>{p.title} <small className="label">· {p.nuggets.length ? `${p.nuggets.length} useful bit${p.nuggets.length > 1 ? "s" : ""}` : p.status === "filed" ? "nothing useful" : "not filed yet"}</small></summary>
                {p.nuggets.map((n: A) => <div key={n.id} style={{ margin: "6px 0", paddingLeft: 8, borderLeft: "3px solid var(--accent)" }}><small className="label">{n.code === "GENERAL" ? "General" : n.code}</small><RichText text={String(n.excerpt)} /></div>)}
              </details>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
