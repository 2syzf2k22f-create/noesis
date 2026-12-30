"use client";
// The revision timetable: a week grid of revision sessions around lessons, workouts, events, tests and
// homework. Make it yourself (click a free slot, drag to move) or generate it from everything School knows,
// and it keeps itself honest: done work ticks itself off, missed sessions move to the next free slot, and
// topics you're ahead on get lighter. Each session says why it's there and starts the right activity.
import { colourOf, look, subjCol, tint, HATCH } from "./weekLook";
import cm from "./command.module.css";
import { TodoLane } from "./Todos";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useApollo } from "@/shell/apollo";
import { RoomChat } from "./RoomChat";
import u from "./ui.module.css";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
const SUBJ = ["Maths", "Further Maths", "Physics", "Economics"];
// solid, fully opaque fills for the grid and list: lessons and exams in the bright colour, revision sessions a darker shade of their subject
// every timetable subject gets its own colour: known ones by name, anything else a stable colour from its name
const NOT_SCHOOL = /routine|dinner|sleep|free time|schoolwork|homework|gym|study|^other/i;
const METHODS: [string, string][] = [["lesson", "Learn (lesson)"], ["questions", "Practice questions"], ["games", "Practice games (match, order, gaps, label)"], ["exam", "Exam questions"], ["past paper", "Past paper"], ["flashcards", "Flashcards"], ["blurt", "Blurt"], ["reviews", "Due reviews"], ["homework", "Homework"], ["notes", "Make notes"], ["reading", "Reading"], ["video", "Watch a revision video"], ["page", "Read the revision page"]];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const H0 = 7, H1 = 24, PX = 46; // 07:00-midnight, px per hour
const api = (b: object) => fetch("/api/revision", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json());
const mins = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };
const hm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const mondayOf = (d: Date) => iso(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - ((d.getDay() + 6) % 7) * 864e5));
const addD = (d: string, n: number) => iso(new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5));
const field: React.CSSProperties = { height: 32, padding: "0 8px", borderRadius: 8, background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };
const enc = encodeURIComponent;
const rec = (op: "create" | "update" | "delete", table: string, data?: object, id?: string) => fetch("/api/records", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, table, data, id }) }).then((r) => r.json()).catch(() => null);
const dowOf = (date: string) => ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
const LESSON_SUBJ = ["Maths", "Further Maths", "Physics", "Economics", "Free", "Lunch", "Break", "Games", "PSHE", "Tutor", "Other"];
/** Where a session connects to elsewhere in Noesis. */
export const links = (p: A) => ({
  page: `/s/school/revisionpages?subject=${enc(p.subject ?? "")}&topic=${enc(p.topic ?? "")}${p.spec_code ? `&code=${enc(p.spec_code)}` : ""}`,
  video: `/s/school/videos?subject=${enc(p.subject ?? "")}&topic=${enc(p.topic ?? "")}${p.spec_code ? `&code=${enc(p.spec_code)}` : ""}`,
  spec: `/s/school/spec?subject=${enc(p.subject ?? "")}${p.spec_code ? `&code=${enc(p.spec_code)}` : ""}`,
  cards: `/s/review?review=${enc(`school::${p.subject ?? ""}`)}`,
  notes: `/s/school/notes?q=${enc(p.topic ?? "")}`,
  questions: `/s/school/questions?subject=${enc(p.subject ?? "")}&q=${enc(p.topic ?? "")}`,
  tutor: `/s/school/tutor?new=${enc(`${p.subject}|${p.spec_code ?? p.topic}|teach`)}&plan=${p.id}`,
});
/** Quick add: "thu 17:30 45m physics circuits questions" or "tomorrow 4pm 1h maths integration". */
export function parseQuick(text: string, weekFrom: string) {
  const t = text.toLowerCase(); const out: A = {};
  const di = DAYS.findIndex((d) => new RegExp(`\\b${d.toLowerCase()}`).test(t));
  const today = todayIso();
  if (/\btoday\b/.test(t)) out.date = today; else if (/\btomorrow\b/.test(t)) out.date = addD(today, 1); else if (di >= 0) out.date = addD(weekFrom, di);
  const tm = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b(?!\s*(?:m|min|h|hr|hours?|mins?)\b)/);
  if (tm && (tm[2] || tm[3] || Number(tm[1]) >= 7)) { let h = Number(tm[1]); if (tm[3] === "pm" && h < 12) h += 12; if (!tm[3] && h < 7) h += 12; out.start_time = hm(h * 60 + Number(tm[2] ?? 0)); }
  const dm = t.match(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins)\b/); if (dm) out.minutes = Math.round(Number(dm[1]) * (dm[2].startsWith("h") ? 60 : 1));
  const sj = [...SUBJ].sort((a, b) => b.length - a.length).find((x) => t.includes(x.toLowerCase())) ?? (/\b(fm|further)\b/.test(t) ? "Further Maths" : /\becon/.test(t) ? "Economics" : /\bphys/.test(t) ? "Physics" : undefined); if (sj) out.subject = sj;
  const me = METHODS.find(([k, l]) => t.includes(k) || t.includes(l.toLowerCase().split(" ")[0])); if (me) out.method = me[0];
  const code = text.match(/\b\d+(?:\.\d+)+[a-z]?\b/); if (code) out.spec_code = code[0];
  let topic = text;
  for (const re of [/\b(mon|tue|wed|thu|fri|sat|sun)\w*\b/gi, /\b(today|tomorrow)\b/gi, /\b\d{1,2}(:\d{2})?\s*(am|pm)?\b/gi, /\d+(\.\d+)?\s*(h|hr|hrs|hours?|m|min|mins)\b/gi, /\b(further maths|maths|physics|economics|fm|econ)\b/gi, /\b\d+(\.\d+)+[a-z]?\b/g]) topic = topic.replace(re, " ");
  if (me) topic = topic.replace(new RegExp(`\\b${me[0]}\\b`, "i"), " ");
  topic = topic.replace(/\s+/g, " ").trim(); if (topic) out.topic = topic[0].toUpperCase() + topic.slice(1);
  return out;
}
const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

const CONTAINER = /school ?work|homework|free time|^study/i;
type Laid = { kind: "busy" | "sess"; it: A; a: number; b: number; col: number; ncol: number; label?: string };
/** One day's blocks with nothing drawn on top of anything else: a Schoolwork/Free-time block that has sessions in it
 *  is cut around them (only the uncovered parts show), reminder boxes that repeat a timetable block are dropped,
 *  and anything else that still overlaps sits side by side in lanes. */
export { colourOf };
export function layoutDay(busy: A[], sessions: A[], minsOf: (p: A) => number): Laid[] {
  const ss: Laid[] = sessions.map((p) => { const a = mins(p.start_time); return { kind: "sess" as const, it: p, a, b: a + minsOf(p), col: 0, ncol: 1 }; });
  const fixed = busy.filter((x) => x.table);
  const out: Laid[] = [...ss];
  for (const x of busy) {
    // something that runs past midnight (sleep 23:00–07:00) is drawn to the end of the day
    const a = mins(x.start), e = mins(x.end), b = e <= a && e < 12 * 60 && a >= 18 * 60 ? 24 * 60 : Math.max(e, a + 5);
    if (!x.table) { if (fixed.some((f) => mins(f.start) < b && mins(f.end) > a)) continue; out.push({ kind: "busy", it: x, a, b, col: 0, ncol: 1 }); continue; }
    if (x.table === "timetable" && CONTAINER.test(`${x.subject ?? ""} ${x.room ?? ""}`)) {
      const inside = ss.filter((q) => q.a < b && q.b > a).sort((p, q) => p.a - q.a);
      if (inside.length) { let cur = a; for (const q of inside) { if (q.a - cur >= 10) out.push({ kind: "busy", it: x, a: cur, b: q.a, col: 0, ncol: 1 }); cur = Math.max(cur, q.b); } if (b - cur >= 10) out.push({ kind: "busy", it: x, a: cur, b, col: 0, ncol: 1 }); continue; }
    }
    out.push({ kind: "busy", it: x, a, b, col: 0, ncol: 1 });
  }
  // lanes, on what's actually drawn (tiny blocks are drawn at least 14 min tall)
  const vis = (l: Laid) => Math.max(l.b, l.a + 14);
  out.sort((p, q) => p.a - q.a || vis(q) - vis(p));
  let group: Laid[] = [], end = -1;
  const flush = () => { const cols: number[] = []; for (const l of group) { let c = cols.findIndex((e) => e <= l.a); if (c < 0) { c = cols.length; cols.push(0); } cols[c] = vis(l); l.col = c; } for (const l of group) l.ncol = cols.length; group = []; };
  for (const l of out) { if (l.a >= end && group.length) flush(); group.push(l); end = Math.max(end, vis(l)); }
  if (group.length) flush();
  return out;
}

