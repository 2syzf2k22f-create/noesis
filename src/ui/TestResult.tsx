"use client";
// A done test: its marks, grade, what it was on (topics / spec), notes, the upcoming-test page it came from (topics,
// readiness, revision) and the mistakes logged from it.
import { useEffect, useState } from "react";
import { RichText } from "./RichText";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
const data = (binds: object[]) => fetch("/api/data", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ binds }) }).then((r) => r.json());

export function TestResult({ row, onClose }: { row: A; onClose: () => void }) {
  const [up, setUp] = useState<A>(null);
  const [mist, setMist] = useState<A[]>([]);
  useEffect(() => {
    void data([{ table: "upcoming_tests", where: { subject: row.subject }, limit: 200 }, { table: "mistakes", where: { subject: row.subject }, limit: 500 }]).then((j) => {
      const ups: A[] = j?.[0]?.rows ?? [], d = String(row.date ?? "").slice(0, 10);
      const words = String(row.title ?? "").toLowerCase().split(/\W+/).filter((w: string) => w.length > 3);
      setUp(ups.find((t) => String(t.date).slice(0, 10) === d) ?? ups.find((t) => words.some((w) => String(t.title).toLowerCase().includes(w))) ?? false);
      setMist((j?.[1]?.rows ?? []).filter((m: A) => (d && String(m.created_at ?? "").slice(0, 10) === d) || words.some((w) => String(m.source ?? "").toLowerCase().includes(w))).slice(0, 20));
    }).catch(() => setUp(false));
  }, [row]);
  const topics: A[] = Array.isArray(row.topics) ? row.topics : [];
  const pct = row.pct ?? (row.score != null && row.total ? Math.round((row.score / row.total) * 100) : null);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2000, background: "rgba(0,0,0,.5)", display: "grid", placeItems: "center", padding: 12 }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(720px, 100%)", maxHeight: "90vh", overflow: "auto", background: "var(--bg)", borderRadius: 14, padding: 18, display: "grid", gap: 12, alignContent: "start" }}>
        <div style={{ display: "flex", gap: 8, alignItems: "start" }}>
          <div style={{ flex: 1 }}><b style={{ fontSize: 18 }}>{row.title ?? "Test"}</b><div className="label">{row.subject} · {row.date ? new Date(`${String(row.date).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", year: "numeric" }) : "no date"}{row.spec_code ? ` · spec ${row.spec_code}` : ""}</div></div>
          <button className="pill" onClick={onClose}>Close</button>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {[["Score", row.score != null ? `${row.score}${row.total ? ` / ${row.total}` : ""}` : "–"], ["Percent", pct != null ? `${pct}%` : "–"], ["Grade", row.grade ?? "–"]].map(([k, v]) => <div key={k} style={{ padding: "8px 14px", borderRadius: 10, background: "var(--surface)", minWidth: 110 }}><div className="label">{k}</div><b style={{ fontSize: 20 }}>{v}</b></div>)}
        </div>
        {topics.length > 0 && <div style={{ display: "grid", gap: 4 }}><b>What it was on</b>
          {topics.map((t, i) => typeof t === "string" ? <div key={i}>• {t}</div> : <div key={i} style={{ display: "flex", gap: 8, padding: "4px 8px", borderRadius: 8, background: "var(--surface)" }}><span style={{ flex: 1 }}>{t.code ? `${t.code} ` : ""}{t.topic ?? t.name ?? t.title ?? ""}</span>{t.marks != null && <b>{t.marks}{t.total != null ? `/${t.total}` : ""}</b>}</div>)}</div>}
        {up && <div style={{ display: "grid", gap: 4 }}><b>From your test list</b>
          <a href={`/s/school/tests/${up.id}`} className="pill" style={{ justifySelf: "start" }}>Open “{up.title}”: topics, revision and readiness →</a></div>}
        {row.notes && <div><b>Notes</b><RichText text={String(row.notes)} /></div>}
        {mist.length > 0 && <div style={{ display: "grid", gap: 4 }}><b>Mistakes logged ({mist.length})</b>{mist.map((m) => <div key={m.id} style={{ padding: "6px 8px", borderRadius: 8, background: "var(--surface)", fontSize: 13 }}><b>{m.topic ?? m.spec_code ?? ""}</b> {m.what}{m.fix ? <div className="label" style={{ textTransform: "none" }}>Fix: {m.fix}</div> : null}</div>)}</div>}
        {up === false && !topics.length && !row.notes && <small className="label">No topic breakdown was saved for this test. Ask Apollo to add what it covered.</small>}
      </div>
    </div>
  );
}
