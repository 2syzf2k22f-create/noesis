"use client";
// Where each class is up to: tick topics covered in class, mark the one being taught now. Revision and
// Apollo leave untaught topics alone (unless they're on a test).
import { useCallback, useEffect, useState } from "react";
import u from "./ui.module.css";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
const post = (b: object) => fetch("/api/classprogress", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json());

export function ClassProgress() {
  const [d, setD] = useState<A[] | null>(null);
  const [subj, setSubj] = useState("Maths");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => fetch("/api/classprogress").then((r) => r.json()).then(setD).catch(() => {}), []);
  useEffect(() => { void load(); }, [load]);
  if (!d) return <div className="label">Loading…</div>;
  const s = d.find((x) => x.subject === subj) ?? d[0];
  const set = async (code: string, status: string | null, upto = false) => { setBusy(true); await post({ subject: s.subject, code, status, upto }); await load(); setBusy(false); };
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div className={u.row} style={{ gap: 4, flexWrap: "wrap" }}>{d.map((x) => <button key={x.subject} className="pill" data-active={x.subject === subj} onClick={() => setSubj(x.subject)}>{x.subject}{x.started ? ` · ${x.done}/${x.heads.length}` : ""}</button>)}</div>
      <small className="label">{s.started ? `Up to: ${s.heads.filter((h: A) => h.status === "current").map((h: A) => `${h.code} ${h.title}`).join(", ") || "nothing marked as current"}. Topics after that are left out of revision until you get to them.` : "Nothing marked yet, so revision can pick any topic. Click ▶ on the topic you're doing now: everything before it is ticked as done."}</small>
      <div style={{ display: "grid", gap: 2, maxHeight: 420, overflow: "auto" }}>
        {s.heads.map((h: A, i: number) => {
          const head = h.parent && h.parent !== s.heads[i - 1]?.parent ? <div key={`p${h.code}`} className="label" style={{ marginTop: 6, fontWeight: 700 }}>{h.parent}</div> : null;
          return [head, <div key={h.code} className={u.row} style={{ gap: 6, alignItems: "center", padding: "3px 6px", borderRadius: 6, background: h.status === "current" ? "color-mix(in srgb, var(--accent) 18%, transparent)" : undefined, opacity: h.status ? 1 : 0.7 }}>
            <button className="pill" disabled={busy} title="Covered in class" data-active={h.status === "done"} onClick={() => void set(h.code, h.status === "done" ? null : "done")} style={{ padding: "2px 8px" }}>✓</button>
            <button className="pill" disabled={busy} title="Doing this now (ticks everything before it)" data-active={h.status === "current"} onClick={() => void set(h.code, h.status === "current" ? "done" : "current", h.status !== "current")} style={{ padding: "2px 8px" }}>▶</button>
            <span style={{ fontSize: 13 }}><b>{h.code}</b> {h.title}</span>
          </div>];
        })}
      </div>
    </div>
  );
}