export function RevisionTimetable() {
  const router = useRouter();
  const { changes } = useApollo();
  const [from, setFrom] = useState(() => mondayOf(new Date()));
  const [d, setD] = useState<A>(null);
  const [tick, setTick] = useState(0);
  const [sel, setSel] = useState<A | null>(null);
  const [edit, setEdit] = useState<A | null>(null);
  const [adding, setAdding] = useState<{ date: string; start: string; minutes?: number; preset?: A } | null>(null);
  const [gen, setGen] = useState(false);
  const [msg, setMsg] = useState("");
  const [view, setView] = useState<"week" | "list">("week");
  const [chatId, setChatId] = useState<string | null>(null);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const [nowM, setNowM] = useState(-1);
  useEffect(() => { const f = () => { const t = new Date(); setNowM(t.getHours() * 60 + t.getMinutes()); }; const t0 = setTimeout(f, 0); const id = setInterval(f, 60e3); return () => { clearTimeout(t0); clearInterval(id); }; }, []);
  // ?date=YYYY-MM-DD opens the week holding that day (the dashboard links here)
  useEffect(() => { const q = new URLSearchParams(window.location.search).get("date"); if (!q || !/^\d{4}-\d{2}-\d{2}$/.test(q)) return; const t = setTimeout(() => setFrom(mondayOf(new Date(`${q}T12:00:00`))), 0); return () => clearTimeout(t); }, []);
  useEffect(() => {
    let again: ReturnType<typeof setTimeout> | undefined;
    fetch(`/api/revision?from=${from}`).then((r) => r.json()).then((j) => { setD(j); if (j?.rebalancing) again = setTimeout(() => setTick((t) => t + 1), 4000); }).catch(() => {});
    return () => clearTimeout(again);
  }, [from, tick, changes]);
  useEffect(() => { const f = () => setTick((t) => t + 1); window.addEventListener("noesis:todos", f); return () => window.removeEventListener("noesis:todos", f); }, []);
  useEffect(() => { fetch("/api/chats?space=plan:").then((r) => r.json()).then((j) => { if (Array.isArray(j) && j[0]) setChatId(j[0].id); }).catch(() => {}); }, []);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addD(from, i)), [from]);
  // ---- fast editing: undo, copy/paste, hover targets, drag-to-create, resize ----
  const undo = useRef<(() => Promise<unknown>)[]>([]);
  const clip = useRef<A | null>(null);
  const hover = useRef<{ id?: string; date?: string; start?: string }>({});
  const [ghost, setGhost] = useState<{ date: string; a: number; b: number } | null>(null);
  const [rs, setRs] = useState<{ id: string; minutes: number } | null>(null);
  const resizing = useRef(false);
  const [quick, setQuick] = useState("");
  const [clash, setClash] = useState<A | null>(null);
  /** Before adding something with a time: ask about any clash, with advice and the next free slots. */
  const checkClash = useCallback(async (o: { date: string; start: string; end: string; purpose: "study" | "event"; what: string; go: (slot?: A) => Promise<void> }) => {
    const r = await api({ action: "clash", date: o.date, start: o.start, end: o.end, purpose: o.purpose }).catch(() => null);
    if (!r || r.ok) return o.go();
    setClash({ ...o, ...r });
  }, []);
  const keep = (p: A) => ({ date: p.date, start_time: p.start_time, minutes: p.minutes, subject: p.subject, topic: p.topic, spec_code: p.spec_code, method: p.method, locked: p.locked, notes: p.notes, reason: p.reason });
  const add = useCallback(async (b: A, note = "added") => { const r = await api({ action: "add", ...b }); const id = r?.id ?? r?.row?.id; if (id) undo.current.push(() => api({ action: "delete", id })); setMsg(`${note} · Ctrl+Z to undo`); return r; }, []);
  const upd = useCallback(async (p: A, patch: A) => { const prev = Object.fromEntries(Object.keys(patch).map((k) => [k, p[k] ?? null])); await api({ action: "update", id: p.id, ...patch }); undo.current.push(() => api({ action: "update", id: p.id, ...prev })); }, []);
  const del = useCallback(async (p: A) => { await api({ action: "delete", id: p.id }); undo.current.push(() => api({ action: "add", ...keep(p) })); setMsg(`Deleted ${p.topic} · Ctrl+Z to undo`); }, []);
  const many = useCallback(async (ops: (() => Promise<unknown>)[], label: string) => { const before = undo.current.length; for (const o of ops) await o(); const mine = undo.current.splice(before); undo.current.push(async () => { for (const u2 of mine.reverse()) await u2(); }); setMsg(`${label} · Ctrl+Z to undo`); reload(); }, [reload]);
  useEffect(() => {
    const k = async (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement; if (tg.closest("input, textarea, select, [contenteditable=true]")) return;
      const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), all: A[] = d?.sessions ?? [];
      const hp = all.find((p) => p.id === hover.current.id);
      if (mod && key === "z" && !e.shiftKey) { const f = undo.current.pop(); if (f) { e.preventDefault(); await f(); setMsg("Undone."); reload(); } }
      else if (mod && key === "c" && hp) { clip.current = keep(hp); setMsg(`Copied ${hp.topic}. Hover a slot and press Ctrl+V.`); }
      else if (mod && key === "v" && clip.current && hover.current.date) { e.preventDefault(); await add({ ...clip.current, date: hover.current.date, start_time: hover.current.start ?? clip.current.start_time, locked: true }, "Pasted"); reload(); }
      else if (mod && key === "d" && hp) { e.preventDefault(); await add({ ...keep(hp), date: addD(hp.date, 1) }, "Duplicated to the next day"); reload(); }
      else if ((key === "delete" || key === "backspace") && hp) { e.preventDefault(); await del(hp); reload(); }
    };
    const h = (e: KeyboardEvent) => void k(e);
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }, [d, add, del, reload]);
  if (!d) return <div className="label">Loading your timetable…</div>;
  const t0 = todayIso();
  const next = d.sessions.find((p: A) => p.status === "planned" && (p.date > t0 || (p.date === t0 && (!p.end_time || p.end_time > new Date().toTimeString().slice(0, 5)))));
  const start = (p: A) => {
    void api({ action: "update", id: p.id, status: "planned", log: false });
    const enc = (x: string) => encodeURIComponent(x);
    const go = {
      lesson: `/s/school/tutor?new=${enc(`${p.subject}|${p.spec_code ?? p.topic}|teach`)}&plan=${p.id}`,
      questions: `/s/school/tutor?new=${enc(`${p.subject}|${p.spec_code ?? p.topic}|exam`)}&plan=${p.id}`,
      exam: `/s/school/tutor?new=${enc(`${p.subject}|${p.spec_code ?? p.topic}|exam`)}&plan=${p.id}`,
      blurt: `/s/school/tutor?new=${enc(`${p.subject}|${p.spec_code ?? p.topic}|revise`)}&plan=${p.id}`,
      video: links(p).video, page: links(p).page, games: "/s/school/questions", "past paper": "/s/school/papers", flashcards: `/s/review?review=${enc(`school::${p.subject ?? ""}`)}`, reviews: "/s/review?review=all", homework: "/s/school/homework", notes: "/s/school/notes",
    }[String(p.method) as "lesson"] ?? `/s/school/tutor?new=${enc(`${p.subject}|${p.spec_code ?? p.topic}|revise`)}&plan=${p.id}`;
    router.push(go);
  };
  const drop = async (e: React.DragEvent, date: string) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain"); if (!id) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const off = Number(e.dataTransfer.getData("noesis/offset") || 0);
    const m = Math.round((((e.clientY - r.top - off) / PX) * 60) / 15) * 15 + H0 * 60;
    const st = hm(Math.max(H0 * 60, Math.min(H1 * 60 - 15, m)));
    const p = d.sessions.find((x: A) => x.id === id); if (!p) return;
    if (e.altKey || e.ctrlKey) await add({ ...keep(p), date, start_time: st, locked: true }, "Copied");
    else await upd(p, { date, start_time: st });
    reload();
  };
  const sessionBox = (p: A, top: number, lane: React.CSSProperties) => {
    const mm = rs && rs.id === p.id ? rs.minutes : Number(p.minutes ?? 45);
    const h = Math.max(13, (mm / 60) * PX - 2), tiny = h < 30;
    const c = subjCol(p.subject);
    const lk = look({ kind: "sess", it: p });
    const icon = p.status === "partial" ? "◐ " : p.locked && p.status === "planned" ? "🔒 " : "";
    return (
      <div key={p.id} draggable={p.status === "planned" && !rs} onDragStart={(e) => { if (resizing.current) { e.preventDefault(); return; } e.dataTransfer.setData("text/plain", p.id); e.dataTransfer.setData("noesis/offset", String(e.clientY - (e.currentTarget as HTMLElement).getBoundingClientRect().top)); e.dataTransfer.effectAllowed = "copyMove"; }}
        onPointerEnter={() => { hover.current = { ...hover.current, id: p.id }; }} onPointerLeave={() => { if (hover.current.id === p.id) hover.current.id = undefined; }}
        onClick={() => { if (!resizing.current) setSel(p); }} title={`${p.subject ?? ""} · ${p.topic ?? ""} · ${p.start_time}–${hm(mins(p.start_time) + mm)}${p.reason ? `\n${p.reason}` : ""}`}
        className={`${cm.ev} ${tiny ? cm.evTiny : ""}`}
        style={{ ...lk.style, ...lane, top, height: h, zIndex: 2, ...(p.status === "planned" && p.date === todayIso() && nowM >= mins(p.start_time) && nowM < mins(p.start_time) + mm ? { boxShadow: `0 0 0 1.5px ${c}` } : {}) }}>
        <span className={cm.evT} style={tiny ? { lineHeight: `${h - 2}px` } : undefined}>{icon}{lk.label}{tiny && <span style={{ opacity: 0.6, fontWeight: 400 }}> {p.start_time}</span>}</span>
        {!tiny && <span className={cm.evM}>{p.start_time}–{hm(mins(p.start_time) + mm)}{rs?.id === p.id ? ` · ${mm} min` : lk.meta ? ` · ${lk.meta}` : ""}</span>}
        {p.status === "planned" && <div title="Drag to change length" onClick={(e) => e.stopPropagation()} draggable={false} onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }} onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); resizing.current = true; const y0 = e.clientY, m0 = Number(p.minutes ?? 45); let cur = m0;
          const mv = (ev: PointerEvent) => { cur = Math.max(15, Math.round((m0 + ((ev.clientY - y0) / PX) * 60) / 15) * 15); setRs({ id: p.id, minutes: cur }); };
          const up = async () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); setTimeout(() => { resizing.current = false; }, 0); if (cur !== m0) { await upd(p, { minutes: cur }); reload(); } setRs(null); };
          window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); }}
          style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 7, cursor: "ns-resize", background: `linear-gradient(transparent, ${tint(c, 35)})` }} />}
      </div>
    );
  };
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className={u.row} style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <button className="pill" onClick={() => setFrom(addD(from, -7))}>◀</button>
        <button className="pill" onClick={() => setFrom(mondayOf(new Date()))}>This week</button>
        <button className="pill" onClick={() => setFrom(addD(from, 7))}>▶</button>
        <b>{new Date(`${from}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – {new Date(`${addD(from, 6)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</b>
        <span style={{ flex: 1 }} />
        <button className="pill" data-active={view === "week"} onClick={() => setView("week")}>Week</button>
        <button className="pill" data-active={view === "list"} onClick={() => setView("list")}>List</button>
        <button className="pill" data-active="true" onClick={() => setGen(true)}>⚙ Generate…</button>
        <button className="pill" onClick={async () => { const r = await api({ action: "rebalance" }); setMsg(`Rebalanced: ${r.ticked} ticked off, ${r.missed} missed, ${r.moved} moved, ${r.thinned} lightened.`); reload(); }}>↻ Rebalance</button>
        <button className="pill" title="Copy every session in this week onto next week" onClick={() => void many(d.sessions.filter((p: A) => p.date >= from && p.date <= addD(from, 6) && p.status !== "missed").map((p: A) => () => add({ ...keep(p), date: addD(p.date, 7), locked: true })), "Copied this week to next week")}>⧉ Copy to next week</button>
        <button className="pill" title="Bring last week's sessions into this week" onClick={async () => { const prev = await fetch(`/api/revision?from=${addD(from, -7)}`).then((r) => r.json()); const src = (prev.sessions ?? []).filter((p: A) => p.date >= addD(from, -7) && p.date < from && p.status !== "missed"); void many(src.map((p: A) => () => add({ ...keep(p), date: addD(p.date, 7), locked: true })), `Copied ${src.length} sessions from last week`); }}>⤵ Copy last week</button>
        <Templates from={from} sessions={d.sessions.filter((p: A) => p.date >= from && p.date <= addD(from, 6))} onApply={(items) => void many(items.map((it) => () => add({ ...it, locked: true })), "Applied template")} />
        <button className="pill" title="Delete every unlocked planned session in this week" onClick={() => { const ss = d.sessions.filter((p: A) => p.date >= from && p.date <= addD(from, 6) && p.status === "planned" && !p.locked); if (ss.length && confirm(`Clear ${ss.length} unlocked sessions this week? (Ctrl+Z undoes it.)`)) void many(ss.map((p: A) => () => del(p)), `Cleared ${ss.length} sessions`); }}>🧹 Clear week</button>
        <a className="pill" href="/api/revision?view=ics" download>📅 Export</a>
        <button className="pill" onClick={() => window.print()}>🖨 Print</button>
      </div>
      <form onSubmit={async (e) => { e.preventDefault(); const q = parseQuick(quick, from); if (!q.date || !q.start_time) { setAdding({ date: q.date ?? todayIso(), start: q.start_time ?? "17:00", minutes: q.minutes, preset: q }); return; } await add({ subject: "Maths", method: "questions", minutes: 45, locked: true, ...q, topic: q.topic ?? q.subject ?? "Revision" }, `Added ${q.subject ?? ""} ${q.topic ?? ""} ${q.date} ${q.start_time}`); setQuick(""); (document.activeElement as HTMLElement | null)?.blur(); reload(); }} style={{ display: "flex", gap: 6 }}>
        <input value={quick} onChange={(e) => setQuick(e.target.value)} placeholder='Quick add: "thu 5pm 45m physics circuits questions" or "tomorrow 19:00 1h econ 3.4.5 page"' style={{ ...field, flex: 1 }} />
        <button className="pill" type="submit" disabled={!quick.trim()}>＋ Add</button>
      </form>
      {msg && <small className="label">{msg}</small>}
      {d.sessions.some((p: A) => p.status === "proposed") && (
        <div style={{ padding: 10, borderRadius: 12, background: "color-mix(in srgb, var(--accent) 14%, var(--surface))", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ flex: 1 }}><b>Apollo proposed {d.sessions.filter((p: A) => p.status === "proposed").length} sessions this week</b> (dashed). Approve to replace the generated ones from then on; your own and locked sessions stay.</span>
          <button className="pill" data-active="true" onClick={async () => { await api({ action: "proposal", accept: true }); reload(); }}>Approve</button>
          <button className="pill" onClick={async () => { await api({ action: "proposal", accept: false }); reload(); }}>Discard</button>
        </div>
      )}
      <WhatNow onGo={(href) => router.push(href)} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 8 }}>
        <Stat k="Planned" v={`${Math.round(d.stats.planned_min / 6) / 10} h`} />
        <Stat k="Done" v={`${Math.round(d.stats.done_min / 6) / 10} h`} />
        <Stat k="Completion" v={d.stats.completion == null ? "–" : `${d.stats.completion}%`} />
        <Stat k="Missed (moved)" v={String(d.stats.missed)} />
        {next && <div style={{ gridColumn: "span 2", padding: 10, borderRadius: 12, background: "var(--surface)", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 160 }}><span className="label">Next</span><div><b>{next.subject ? `${next.subject}: ` : ""}{next.topic}</b></div><small className="label">{next.date === t0 ? "today" : new Date(`${next.date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short" })} {next.start_time ?? ""} · {next.method}</small></div>
          <button className="pill" data-active="true" onClick={() => start(next)}>▶ Start</button>
        </div>}
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>{Object.entries(d.stats.by_subject as Record<string, A>).map(([k, v]) => <span key={k} className="label" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><i style={{ width: 10, height: 10, borderRadius: 3, background: subjCol(k), display: "inline-block" }} />{k}: {Math.round(v.done)}/{Math.round(v.planned)} min</span>)}</div>

      {view === "week" ? (
        <>
        <div className={`${cm.vars} ${cm.card}`} style={{ padding: 0, overflow: "hidden" }}>
          <div className={cm.ch}>
            <h2 className={cm.h2}>Week</h2>
            <span className={cm.sub}>{new Date(`${from}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – {new Date(`${addD(from, 6)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
            <div className={cm.legend}>
              {([["Maths", "var(--subj-maths)"], ["Further Maths", "var(--subj-fm)"], ["Physics", "var(--subj-physics)"], ["Economics", "var(--subj-econ)"], ["Test", "var(--subj-test)"]] as [string, string][]).map(([n, col]) => <span key={n} className={cm.lg}><i style={{ background: col }} />{n}</span>)}
              <span className={cm.lg}><i style={{ background: "var(--surface-2)", backgroundImage: HATCH, border: "1px solid var(--border)" }} />School</span>
              <span className={cm.lg}><i style={{ border: "1px dashed var(--text-dim)" }} />Proposed</span>
            </div>
          </div>
          <div className={cm.weekScroll}>
          <div className={cm.week} style={{ gridTemplateColumns: `46px repeat(7, minmax(110px, 1fr))`, minWidth: 820 }}>
            <span />
            {days.map((dd, i) => {
              const mm = d.sessions.filter((p: A) => p.date === dd && p.status !== "missed" && p.status !== "proposed").reduce((a: number, p: A) => a + Number(p.minutes ?? 0), 0);
              return (
                <div key={dd} className={cm.dh} style={{ flexWrap: "wrap", opacity: dd < t0 ? 0.6 : 1 }}>
                  <span className={cm.dn}>{DAYS[i]}</span><span className={`${cm.dd} ${dd === t0 ? cm.ddToday : ""}`}>{Number(dd.slice(8))}</span>
                  <span className={cm.dl}>{mm ? `${Math.floor(mm / 60) ? `${Math.floor(mm / 60)}h ` : ""}${mm % 60 ? `${mm % 60}m` : ""}` : ""}</span>
                  <div style={{ flexBasis: "100%", display: "grid", gap: 3 }}>
                  {d.tests.filter((t: A) => t.date === dd).map((t: A) => <div key={t.id} title="Click to add a revision session on each of the 3 evenings before this test" onClick={() => void many([1, 2, 3].map((k) => () => add({ date: addD(dd, -k), start_time: k === 1 ? "18:00" : "17:30", minutes: k === 1 ? 45 : 60, subject: t.subject ?? null, topic: t.title, method: k === 1 ? "blurt" : k === 2 ? "exam" : "page", locked: true, reason: `before ${t.title}` })), `Planned 3 sessions before ${t.title}`)} className={cm.badge} style={{ cursor: "pointer", justifySelf: "start", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.title} · <u>plan</u></div>)}
                  {d.homework.filter((h: A) => h.due === dd).map((h: A) => <div key={h.id} title={h.title} style={{ fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Due: {h.title}</div>)}
                  </div>
                </div>
              );
            })}
            {(d.todos ?? []).length > 0 && <><span /><div style={{ gridColumn: "2 / -1" }}><TodoLane days={days} todos={d.todos} /></div></>}
            <div className={cm.hours} style={{ height: (H1 - H0) * PX }}>{Array.from({ length: H1 - H0 - 1 }, (_, i) => <span key={i} className={cm.hl} style={{ top: (i + 1) * PX }}>{String(H0 + i + 1).padStart(2, "0")}:00</span>)}</div>
            {days.map((dd) => (
              <div key={dd} onDragOver={(e) => e.preventDefault()} onDrop={(e) => void drop(e, dd)}
                onPointerMove={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); hover.current = { ...hover.current, date: dd, start: hm(Math.floor(((e.clientY - r.top) / PX) * 4) * 15 + H0 * 60) }; if (e.target === e.currentTarget) hover.current.id = undefined; }}
                onPointerDown={(e) => { if (e.target !== e.currentTarget || e.button !== 0) return; const el = e.currentTarget as HTMLElement; const r = el.getBoundingClientRect(); const at = (y: number) => Math.max(0, Math.min((H1 - H0) * 4, Math.floor(((y - r.top) / PX) * 4))); const a = at(e.clientY); setGhost({ date: dd, a, b: a + 1 });
                  const mv = (ev: PointerEvent) => setGhost({ date: dd, a, b: Math.max(a + 1, at(ev.clientY) + 1) });
                  const up = (ev: PointerEvent) => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); setGhost(null); const b = Math.max(a + 1, at(ev.clientY) + 1); const n = (b - a) * 15; setAdding({ date: dd, start: hm(a * 15 + H0 * 60), minutes: n > 15 ? n : undefined }); };
                  window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); }}
                data-today={dd === t0 || undefined} className={`${cm.col} ${dd === t0 ? cm.colToday : ""} ${dd < t0 ? cm.colPast : ""}`}
                style={{ height: (H1 - H0) * PX, backgroundImage: `repeating-linear-gradient(180deg, var(--border) 0 1px, transparent 1px ${PX}px)`, cursor: "copy" }}>
                {dd === t0 && nowM > H0 * 60 && <div className={cm.past} style={{ height: Math.min((H1 - H0) * PX, ((nowM - H0 * 60) / 60) * PX) }} />}
                {layoutDay(d.busy[dd] ?? [], d.sessions.filter((p: A) => p.date === dd && p.start_time), (p) => rs && rs.id === p.id ? rs.minutes : Number(p.minutes ?? 45)).map((l, i) => {
                  const top = ((l.a - H0 * 60) / 60) * PX, lane = { left: `calc(${(l.col / l.ncol) * 100}% + 3px)`, width: `calc(${100 / l.ncol}% - 6px)` };
                  if (l.kind === "sess") return sessionBox(l.it, top, lane);
                  const b = l.it, height = Math.max(12, ((l.b - l.a) / 60) * PX - 2), tiny = height < 30;
                  const lk = look(l);
                  const when = l.a === mins(b.start) && l.b === mins(b.end) ? `${b.start}–${b.end}` : `${hm(l.a)}–${hm(l.b % (24 * 60) === 0 && l.b ? 24 * 60 : l.b).replace(/^24/, "00")}`;
                  const sub = `${when}${b.room && !CONTAINER.test(String(b.room)) ? ` · ${b.room}` : ""}${b.location ? ` · ${b.location}` : ""}`;
                  return (
                    <div key={`b${i}`} onClick={b.table ? () => setEdit({ ...b, date: dd }) : undefined} title={`${b.why} ${b.start}–${b.end}${b.room ? ` · ${b.room}` : ""}${b.location ? ` · ${b.location}` : ""}${b.table ? " (click to edit)" : ""}`}
                      className={`${cm.ev} ${tiny ? cm.evTiny : ""}`} style={{ ...lk.style, ...lane, top, height, zIndex: 1, cursor: b.table ? "pointer" : "default", pointerEvents: b.table ? undefined : "none" }}>
                      <span className={cm.evT} style={{ ...(tiny ? { lineHeight: `${height - 2}px` } : {}), ...(height < 14 ? { visibility: "hidden" as const } : {}) }}>{lk.label}{tiny && height >= 18 && <span style={{ opacity: 0.6, fontWeight: 400 }}> {b.start}</span>}</span>
                      {!tiny && <span className={cm.evM}>{sub}</span>}
                    </div>
                  );
                })}
                {dd === t0 && nowM >= H0 * 60 && nowM <= H1 * 60 && <><div className={cm.now} style={{ top: ((nowM - H0 * 60) / 60) * PX }} /><div className={cm.nowDot} style={{ top: ((nowM - H0 * 60) / 60) * PX }} /></>}
                {ghost?.date === dd && <div style={{ position: "absolute", left: 3, right: 3, top: (ghost.a / 4) * PX, height: ((ghost.b - ghost.a) / 4) * PX, borderRadius: 7, border: "2px dashed var(--accent)", background: "color-mix(in srgb, var(--accent) 12%, transparent)", fontSize: 11, padding: 3, pointerEvents: "none" }}>{hm(ghost.a * 15 + H0 * 60)} · {(ghost.b - ghost.a) * 15} min</div>}
              </div>
            ))}
          </div>
          </div>
        </div>
          <small className="label">Click or drag down an empty slot to add · drag a session to move (hold Alt/Ctrl to copy) · drag its bottom edge to resize · hover + Ctrl+C / Ctrl+V to copy-paste, Ctrl+D duplicates to tomorrow, Delete removes, Ctrl+Z undoes · click a 📝 test to plan 3 sessions before it.</small>
        </>
      ) : (
        <div style={{ display: "grid", gap: 6 }}>
          {days.map((dd, i) => {
            const ss = d.sessions.filter((p: A) => p.date === dd);
            return (
              <div key={dd}>
                <b style={{ fontSize: 13 }}>{DAYS[i]} {Number(dd.slice(8))}</b> <small className="label">{ss.reduce((a: number, p: A) => a + Number(p.minutes ?? 0), 0)} min</small>
                {(d.busy[dd] ?? []).filter((x: A) => x.table).map((x: A, k: number) => { const lk = look({ kind: "busy", it: x });
                  return <div key={`b${k}`} onClick={() => setEdit({ ...x, date: dd })} style={{ ...lk.style, display: "flex", gap: 8, padding: "7px 10px", borderRadius: 8, marginTop: 4, cursor: "pointer", fontSize: 13 }}><span style={{ width: 50 }}>{x.start}</span><span style={{ flex: 1 }}><b>{x.table === "events" ? `${x.kind === "exam" ? "📝" : "📌"} ${x.why}` : NOT_SCHOOL.test(`${x.subject} ${x.room ?? ""}`) ? x.why : `🏫 ${x.why}`}</b> · {x.start}–{x.end}{x.room ? ` · ${x.room}` : ""}{x.location ? ` · ${x.location}` : ""}</span><span>{x.table === "events" ? x.kind : "lesson"}</span></div>; })}
                {!ss.length && <div className="label" style={{ fontSize: 12 }}>No revision planned.</div>}
                {ss.map((p: A) => <div key={p.id} onClick={() => setSel(p)} style={{ ...look({ kind: "sess", it: p }).style, display: "flex", gap: 8, padding: "7px 10px", borderRadius: 8, marginTop: 4, cursor: "pointer", fontSize: 13 }}><span style={{ width: 50 }}>{p.start_time ?? "–"}</span><span style={{ flex: 1 }}><b>{p.subject ?? ""}</b> {p.topic} <small style={{ opacity: 0.85 }}>· {p.method} · {p.minutes} min{p.reason ? ` · ${p.reason}` : ""}</small></span><span>{p.status}</span></div>)}
              </div>
            );
          })}
        </div>
      )}
      <details>
        <summary className="label" style={{ cursor: "pointer" }}>Ask Apollo about your timetable (move things, plan around a trip, catch up after illness…)</summary>
        <div style={{ marginTop: 8 }}>
          <RoomChat space="plan:revision" conversationId={chatId} onConversation={setChatId} mode="chat" height={380}
            context={`Revision timetable page. Use plan_revision (generate/rebalance/add/move/clear) and get_revision_week to change the plan; explain what you changed in 2-3 lines. Week shown: ${from}.`}
            quick={[{ label: "I missed today", text: "I couldn't revise today: move today's sessions sensibly and tell me the new plan." }, { label: "Lighter week", text: "Make next week lighter (max 90 min a day) but keep test topics." }, { label: "Plan for my next test", text: "Re-plan to focus on my next test." }, { label: "Why these topics?", text: "Explain why this week's sessions were chosen." }]} />
        </div>
      </details>
      {sel && <SessionCard p={sel} onClose={() => setSel(null)} onStart={() => start(sel)} onChanged={() => { setSel(null); reload(); }} onGo={(h) => router.push(h)} onCopy={(dates) => void many(dates.map((dt) => () => add({ ...keep(sel), date: dt, locked: true })), `Copied to ${dates.length} more day${dates.length > 1 ? "s" : ""}`).then(() => setSel(null))} />}
      {edit && <EditFixed b={edit} tests={d.tests ?? []} onClose={() => setEdit(null)} onDone={(m) => { setEdit(null); setMsg(m); reload(); }} />}
      {adding && <AddSession at={adding} recent={d.sessions} onClose={() => setAdding(null)}
        onFixed={(table, data: A, m) => {
          const save = async (x: A) => { await rec("create", table, x); setAdding(null); setMsg(m); reload(); };
          if (table !== "events" && !data.only_date) return void save(data); // repeating lessons: no single date to check
          const date = table === "events" ? new Date(data.at).toLocaleDateString("en-CA", { timeZone: "Europe/London" }) : data.only_date;
          const t = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });
          const start = table === "events" ? t(data.at) : data.start, end = table === "events" ? t(data.end_at) : data.end;
          const move = (sl: A) => { const len = mins(end) - mins(start), e = hm(mins(sl.start) + len); return table === "events" ? { ...data, at: new Date(`${sl.date}T${sl.start}:00`).toISOString(), end_at: new Date(`${sl.date}T${e}:00`).toISOString() } : { ...data, only_date: sl.date, day: dowOf(sl.date), start: sl.start, end: e }; };
          void checkClash({ date, start, end, purpose: "event", what: table === "events" ? data.title : data.subject, go: (sl) => save(sl ? move(sl) : data) });
        }}
        onAdd={(rows) => {
          const go = async (x: A[]) => { await many(x.map((r) => () => add(r)), x.length > 1 ? `Added ${x.length} sessions` : `Added ${x[0].topic}`); setAdding(null); };
          const r = rows[0]; if (rows.length !== 1 || !r.start_time) return void go(rows);
          void checkClash({ date: r.date, start: r.start_time, end: hm(mins(r.start_time) + Number(r.minutes ?? 45)), purpose: "study", what: `${r.subject ?? ""} ${r.topic ?? ""}`.trim(), go: (sl) => go([sl ? { ...r, date: sl.date, start_time: sl.start } : r]) });
        }} />}
      {clash && <ClashDialog c={clash} onClose={() => setClash(null)} />}
      {gen && <GeneratePanel s={d.settings} onClose={() => setGen(false)} onDone={(r) => { setGen(false); setMsg(`Made ${r.created} sessions (${r.from} to ${r.to}). Top priorities: ${r.top?.slice(0, 3).map((t: A) => `${t.subject} ${t.topic}`).join(", ")}.`); reload(); }} />}
    </div>
  );
}
const Stat = ({ k, v }: { k: string; v: string }) => <div style={{ padding: 10, borderRadius: 12, background: "var(--surface)" }}><span className="label">{k}</span><div style={{ fontSize: 22, fontWeight: 650 }}>{v}</div></div>;

const nice = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
function ClashDialog({ c, onClose }: { c: A; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (sl?: A) => { setBusy(true); await c.go(sl); setBusy(false); onClose(); };
  const len = mins(c.end) - mins(c.start);
  const hard = c.clashes.filter((x: A) => x.type === "hard"), ft = c.clashes.filter((x: A) => x.type === "free_time");
  const slots: A[] = [...(c.slots?.next ?? []), ...(c.slots?.biggest && !(c.slots.next ?? []).some((x: A) => x.date === c.slots.biggest.date && x.start === c.slots.biggest.start) ? [c.slots.biggest] : [])];
  const kindName: Record<string, string> = { free: "nothing planned", schoolwork: "Schoolwork time", free_period: "free period", free_time: "your free time" };
  return (
    <Modal title={`${c.what || "This"} clashes`} onClose={onClose}>
      <div style={{ display: "grid", gap: 4 }}>{c.clashes.map((x: A, i: number) => <div key={i}>{x.type === "free_time" ? "🟢" : "⛔"} <b>{x.what}</b> {x.start}–{x.end}{x.type === "free_time" ? " (free time)" : ""}</div>)}</div>
      <small className="label">{hard.length ? `It overlaps ${hard.map((x: A) => x.what).join(", ")}. Best: move it to a free slot below.` : ""}{ft.length ? `${hard.length ? " " : ""}${c.only_free_time ? "It only takes" : "It also takes"} ${len} min of your free time. Fine if you'd rather get it done; otherwise pick a slot below.` : ""}</small>
      {c.only_free_time && <button className="pill" data-active="true" disabled={busy} onClick={() => void run()}>Yes, use {len} min of my free time</button>}
      {slots.length > 0 && <div style={{ display: "grid", gap: 4 }}><b style={{ fontSize: 13 }}>Free slots that fit ({len} min)</b>
        {slots.map((sl, i) => <button key={i} className="pill" disabled={busy} style={{ justifySelf: "start" }} onClick={() => void run(sl)}>{nice(sl.date)} {sl.start}–{sl.end} · {kindName[sl.kind] ?? sl.kind}{sl === c.slots?.biggest ? " · biggest gap" : ""}</button>)}</div>}
      {!slots.length && (c.slots?.free_time ?? []).length > 0 && <div style={{ display: "grid", gap: 4 }}><b style={{ fontSize: 13 }}>No free slot this week, only free time:</b>
        {c.slots.free_time.map((sl: A, i: number) => <button key={i} className="pill" disabled={busy} style={{ justifySelf: "start" }} onClick={() => void run(sl)}>Use free time {nice(sl.date)} {sl.start}–{hm(mins(sl.start) + len)}</button>)}</div>}
      <div className={u.row} style={{ gap: 6 }}>
        <button className="pill" disabled={busy} onClick={() => void run()}>Add anyway (overlap)</button>
        <button className="pill" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 330, background: "rgba(0,0,0,.5)", display: "grid", placeItems: "center" }}>
      <div onClick={(e) => e.stopPropagation()} className="panel" style={{ background: "var(--bg)", padding: 16, display: "grid", gap: 10, width: "min(560px, 94vw)", maxHeight: "90vh", overflowY: "auto" }}><b style={{ fontSize: 17 }}>{title}</b>{children}</div>
    </div>
  );
}
function SessionCard({ p, onClose, onStart, onChanged, onGo, onCopy }: { p: A; onClose: () => void; onStart: () => void; onChanged: () => void; onGo: (href: string) => void; onCopy: (dates: string[]) => void }) {
  const L = links(p);
  const [date, setDate] = useState(p.date), [time, setTime] = useState(p.start_time ?? ""), [m, setM] = useState(p.minutes ?? 45), [method, setMethod] = useState(p.method ?? "questions"), [notes, setNotes] = useState(p.notes ?? "");
  const up = async (b: object) => { await api({ action: "update", id: p.id, ...b }); onChanged(); };
  const [focus, setFocus] = useState(false);
  if (focus) return <FocusTimer p={p} onDone={async (minutes) => { await api({ action: "update", id: p.id, status: minutes >= Number(p.minutes ?? 45) * 0.6 ? "done" : "partial", done_minutes: minutes }); onChanged(); }} onCancel={() => setFocus(false)} />;
  return (
    <Modal title={`${p.subject ? `${p.subject}: ` : ""}${p.topic}`} onClose={onClose}>
      <small className="label">{p.spec_code ? `Spec ${p.spec_code} · ` : ""}{p.status}{p.reason ? ` · why: ${p.reason}` : ""}{p.moved_from ? ` · moved from ${p.moved_from}` : ""}</small>
      <div className={u.row} style={{ gap: 6, flexWrap: "wrap" }}>
        <button className="pill" data-active="true" onClick={onStart}>▶ Start ({method})</button>
        <button className="pill" onClick={() => setFocus(true)}>⏱ Focus timer</button>
        <button className="pill" onClick={() => void up({ status: "done" })}>✓ Done</button>
        <button className="pill" onClick={() => void up({ status: "partial", done_minutes: Math.round(Number(m) / 2) })}>◐ Half done</button>
        <button className="pill" onClick={() => void up({ status: "missed" })}>✗ Missed (move it)</button>
        <button className="pill" onClick={() => void up({ status: "skipped" })}>Skip</button>
        <button className="pill" onClick={() => void up({ locked: !p.locked })}>{p.locked ? "Unlock" : "🔒 Lock"}</button>
        <button className="pill" onClick={async () => { await api({ action: "delete", id: p.id }); onChanged(); }}>Delete</button>
      </div>
      <div className={u.row} style={{ gap: 6, flexWrap: "wrap" }}>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={field} />
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} style={field} />
        <select value={m} onChange={(e) => setM(Number(e.target.value))} style={field}>{[15, 20, 25, 30, 40, 45, 50, 60, 75, 90, 120].map((x) => <option key={x} value={x}>{x} min</option>)}</select>
        <select value={method} onChange={(e) => setMethod(e.target.value)} style={field}>{METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      <span className="label">Open for this topic</span>
      <div className={u.row} style={{ gap: 6, flexWrap: "wrap" }}>
        <button className="pill" onClick={() => onGo(L.page)}>📄 Revision page</button>
        <button className="pill" onClick={() => onGo(L.video)}>🎬 Video</button>
        <button className="pill" onClick={() => onGo(L.tutor)}>🎓 Tutor lesson</button>
        <button className="pill" onClick={() => onGo(L.questions)}>❓ Questions</button>
        <button className="pill" onClick={() => onGo(L.cards)}>🗂 Flashcards</button>
        <button className="pill" onClick={() => onGo(L.notes)}>📝 Notes</button>
        <button className="pill" onClick={() => onGo(L.spec)}>📋 Spec</button>
      </div>
      <span className="label">Copy this session</span>
      <div className={u.row} style={{ gap: 6, flexWrap: "wrap" }}>
        <button className="pill" onClick={() => onCopy([addD(p.date, 1)])}>Tomorrow</button>
        <button className="pill" onClick={() => onCopy([addD(p.date, 7)])}>Next week</button>
        <button className="pill" onClick={() => onCopy([1, 2, 3, 4].map((k) => addD(p.date, 7 * k)))}>Weekly × 4</button>
        <button className="pill" onClick={() => onCopy([1, 3, 7, 14].map((k) => addD(p.date, k)))} title="Spaced repetition: 1, 3, 7 and 14 days later">Spaced (1·3·7·14 d)</button>
        <button className="pill" onClick={() => { const ds: string[] = []; for (let k = 1; k < 7; k++) { const x = addD(p.date, k); const wd = (new Date(`${x}T12:00:00Z`).getUTCDay() + 6) % 7; if (wd < 5) ds.push(x); if (wd === 4) break; } onCopy(ds); }}>Rest of weekdays</button>
      </div>
      <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes for this session" rows={2} style={{ ...field, height: "auto", padding: 8 }} />
      <button className="pill" onClick={() => void up({ date, start_time: time || null, minutes: m, method, notes })} style={{ justifySelf: "start" }}>Save changes</button>
    </Modal>
  );
}
/** A Schoolwork block can be pointed at one thing for that day: a test, or a subject. */
function SchoolworkFocus({ date, tests, onDone }: { date: string; tests: A[]; onDone: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const go = async (body: A, label: string) => {
    setBusy(true);
    const r = await fetch("/api/revision", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "schoolwork", dates: [date], ...body }) }).then((x) => x.json()).catch(() => ({ error: "failed" }));
    setBusy(false);
    if (r.error) return onDone(r.error);
    const n = (r.days ?? []).reduce((t: number, x: A) => t + (x.sessions?.length ?? 0), 0);
    onDone(body.clear ? `Schoolwork on ${date} is back to general` : `${n} schoolwork session${n === 1 ? "" : "s"} on ${date} now for ${label}${r.days?.[0]?.note ? ` (${r.days[0].note})` : ""}`);
  };
  const upcoming = tests.filter((t) => String(t.date) >= date);
  return (
    <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8, display: "grid", gap: 6 }}>
      <b style={{ fontSize: 13 }}>{"Use this day's schoolwork for…"}</b>
      <div className={u.row} style={{ gap: 4, flexWrap: "wrap" }}>
        {upcoming.map((t) => <button key={t.id} disabled={busy} className="pill" onClick={() => void go({ test: t.id }, t.title)} style={{ borderLeft: `3px solid ${colourOf(t.subject ?? "")}` }}>📝 {t.title}</button>)}
        {SUBJ.map((x) => <button key={x} disabled={busy} className="pill" onClick={() => void go({ subject: x }, x)} style={{ borderLeft: `3px solid ${colourOf(x)}` }}>{x}</button>)}
        <button disabled={busy} className="pill" onClick={() => void go({ clear: true }, "")}>↺ General</button>
      </div>
      <small className="label">{"Fills the work parts of the day's Schoolwork with sessions on it (breaks stay breaks). Or ask Apollo: \"make Thursday's schoolwork for my econ test\"."}</small>
    </div>
  );
}
function EditFixed({ b, tests, onClose, onDone }: { b: A; tests: A[]; onClose: () => void; onDone: (msg: string) => void }) {
  const isEv = b.table === "events";
  const oneOff = !!b.only_date;
  const [once, setOnce] = useState<boolean>(!!b.date); // timetable rows: edit just this date by default
  const [f, setF] = useState<A>(() => isEv ? { title: b.why, kind: b.kind ?? "event", subject: b.subject ?? "", location: b.location ?? "", date: b.date, start: b.start, end: b.end } : { subject: b.subject ?? "Maths", day: Number(b.day), start: b.start, end: b.end, room: b.room ?? "", week: b.week ?? "" });
  const save = async () => {
    if (isEv) { const at = new Date(`${f.date}T${f.start}:00`); const end = new Date(`${f.date}T${f.end}:00`); await rec("update", "events", { title: f.title, kind: f.kind, subject: f.subject || null, location: f.location || null, at: at.toISOString(), end_at: end.toISOString() }, b.id); onDone(`Updated ${f.title}`); }
    else if (once) { await api({ action: "timetable_once", id: b.id, date: b.date, patch: { subject: f.subject, start: f.start, end: f.end, room: f.room || null } }); onDone(`Changed ${f.subject} on ${nice(b.date)} only`); }
    else { await rec("update", "timetable", { subject: f.subject, day: Number(f.day), start: f.start, end: f.end, room: f.room || null, week: f.week || null }, b.id); onDone(`Updated ${f.subject} (every week)`); }
  };
  const remove = async () => {
    if (!isEv && once) { await api({ action: "timetable_once", id: b.id, date: b.date, remove: true }); onDone(`Removed ${b.why} on ${nice(b.date)} only`); return; }
    if (!confirm(isEv ? `Delete ${b.why}?` : `Delete ${b.why} from every week?`)) return; await rec("delete", b.table, undefined, b.id); onDone(`Deleted ${b.why}`);
  };
  return (
    <Modal title={isEv ? `Edit ${f.kind}` : oneOff ? `Edit ${b.why} (${nice(b.date)} only)` : `Edit ${b.why}`} onClose={onClose}>
      {!isEv && !oneOff && b.date && <div className={u.row} style={{ gap: 4 }}>
        <button className="pill" data-active={once} onClick={() => setOnce(true)}>Just {nice(b.date)}</button>
        <button className="pill" data-active={!once} onClick={() => setOnce(false)}>Every week</button>
      </div>}
      {isEv ? <>
        <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Title" style={field} />
        <div className={u.row} style={{ gap: 6, flexWrap: "wrap" }}>
          <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} style={field}>{["exam", "deadline", "event", "trip"].map((k) => <option key={k}>{k}</option>)}</select>
          <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} style={field} />
          <input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} style={field} />
          <input type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} style={field} />
          <select value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} style={field}><option value="">No subject</option>{SUBJ.map((x) => <option key={x}>{x}</option>)}</select>
          <input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="Location" style={field} />
        </div></> : <>
        <div className={u.row} style={{ gap: 4, flexWrap: "wrap" }}>{LESSON_SUBJ.map((sj) => <button key={sj} className="pill" data-active={f.subject === sj} onClick={() => setF({ ...f, subject: sj })} style={{ borderLeft: `3px solid ${colourOf(sj)}` }}>{sj}</button>)}</div>
        <div className={u.row} style={{ gap: 6, flexWrap: "wrap" }}>
          {!once && <select value={f.day} onChange={(e) => setF({ ...f, day: Number(e.target.value) })} style={field}>{DAYS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select>}
          <input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} style={field} />
          <input type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} style={field} />
          <input value={f.room} onChange={(e) => setF({ ...f, room: e.target.value })} placeholder="Room" style={field} />
          {!once && <select value={f.week} onChange={(e) => setF({ ...f, week: e.target.value })} style={field}><option value="">Every week</option><option value="A">Week A only</option><option value="B">Week B only</option></select>}
        </div></>}
      <div className={u.row} style={{ gap: 6 }}>
        <button className="pill" data-active="true" onClick={() => void save()}>Save</button>
        <button className="pill" onClick={() => void remove()}>🗑 Delete</button>
      </div>
      {!isEv && b.date && /school ?work|homework|study/i.test(`${b.subject} ${b.room ?? ""}`) && <SchoolworkFocus date={b.date} tests={tests} onDone={onDone} />}
    </Modal>
  );
}
function AddSession({ at, recent, onClose, onAdd, onFixed }: { at: { date: string; start: string; minutes?: number; preset?: A }; recent: A[]; onClose: () => void; onAdd: (rows: A[]) => void; onFixed: (table: string, data: object, msg: string) => void }) {
  const [mode, setMode] = useState<"session" | "lesson" | "event">("session");
  const [fx, setFx] = useState<A>({ subject: "Maths", room: "", week: "once", title: "", kind: "exam", location: "" });
  const [f, setF] = useState(() => ({ subject: "Maths", topic: "", spec_code: "", method: "questions", minutes: at.minutes ?? 45, start_time: at.start, date: at.date, locked: true, ...(at.preset ?? {}) }));
  const [repeat, setRepeat] = useState(0), [days, setDays] = useState<number[]>([]);
  const [sug, setSug] = useState<A[]>([]);
  useEffect(() => { fetch("/api/revision?view=suggest").then((r) => r.json()).then((j) => setSug(Array.isArray(j) ? j : [])).catch(() => {}); }, []);
  const recents = useMemo(() => { const seen = new Set<string>(); return recent.filter((p) => p.topic && !seen.has(`${p.subject}|${p.topic}`) && seen.add(`${p.subject}|${p.topic}`)).slice(-8).reverse(); }, [recent]);
  const rows = () => { const base = { ...f, spec_code: f.spec_code || null, topic: f.topic || f.subject }; const ds = new Set([f.date]); const wd0 = (new Date(`${f.date}T12:00:00Z`).getUTCDay() + 6) % 7;
    for (const dd of days) ds.add(addD(f.date, (dd - wd0 + 7) % 7)); const out: A[] = [];
    for (const d0 of ds) for (let w = 0; w <= repeat; w++) out.push({ ...base, date: addD(d0, 7 * w) }); return out; };
  return (
    <Modal title={`Add · ${new Date(`${f.date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" })}`} onClose={onClose}>
      <div className={u.row} style={{ gap: 4 }}>{([["session", "📖 Revision session"], ["lesson", "🏫 Lesson (weekly)"], ["event", "📝 Exam / deadline / event"]] as const).map(([k, l]) => <button key={k} className="pill" data-active={mode === k} onClick={() => setMode(k)}>{l}</button>)}</div>
      {mode !== "session" ? <>
        {mode === "lesson"
          ? <div className={u.row} style={{ gap: 4, flexWrap: "wrap" }}>{LESSON_SUBJ.map((sj) => <button key={sj} className="pill" data-active={fx.subject === sj} onClick={() => setFx({ ...fx, subject: sj })} style={{ borderLeft: `3px solid ${colourOf(sj)}` }}>{sj}</button>)}</div>
          : <input autoFocus value={fx.title} onChange={(e) => setFx({ ...fx, title: e.target.value })} placeholder="Title, e.g. Physics mock paper 1" style={field} />}
        <div className={u.row} style={{ gap: 6, flexWrap: "wrap" }}>
          {mode === "lesson" ? <select value={dowOf(f.date)} onChange={(e) => setF({ ...f, date: addD(f.date, Number(e.target.value) - dowOf(f.date)) })} style={field}>{DAYS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select> : <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} style={field} />}
          <input type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} style={field} />
          <select value={f.minutes} onChange={(e) => setF({ ...f, minutes: Number(e.target.value) })} style={field}>{[...new Set([30, 35, 40, 45, 50, 55, 60, 70, 90, 100, 120, 180, f.minutes])].sort((x, y) => x - y).map((x) => <option key={x} value={x}>{x} min</option>)}</select>
          {mode === "lesson" ? <>
            <input value={fx.room} onChange={(e) => setFx({ ...fx, room: e.target.value })} placeholder="Room" style={field} />
            <select value={fx.week} onChange={(e) => setFx({ ...fx, week: e.target.value })} style={field}><option value="once">This date only</option><option value="">Every week</option><option value="A">Week A only</option><option value="B">Week B only</option></select>
          </> : <>
            <select value={fx.kind} onChange={(e) => setFx({ ...fx, kind: e.target.value })} style={field}>{["exam", "deadline", "event", "trip"].map((k) => <option key={k}>{k}</option>)}</select>
            <select value={fx.subject} onChange={(e) => setFx({ ...fx, subject: e.target.value })} style={field}><option value="">No subject</option>{SUBJ.map((x) => <option key={x}>{x}</option>)}</select>
            <input value={fx.location} onChange={(e) => setFx({ ...fx, location: e.target.value })} placeholder="Location" style={field} />
          </>}
        </div>
        <div className={u.row} style={{ gap: 6 }}>
          <button className="pill" data-active="true" disabled={mode === "event" && !fx.title.trim()} onClick={() => {
            const end = hm(mins(f.start_time) + Number(f.minutes));
            if (mode === "lesson") onFixed("timetable", { day: dowOf(f.date), start: f.start_time, end, subject: fx.subject, room: fx.room || null, week: fx.week === "once" ? null : fx.week || null, ...(fx.week === "once" ? { only_date: f.date } : {}) }, fx.week === "once" ? `Added ${fx.subject} on ${nice(f.date)} ${f.start_time}` : `Added ${fx.subject} every ${DAYS[dowOf(f.date) - 1]} ${f.start_time}`);
            else onFixed("events", { title: fx.title.trim(), kind: fx.kind, subject: fx.subject || null, location: fx.location || null, at: new Date(`${f.date}T${f.start_time}:00`).toISOString(), end_at: new Date(`${f.date}T${end}:00`).toISOString() }, `Added ${fx.kind}: ${fx.title}`);
          }}>Add {mode === "lesson" ? "lesson" : fx.kind}</button>
          <small className="label">{mode === "lesson" ? "Pick This date only for a one-off, or repeat it every week (or Week A/B)." : "Exams show on the grid and in Tests; click one to plan revision before it."}</small>
        </div>
      </> : <>
      <div className={u.row} style={{ gap: 4, flexWrap: "wrap" }}>{SUBJ.map((sj) => <button key={sj} className="pill" data-active={f.subject === sj} onClick={() => setF({ ...f, subject: sj })} style={{ borderLeft: `3px solid ${subjCol(sj)}` }}>{sj}</button>)}</div>
      <div className={u.row} style={{ gap: 6, flexWrap: "wrap" }}>
        <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} style={field} />
        <input type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} style={field} />
        <select value={f.minutes} onChange={(e) => setF({ ...f, minutes: Number(e.target.value) })} style={field}>{[...new Set([15, 20, 25, 30, 45, 60, 75, 90, 120, f.minutes])].sort((x, y) => x - y).map((x) => <option key={x} value={x}>{x} min</option>)}</select>
        <select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} style={field}>{METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      <input autoFocus value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && (f.topic || f.spec_code)) onAdd(rows()); }} placeholder="Topic (Enter to add)" style={field} />
      <input value={f.spec_code} onChange={(e) => setF({ ...f, spec_code: e.target.value })} placeholder="Spec code (optional), e.g. 1.02" style={field} />
      {recents.length > 0 && <><span className="label">Recent</span><div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>{recents.map((c) => <button key={c.id} className="pill" style={{ height: "auto", minHeight: 26, fontSize: 12, borderLeft: `3px solid ${subjCol(c.subject)}` }} onClick={() => setF({ ...f, subject: c.subject ?? f.subject, topic: c.topic, spec_code: c.spec_code ?? "", method: c.method ?? f.method })}>{c.subject} {String(c.topic).slice(0, 26)}</button>)}</div></>}
      {sug.length > 0 && <><span className="label">Suggested (most needed first)</span><div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>{sug.slice(0, 10).map((c: A) => <button key={`${c.subject}${c.code}`} className="pill" style={{ height: "auto", minHeight: 26, fontSize: 12 }} title={c.why.join(" · ")} onClick={() => setF({ ...f, subject: c.subject, topic: c.topic, spec_code: c.code ?? "" })}>{c.subject} {c.code} {String(c.topic).slice(0, 28)}</button>)}</div></>}
      <span className="label">Also on</span>
      <div className={u.row} style={{ gap: 4, flexWrap: "wrap" }}>{DAYS.map((dn, i) => <button key={dn} className="pill" data-active={days.includes(i)} onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i])}>{dn}</button>)}
        <label className="label" style={{ marginLeft: 8 }}>Repeat <select value={repeat} onChange={(e) => setRepeat(Number(e.target.value))} style={field}>{[0, 1, 2, 3, 5, 7, 11].map((x) => <option key={x} value={x}>{x ? `${x + 1} weeks` : "just this week"}</option>)}</select></label>
      </div>
      <div className={u.row} style={{ gap: 6, alignItems: "center" }}>
        <button className="pill" data-active="true" onClick={() => onAdd(rows())}>Add {rows().length > 1 ? `${rows().length} sessions` : ""}</button>
        <label className="label" style={{ display: "flex", gap: 4 }}><input type="checkbox" checked={f.locked} onChange={(e) => setF({ ...f, locked: e.target.checked })} />Lock (generator won&apos;t move it)</label>
      </div>
      </>}
    </Modal>
  );
}
/** Saved week templates (kept on this device): save the visible week, apply one to the visible week. */
function Templates({ from, sessions, onApply }: { from: string; sessions: A[]; onApply: (items: A[]) => void }) {
  const KEY = "noesis:tt-templates";
  const [open, setOpen] = useState(false);
  const read = (): Record<string, A[]> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; } };
  const [all, setAll] = useState<Record<string, A[]>>({});
  const save = () => { const name = prompt("Name this template", "Normal school week"); if (!name) return; const items = sessions.filter((p) => p.start_time).map((p) => ({ dow: Math.round((Date.parse(p.date) - Date.parse(from)) / 864e5), start_time: p.start_time, minutes: p.minutes, subject: p.subject, topic: p.topic, spec_code: p.spec_code, method: p.method })); const n = { ...read(), [name]: items }; try { localStorage.setItem(KEY, JSON.stringify(n)); } catch {} setAll(n); };
  return (
    <span style={{ position: "relative" }}>
      <button className="pill" onClick={() => { if (!open) setAll(read()); setOpen(!open); }}>📐 Templates</button>
      {open && <div className="panel" style={{ position: "absolute", top: 36, right: 0, zIndex: 50, background: "var(--bg)", padding: 10, display: "grid", gap: 6, minWidth: 260 }}>
        <button className="pill" onClick={save}>Save this week as a template ({sessions.length})</button>
        {Object.entries(all).map(([k, items]) => <div key={k} className={u.row} style={{ gap: 4 }}><button className="pill" style={{ flex: 1 }} onClick={() => { onApply(items.map(({ dow, ...r }) => ({ ...r, date: addD(from, dow) }))); setOpen(false); }}>Apply “{k}” ({items.length})</button><button className="pill" onClick={() => { const n = read(); delete n[k]; try { localStorage.setItem(KEY, JSON.stringify(n)); } catch {} setAll(n); }}>✕</button></div>)}
        {!Object.keys(all).length && <small className="label">No templates yet.</small>}
      </div>}
    </span>
  );
}
function GeneratePanel({ s, onClose, onDone }: { s: A; onClose: () => void; onDone: (r: A) => void }) {
  const [o, setO] = useState<A>(() => ({ ...s, availabilityText: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [String(i + 1), (s.availability?.[String(i + 1)] ?? []).map((w: A) => `${w.start}-${w.end}`).join(", ")])) }));
  const [busy, setBusy] = useState(false);
  const parse = () => Object.fromEntries(Object.entries(o.availabilityText as Record<string, string>).map(([k, v]) => [k, v.split(/[,;]/).map((x) => x.trim()).filter(Boolean).map((x) => { const [a, b] = x.split("-").map((y) => y.trim()); return { start: a, end: b }; }).filter((w) => /^\d\d:\d\d$/.test(w.start) && /^\d\d:\d\d$/.test(w.end))]));
  const toggle = (k: string, v: string) => setO({ ...o, [k]: o[k].includes(v) ? o[k].filter((x: string) => x !== v) : [...o[k], v] });
  return (
    <Modal title="Generate a revision timetable" onClose={onClose}>
      <small className="label">Fills your study windows from today, around lessons, workouts and events, with what needs it most: weakest spec topics, topics on upcoming tests (sooner = more), unresolved mistakes, due reviews and anything not touched for a while. Your own and locked sessions are kept.</small>
      <span className="label">Study windows (e.g. 16:30-18:00, 19:00-21:00)</span>
      <div style={{ display: "grid", gap: 4 }}>{DAYS.map((dn, i) => <label key={dn} style={{ display: "grid", gridTemplateColumns: "44px 1fr auto", gap: 6, alignItems: "center", fontSize: 13 }}>{dn}<input value={o.availabilityText[String(i + 1)]} onChange={(e) => setO({ ...o, availabilityText: { ...o.availabilityText, [String(i + 1)]: e.target.value } })} style={field} /><label className="label" style={{ display: "flex", gap: 4 }}><input type="checkbox" checked={o.rest_days.includes(i + 1)} onChange={() => setO({ ...o, rest_days: o.rest_days.includes(i + 1) ? o.rest_days.filter((x: number) => x !== i + 1) : [...o.rest_days, i + 1] })} />rest</label></label>)}</div>
      <div className={u.row} style={{ gap: 6, flexWrap: "wrap" }}>
        <label className="label">Session <select value={o.session_min} onChange={(e) => setO({ ...o, session_min: Number(e.target.value) })} style={field}>{[25, 30, 40, 45, 50, 60, 75, 90].map((x) => <option key={x} value={x}>{x} min</option>)}</select></label>
        <label className="label">Break <select value={o.break_min} onChange={(e) => setO({ ...o, break_min: Number(e.target.value) })} style={field}>{[5, 10, 15, 20].map((x) => <option key={x} value={x}>{x} min</option>)}</select></label>
        <label className="label">Max a day <select value={o.max_per_day_min} onChange={(e) => setO({ ...o, max_per_day_min: Number(e.target.value) })} style={field}>{[60, 90, 120, 150, 180, 240, 300, 360].map((x) => <option key={x} value={x}>{x / 60} h</option>)}</select></label>
        <label className="label">Plan ahead <select value={o.days_ahead} onChange={(e) => setO({ ...o, days_ahead: Number(e.target.value) })} style={field}>{[7, 14, 21, 28, 42].map((x) => <option key={x} value={x}>{x} days</option>)}</select></label>
      </div>
      <span className="label">Strategy</span>
      <div className={u.row} style={{ gap: 4, flexWrap: "wrap" }}>{[["balanced", "Balanced"], ["weakest", "Weakest first"], ["tests", "Upcoming tests first"], ["interleaved", "Interleaved (mix subjects)"]].map(([k, l]) => <button key={k} className="pill" data-active={o.strategy === k} onClick={() => setO({ ...o, strategy: k })}>{l}</button>)}</div>
      <span className="label">Subject weighting</span>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 6 }}>{SUBJ.map((sj) => <label key={sj} className="label" style={{ display: "grid", gap: 2 }}>{sj}: {o.subject_weights[sj] ?? 1}×<input type="range" min={0} max={2} step={0.25} value={o.subject_weights[sj] ?? 1} onChange={(e) => setO({ ...o, subject_weights: { ...o.subject_weights, [sj]: Number(e.target.value) } })} /></label>)}</div>
      <span className="label">Methods to use</span>
      <div className={u.row} style={{ gap: 4, flexWrap: "wrap" }}>{METHODS.filter(([k]) => !["reviews", "homework"].includes(k)).map(([k, l]) => <button key={k} className="pill" data-active={o.methods.includes(k)} onClick={() => toggle("methods", k)}>{l}</button>)}</div>
      <div className={u.row} style={{ gap: 12, flexWrap: "wrap" }}>
        <label className="label" style={{ display: "flex", gap: 4 }}><input type="checkbox" checked={o.include_sr} onChange={(e) => setO({ ...o, include_sr: e.target.checked })} />Daily 15-min reviews</label>
        <label className="label" style={{ display: "flex", gap: 4 }}><input type="checkbox" checked={o.exam_eve !== false} onChange={(e) => setO({ ...o, exam_eve: e.target.checked })} />Exam-eve recap (18:00 the day before a test)</label>
        <label className="label" style={{ display: "flex", gap: 4 }}><input type="checkbox" checked={o.include_homework} onChange={(e) => setO({ ...o, include_homework: e.target.checked })} />Slots for homework before it&apos;s due</label>
      </div>
      <div className={u.row} style={{ gap: 6 }}>
        <button className="pill" data-active="true" disabled={busy} onClick={async () => { setBusy(true); const { availabilityText: _a, ...rest } = o; void _a; const r = await api({ action: "generate", settings: { ...rest, availability: parse() } }); setBusy(false); onDone(r); }}>{busy ? "Planning…" : "Generate"}</button>
        <button className="pill" onClick={async () => { const { availabilityText: _a, ...rest } = o; void _a; await api({ action: "settings", settings: { ...rest, availability: parse() } }); onClose(); }}>Save settings only</button>
        <button className="pill" onClick={async () => { if (confirm("Remove all generated sessions from today on? (Yours and locked ones stay.)")) { await api({ action: "clear" }); onClose(); } }}>Clear generated</button>
      </div>
    </Modal>
  );
}

