"use client";
// Schoolwork plan: every open homework and upcoming test with the time it needs (your estimate, else Apollo's), how much
// is done and planned into Schoolwork blocks before it's due, and what spare time went to. Change an estimate and the
// Schoolwork blocks are re-planned.
import { useEffect, useState } from "react";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
const post = (body: A) => fetch("/api/revision", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
const rec = (table: string, id: string, data: A) => fetch("/api/records", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "update", table, id, data }) });
const when = (s: string) => new Date(s).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const nextLabel = (s: string | null) => (s ? new Date(`${s.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" }) + " " + s.slice(11, 16) : "");

function Bar({ need, done, planned }: { need: number; done: number; planned: number }) {
  const got = done + planned, ok = got >= need - 5;
  const pc = (n: number) => `${Math.min(100, (n / Math.max(need, 1)) * 100)}%`;
  return (
    <div title={`${done} done + ${planned} planned of ${need} min`} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11 }}>
      <div style={{ flex: 1, height: 6, borderRadius: 3, background: "#33415566", overflow: "hidden", display: "flex", minWidth: 60 }}>
        <div style={{ width: pc(done), background: "#30a46c" }} /><div style={{ width: pc(planned), background: "#60a5fa" }} />
      </div>
      <span style={{ color: ok ? "var(--text-dim)" : "#f97316", whiteSpace: "nowrap" }}>{got}/{need} min{ok ? "" : " ⚠"}</span>
    </div>
  );
}

function Minutes({ value, placeholder, onSave }: { value: number | null; placeholder: number; onSave: (n: number | null) => void }) {
  const [v, setV] = useState(value == null ? "" : String(value));
  return <input inputMode="numeric" value={v} placeholder={`${placeholder}`} onChange={(e) => setV(e.target.value.replace(/\D/g, ""))}
    onBlur={() => { const n = v === "" ? null : Number(v); if (n !== value) onSave(n); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
    title="Your estimate in minutes (blank = use Apollo's)" style={{ width: 54, padding: "3px 6px", borderRadius: 6, border: "1px solid var(--border)", background: "transparent", color: "inherit", fontSize: 12 }} />;
}

export function SchoolworkPlan() {
  const [d, setD] = useState<A>(null);
  const [msg, setMsg] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => { fetch("/api/revision?view=schoolwork").then((r) => r.json()).then(setD).catch(() => setD({ error: true })); }, [tick]);
  if (!d) return <div className="label">Loading…</div>;
  if (d.error) return <div className="label">Couldn&apos;t load the schoolwork plan.</div>;
  const replan = async (m: string) => { setMsg("Re-planning…"); const r = await post({ action: "allocate" }); setMsg(r.error ?? `${m}${r.short?.length ? ` · ⚠ short: ${r.short.map((x: A) => `${x.title} (${x.missing_min} min)`).join(", ")}` : " · everything fits"}`); setTick((t) => t + 1); };
  const last = d.last;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <button className="pill" data-active={d.auto} onClick={async () => { await post({ action: "auto_schoolwork", on: !d.auto }); setMsg(d.auto ? "Auto-planning off: Schoolwork blocks stay as they are." : "Auto-planning on."); setTick((t) => t + 1); }}>{d.auto ? "✅ Auto-plan Schoolwork" : "⏸ Auto-plan off"}</button>
        <button className="pill" onClick={() => void replan("Re-planned")}>↻ Re-plan now</button>
        {last && <small className="label">Next {last.days} days: {last.free_min} min of Schoolwork · {last.homework_min} homework · {last.test_min} test prep · {last.spare_min} spare (extra test revision / weak topics)</small>}
      </div>
      {last?.short?.length > 0 && <div style={{ padding: 8, borderRadius: 8, background: "#f9731622", fontSize: 13 }}>⚠ Not enough Schoolwork time before the deadline for: {last.short.map((x: A) => `${x.title} (${x.missing_min} min short)`).join(", ")}. Add time, lower an estimate, or ask Apollo.</div>}
      <b style={{ fontSize: 13 }}>Homework</b>
      {d.homework.length === 0 && <small className="label">No open homework.</small>}
      {d.homework.map((h: A) => (
        <div key={h.id} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "2px 10px", alignItems: "center" }}>
          <span style={{ fontSize: 13 }}><b>{h.title}</b> <small className="label">· {h.subject ?? ""} · due {when(h.due_at)}{h.next ? ` · next ${nextLabel(h.next)}` : ""}</small></span>
          <span style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 11 }} className="label">you <Minutes value={h.my_minutes} placeholder={h.est_minutes} onSave={async (n) => { await rec("homework", h.id, { my_minutes: n }); await replan(`Saved ${n ?? h.est_minutes} min for ${h.title}`); }} /> min{h.my_minutes == null ? ` (Apollo: ${h.est_minutes})` : ""}</span>
          <div style={{ gridColumn: "1 / -1" }}><Bar need={h.need} done={h.done} planned={h.planned} /></div>
        </div>
      ))}
      <b style={{ fontSize: 13 }}>Tests</b>
      {d.tests.length === 0 && <small className="label">No upcoming tests.</small>}
      {d.tests.map((t: A) => (
        <div key={t.id} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "2px 10px", alignItems: "center" }}>
          <span style={{ fontSize: 13 }}><b>📝 {t.title}</b> <small className="label">· {String(t.date).slice(0, 10)} {t.start_time ?? ""}{t.next ? ` · next ${nextLabel(t.next)}` : ""}</small></span>
          <span style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 11 }} className="label">prep <Minutes value={t.prep_minutes} placeholder={t.est} onSave={async (n) => { await post({ action: "prep", id: t.id, minutes: n }); setMsg(`Saved ${n ?? t.est} min prep for ${t.title} and re-planned`); setTick((x) => x + 1); }} /> min</span>
          <div style={{ gridColumn: "1 / -1" }}><Bar need={t.need} done={t.done} planned={t.planned} /></div>
        </div>
      ))}
      {msg && <small className="label">{msg}</small>}
      <small className="label">Green = done, blue = planned in Schoolwork before it&apos;s due. Homework goes first, then test prep, earliest deadline first; spare time goes to the nearest tests, then weak topics. Sessions you pin yourself are kept.</small>
    </div>
  );
}