/** A full-screen focus timer for one session: counts down, pauses, and when it ends (or you end it) the
 *  minutes are logged and the session is ticked off (or marked half done). */
function FocusTimer({ p, onDone, onCancel }: { p: A; onDone: (minutes: number) => void; onCancel: () => void }) {
  const total = Number(p.minutes ?? 45) * 60;
  const [left, setLeft] = useState(total);
  const [paused, setPaused] = useState(false);
  const [track, setTrack] = useState<{ on: boolean; allow: string; id: string | null; out: A }>({ on: false, allow: "", id: null, out: null });
  const startTrack = async () => { const r = await fetch("/api/focus", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "start", minutes: Math.round(total / 60), allow: track.allow.split(",").map((x) => x.trim()).filter(Boolean), plan_item_id: p.id }) }).then((x) => x.json()); setTrack((t) => ({ ...t, on: true, id: r.id })); };
  const stopTrack = async () => { if (!track.id) return; await fetch("/api/focus", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "stop", id: track.id }) }); };
  useEffect(() => { if (!track.id) return; const t = setInterval(async () => { const r = await fetch("/api/focus", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "get", id: track.id }) }).then((x) => x.json()); setTrack((x) => ({ ...x, out: r.output })); }, 20000); return () => clearInterval(t); }, [track.id]);
  useEffect(() => { if (paused) return; const t = setInterval(() => setLeft((x) => Math.max(0, x - 1)), 1000); return () => clearInterval(t); }, [paused]);
  useEffect(() => { if (left === 0) { try { new Audio("data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=").play().catch(() => {}); } catch {} queueMicrotask(() => onDone(Math.round(total / 60))); } }, [left]); // eslint-disable-line react-hooks/exhaustive-deps
  const used = Math.round((total - left) / 60);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 330, background: "var(--bg)", display: "grid", placeItems: "center" }}>
      <div style={{ display: "grid", gap: 14, justifyItems: "center", textAlign: "center" }}>
        <span className="label">{p.subject ?? ""} · {p.method}</span>
        <b style={{ fontSize: 22 }}>{p.topic}</b>
        <div style={{ fontSize: "min(22vw, 160px)", fontWeight: 700, fontVariantNumeric: "tabular-nums", lineHeight: 1 }}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</div>
        <div style={{ width: "min(420px, 80vw)", height: 6, borderRadius: 3, background: "var(--surface-2)" }}><div style={{ height: 6, borderRadius: 3, width: `${((total - left) / total) * 100}%`, background: "var(--accent)" }} /></div>
        <div className={u.row} style={{ gap: 8 }}>
          <button className="pill" onClick={() => setPaused(!paused)}>{paused ? "▶ Resume" : "⏸ Pause"}</button>
          <button className="pill" data-active="true" onClick={() => { void stopTrack(); onDone(Math.max(1, used)); }}>■ End ({used} min)</button>
          <button className="pill" onClick={onCancel}>Cancel</button>
        </div>
        <small className="label">Phone away. When it ends, the minutes are logged and the session ticks itself off.</small>
        {!track.on ? (
          <div className={u.row} style={{ gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
            <input value={track.allow} onChange={(e) => setTrack({ ...track, allow: e.target.value })} placeholder="Allowed for this session, e.g. youtube, desmos" style={{ ...field, width: 280 }} />
            <button className="pill" onClick={() => void startTrack()} title="Your PC notes which app is in front every 20 s during this session only">Track my PC focus this session</button>
          </div>
        ) : <small className="label">Tracking PC focus for this session{track.out?.total_s ? `: ${Math.round(((track.out.total_s - track.out.distracted_s) / track.out.total_s) * 100)}% focused so far${track.out.distracted_s ? ` · ${Math.round(track.out.distracted_s / 60)} min on distractions` : ""}` : "…"}</small>}
      </div>
    </div>
  );
}

/** "I've got N minutes": the single best thing to do now, with one button to start it. */
function WhatNow({ onGo }: { onGo: (href: string) => void }) {
  const [m, setM] = useState(30);
  const [r, setR] = useState<A>(null);
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: 10, borderRadius: 12, background: "var(--surface)" }}>
      <b>Got a gap?</b>
      <select value={m} onChange={(e) => setM(Number(e.target.value))} style={field}>{[10, 15, 20, 30, 45, 60, 90].map((x) => <option key={x} value={x}>{x} min free</option>)}</select>
      <button className="pill" onClick={async () => setR(await fetch(`/api/revision?view=now&minutes=${m}`).then((x) => x.json()))}>What should I do?</button>
      {r && <><span style={{ flex: 1, minWidth: 200 }}><b>{r.label}</b> <small className="label">· {r.why}</small></span><button className="pill" data-active="true" onClick={() => onGo(r.href)}>▶ Start</button></>}
    </div>
  );
}
