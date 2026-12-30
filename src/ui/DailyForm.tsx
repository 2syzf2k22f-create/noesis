"use client";
// The daily form: what actually happened today, in Reg's words. Each section can be marked "not relevant /
// nothing"; blank sections on a submitted form come back tomorrow under "From earlier forms".
import { useCallback, useEffect, useMemo, useState } from "react";
import u from "./ui.module.css";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
const field: React.CSSProperties = { height: 32, padding: "0 8px", borderRadius: 8, background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)", minWidth: 0 };
const SUBJ = ["Maths", "Further Maths", "Physics", "Economics", "Other"];
const post = (b: object) => fetch("/api/dailyform", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json());
const nice = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const addD = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const card: React.CSSProperties = { display: "grid", gap: 8, padding: 12, borderRadius: 12, border: "1px solid var(--border)", background: "var(--surface, transparent)" };

export function DailyForm() {
  const [day, setDay] = useState(todayIso);
  const [d, setD] = useState<A>(null);
  const [ans, setAns] = useState<A>({});
  const [skip, setSkip] = useState<A>({});
  const [carry, setCarry] = useState<Record<string, { answer?: A; skip?: string }>>({});
  const [msg, setMsg] = useState("");
  const [slots, setSlots] = useState<A[]>([]);
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => fetch(`/api/dailyform?day=${day}`).then((r) => r.json()).then((j) => { setD(j); const { _carry, ...rest } = j.form?.answers ?? {}; setAns(rest); setSkip(j.form?.skipped ?? {}); setCarry(_carry ?? {}); }).catch(() => {}), [day]);
  useEffect(() => { void load(); }, [load]);
  // keep a draft as he types (not applied until Submit)
  const draft = useMemo(() => JSON.stringify({ ans, skip, carry }), [ans, skip, carry]);
  const body = useMemo(() => ({ day, answers: { ...ans, _carry: carry }, skipped: skip }), [day, ans, skip, carry]);
  useEffect(() => { if (!d) return; const t = setTimeout(() => { if (Object.keys(ans).length || Object.keys(skip).length || Object.keys(carry).length) void post(body); }, 1200); return () => clearTimeout(t); }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  // closing the tab or switching away saves straight away (nothing typed is lost)
  useEffect(() => {
    const flush = () => { if (!d || (!Object.keys(ans).length && !Object.keys(skip).length && !Object.keys(carry).length)) return; try { void fetch("/api/dailyform", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive: true }); } catch {} };
    const vis = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", vis); window.addEventListener("pagehide", flush);
    return () => { document.removeEventListener("visibilitychange", vis); window.removeEventListener("pagehide", flush); flush(); };
  }, [body, d, ans, skip, carry]);
  if (!d) return <div className="label">Loading today&apos;s form…</div>;
  const setA = (k: string, v: A) => setAns((a: A) => ({ ...a, [k]: { ...(a[k] ?? {}), ...v } }));
  const submit = async () => {
    setSaving(true);
    const r = await post({ day, answers: { ...ans, _carry: {} }, skipped: skip, submit: true, carried: Object.entries(carry).map(([key, v]) => { const [cd, k] = key.split("|"); return { day: cd, key: k, ...v }; }) });
    setSaving(false); setSlots(r.slots ?? []);
    setMsg(r.results?.length ? `Saved: ${r.results.join(" · ")}` : "Saved.");
    void load();
  };
  const SkipBar = ({ k, onSkip, value }: { k: string; onSkip?: (v: string | null) => void; value?: string }) => {
    const cur = value ?? skip[k]; const f = onSkip ?? ((v: string | null) => setSkip((s: A) => { const n = { ...s }; if (v) n[k] = v; else delete n[k]; return n; }));
    return <div className={u.row} style={{ gap: 4 }}>
      <button className="pill" data-active={cur === "n/a"} onClick={() => f(cur === "n/a" ? null : "n/a")} style={{ fontSize: 12 }}>Not relevant</button>
      <button className="pill" data-active={cur === "nothing"} onClick={() => f(cur === "nothing" ? null : "nothing")} style={{ fontSize: 12 }}>Nothing to put</button>
    </div>;
  };
  const section = (k: string, ctx: A, a: A, set: (v: A) => void) => {
    switch (k) {
      case "done": return <div style={{ display: "grid", gap: 6 }}>{ctx.items.map((it: A) => { const v = a?.items?.[it.id] ?? {}; const put = (x: A) => set({ items: { ...(a?.items ?? {}), [it.id]: { ...v, kind: it.kind, ...x } } });
        return <div key={it.id} style={{ display: "grid", gap: 4 }}><span style={{ fontSize: 13 }}>{it.label}{it.minutes ? <span className="label"> · planned {it.minutes} min</span> : null}</span>
          <div className={u.row} style={{ gap: 4, flexWrap: "wrap" }}>{(it.kind === "homework" ? [["done", "✓ Finished"], ["partial", "◐ Started"], ["missed", "✗ Not yet"]] : [["done", "✓ Done"], ["partial", "◐ Some"], ["missed", "✗ Didn't"]]).map(([s, l]) => <button key={s} className="pill" data-active={v.status === s} onClick={() => put({ status: v.status === s ? undefined : s })} style={{ fontSize: 12 }}>{l}</button>)}
            {(v.status === "done" || v.status === "partial") && <input type="number" min={0} placeholder="took (min)" value={v.minutes ?? ""} onChange={(e) => put({ minutes: e.target.value })} style={{ ...field, width: 110 }} />}</div></div>; })}</div>;
      case "homework": { const rows: A[] = a?.rows?.length ? a.rows : [{}]; const put = (i: number, x: A) => set({ rows: rows.map((r, j) => (j === i ? { ...r, ...x } : r)) });
        return <div style={{ display: "grid", gap: 8 }}>{ctx.hwNow && <HomeworkNow hw={ctx.hwNow} />}<small className="label">Anything new set today:</small>{rows.map((r, i) => <div key={i} style={{ display: "grid", gap: 4, gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
          <input placeholder="What's the homework?" value={r.title ?? ""} onChange={(e) => put(i, { title: e.target.value })} style={{ ...field, gridColumn: "1 / -1" }} />
          <select value={r.subject ?? ""} onChange={(e) => put(i, { subject: e.target.value })} style={field}><option value="">Subject</option>{SUBJ.map((x) => <option key={x}>{x}</option>)}</select>
          <input type="date" value={r.due ?? ""} onChange={(e) => put(i, { due: e.target.value })} style={field} title="Due" />
          <input type="number" min={5} placeholder="How long? (min)" value={r.minutes ?? ""} onChange={(e) => put(i, { minutes: e.target.value })} style={field} />
          <input placeholder="Topics it's on" value={r.topics ?? ""} onChange={(e) => put(i, { topics: e.target.value })} style={field} />
        </div>)}<button className="pill" style={{ justifySelf: "start" }} onClick={() => set({ rows: [...rows, {}] })}>+ Another</button></div>; }
      case "tests": return <div style={{ display: "grid", gap: 6 }}>{ctx.tests.filter((t: A) => t.prep_minutes == null).map((t: A) => <label key={t.id} className={u.row} style={{ gap: 6, alignItems: "center", fontSize: 13 }}><span style={{ flex: 1 }}>📝 {t.title} · {nice(t.date)}</span><input type="number" min={0} placeholder="revision (min)" value={a?.minutes?.[t.id] ?? ""} onChange={(e) => set({ minutes: { ...(a?.minutes ?? {}), [t.id]: e.target.value } })} style={{ ...field, width: 130 }} /></label>)}<small className="label">Total revision you think each needs.</small></div>;
      case "class": return <div style={{ display: "grid", gap: 10 }}>{ctx.classSubjects.map((sj: string) => { const hs: A[] = ctx.headings[sj] ?? []; const cur = [...hs].reverse().find((h) => h.status === "current");
        return <div key={sj} style={{ display: "grid", gap: 4, fontSize: 13 }}><span><b style={{ fontWeight: 600 }}>{sj}</b>{cur ? <span className="label"> · was on {cur.code} {cur.title}</span> : null}</span>
          <TopicPicker items={hs} value={a?.topics?.[sj] ?? ""} onChange={(v) => set({ topics: { ...(a?.topics ?? {}), [sj]: v } })} /></div>; })}
        <small className="label">Pick the topic, then narrow it down as far as you like. Everything before it is ticked as covered, so revision only uses what you&apos;ve done in class.</small></div>;
      case "screentime": return <label className={u.row} style={{ gap: 6, alignItems: "center", fontSize: 13 }}>Total today<input type="number" min={0} placeholder="minutes" value={a?.minutes ?? ""} onChange={(e) => set({ minutes: e.target.value })} style={{ ...field, width: 120 }} /><span className="label">min (Settings › Screen Time on your phone)</span></label>;
      case "reading": return <div style={{ display: "grid", gap: 6 }}>
        <div className={u.row} style={{ gap: 4 }}><button className="pill" data-active={a?.did === true} onClick={() => set({ did: a?.did === true ? undefined : true })}>📖 Read</button><button className="pill" data-active={a?.did === false} onClick={() => set({ did: a?.did === false ? undefined : false })}>Didn&apos;t read</button></div>
        {a?.did !== false && <><div style={{ display: "grid", gap: 4, gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
          <select value={a?.book_id ?? ""} onChange={(e) => set({ book_id: e.target.value })} style={field}><option value="">Book…</option>{ctx.reading.map((b: A) => <option key={b.id} value={b.id}>{b.title}{b.current_page ? ` (p. ${b.current_page})` : ""}</option>)}</select>
          <input type="number" min={0} placeholder="Pages read" value={a?.pages ?? ""} onChange={(e) => set({ pages: e.target.value })} style={field} />
          <input type="number" min={0} placeholder="Page you're on now" value={a?.page_now ?? ""} onChange={(e) => set({ page_now: e.target.value })} style={field} /></div>
          <textarea placeholder="Key takeaways (optional)" value={a?.takeaways ?? ""} onChange={(e) => set({ takeaways: e.target.value })} rows={2} style={{ ...field, height: "auto", padding: 8, fontFamily: "inherit" }} /></>}</div>;
      case "gym": { const sets: A[] = a?.sets?.length ? a.sets : [{}]; const put = (i: number, x: A) => set({ sets: sets.map((r, j) => (j === i ? { ...r, ...x } : r)) });
        return <div style={{ display: "grid", gap: 6 }}>
          <div className={u.row} style={{ gap: 4 }}><button className="pill" data-active={a?.did === true} onClick={() => set({ did: a?.did === true ? undefined : true })}>🏋 Went</button><button className="pill" data-active={a?.did === false} onClick={() => set({ did: a?.did === false ? undefined : false })}>Didn&apos;t go</button>
            {a?.did !== false && <input placeholder="Routine (e.g. Upper A)" value={a?.routine ?? ""} onChange={(e) => set({ routine: e.target.value })} style={{ ...field, flex: 1 }} />}</div>
          {a?.did !== false && <>{sets.map((r, i) => <div key={i} style={{ display: "grid", gap: 4, gridTemplateColumns: "2fr 1fr 1fr 1fr" }}>
            <input placeholder="Exercise" value={r.exercise ?? ""} onChange={(e) => put(i, { exercise: e.target.value })} style={field} />
            <input type="number" placeholder="kg" value={r.weight ?? ""} onChange={(e) => put(i, { weight: e.target.value })} style={field} />
            <input type="number" placeholder="reps" value={r.reps ?? ""} onChange={(e) => put(i, { reps: e.target.value })} style={field} />
            <input type="number" placeholder="sets" value={r.sets ?? ""} onChange={(e) => put(i, { sets: e.target.value })} style={field} />
          </div>)}<button className="pill" style={{ justifySelf: "start" }} onClick={() => set({ sets: [...sets, {}] })}>+ Exercise</button></>}</div>; }
      case "notes": return <textarea placeholder="How the day went, how long things really took, anything the plan should know" value={a?.text ?? ""} onChange={(e) => set({ text: e.target.value })} rows={3} style={{ ...field, height: "auto", padding: 8, fontFamily: "inherit" }} />;
    }
    return null;
  };
  const submitted = !!d.form?.submitted_at;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className={u.row} style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <button className="pill" onClick={() => setDay(addD(day, -1))}>◀</button>
        <b>{day === todayIso() ? "Today" : nice(day)}</b>
        {day < todayIso() && <button className="pill" onClick={() => setDay(addD(day, 1))}>▶</button>}
        {day !== todayIso() && <button className="pill" onClick={() => setDay(todayIso())}>Today</button>}
        <span className="label" style={{ marginLeft: "auto" }}>{submitted ? `Submitted ${new Date(d.form.submitted_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · you can still change it` : "Draft saves as you type"}</span>
      </div>
      {d.sections.map((k: string) => <div key={k} style={card}>
        <div className={u.row} style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}><b style={{ flex: 1 }}>{d.titles[k]}</b><SkipBar k={k} /></div>
        {skip[k] ? <small className="label">Marked as {skip[k] === "n/a" ? "not relevant" : "nothing to put"}.</small> : section(k, d.ctx, ans[k], (v) => setA(k, v))}
      </div>)}
      {d.carried.length > 0 && <div style={{ ...card, borderColor: "var(--accent)" }}>
        <b>Still to fill in from earlier days</b><small className="label">These were left blank. Answer them here (they&apos;re saved to the right day), or mark them as not relevant.</small>
        {d.carried.map((c: A) => { const key = `${c.day}|${c.key}`; const cv = carry[key] ?? {};
          return <div key={key} style={{ display: "grid", gap: 6, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
            <div className={u.row} style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}><b style={{ fontSize: 14, flex: 1 }}>{d.titles[c.key]} <span className="label">· from {c.day === addD(day, -1) ? "yesterday" : nice(c.day)}</span></b>
              <SkipBar k={key} value={cv.skip} onSkip={(v) => setCarry((x) => ({ ...x, [key]: { ...cv, skip: v ?? undefined } }))} /></div>
            {!cv.skip && section(c.key, c.ctx, cv.answer, (v) => setCarry((x) => ({ ...x, [key]: { ...cv, answer: { ...(cv.answer ?? {}), ...v } } })))}
          </div>; })}
      </div>}
      <div className={u.row} style={{ gap: 8, alignItems: "center" }}>
        <button className="pill" data-active="true" disabled={saving} onClick={() => void submit()}>{saving ? "Saving…" : submitted ? "Update" : "Submit"}</button>
        <small className="label">{msg || "Blank sections come back on tomorrow's form."}</small>
      </div>
      {slots.length > 0 && <div style={card}><b>Time for your new homework</b>
        {slots.map((s: A) => <HomeworkSlots key={s.homework_id} s={s} />)}</div>}
    </div>
  );
}

function HomeworkSlots({ s }: { s: A }) {
  const [done, setDone] = useState("");
  const book = async (sl: A, free = false) => { const end = new Date(Date.parse(`2000-01-01T${sl.start}:00Z`) + s.minutes * 60e3).toISOString().slice(11, 16); await post({ action: "book", homework_id: s.homework_id, title: s.title, subject: s.subject, date: sl.date, start: sl.start, end, minutes: s.minutes, free_time: free }); setDone(`Booked ${nice(sl.date)} ${sl.start}–${end}`); };
  const all: A[] = [...(s.next ?? []), ...(s.biggest && !(s.next ?? []).some((x: A) => x.date === s.biggest.date && x.start === s.biggest.start) ? [s.biggest] : [])];
  const kind: Record<string, string> = { free: "nothing planned", schoolwork: "Schoolwork time", free_period: "free period" };
  return <div style={{ display: "grid", gap: 4, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
    <span style={{ fontSize: 13 }}>📚 <b>{s.title}</b> · {s.minutes} min · due {nice(s.due)}</span>
    {done ? <small className="label">✓ {done}</small> : <>
      {all.map((sl, i) => <button key={i} className="pill" style={{ justifySelf: "start" }} onClick={() => void book(sl)}>{nice(sl.date)} {sl.start}–{sl.end} · {kind[sl.kind] ?? sl.kind}{sl === s.biggest ? " · biggest gap" : ""}</button>)}
      {!all.length && (s.free_time ?? []).length > 0 && <><small className="label">Your timetable is full before it&apos;s due. There&apos;s free time you could use instead:</small>
        {s.free_time.map((sl: A, i: number) => <button key={i} className="pill" style={{ justifySelf: "start" }} onClick={() => void book(sl, true)}>Replace part of your free time: {nice(sl.date)} {sl.start}</button>)}</>}
      {!all.length && !(s.free_time ?? []).length && <small className="label">No free slot before it&apos;s due. Ask Apollo to move something, or add it yourself on the timetable.</small>}
    </>}
  </div>;
}

/** Where the class is up to: topic, then subtopic, then statement, in spec order. The deepest pick is the answer. */
function TopicPicker({ items, value, onChange }: { items: A[]; value: string; onChange: (v: string) => void }) {
  const has = (a: string, c: string) => c.length > a.length && c.startsWith(a) && !/\d/.test(c[a.length]);
  // nearest container of each item (items are in spec order)
  const parent = useMemo(() => { const m = new Map<string, string | null>(); const stack: string[] = [];
    for (const it of items) { while (stack.length && !has(stack[stack.length - 1], it.code)) stack.pop(); m.set(it.code, stack[stack.length - 1] ?? null); stack.push(it.code); } return m; }, [items]);
  const kids = (c: string | null) => items.filter((it) => parent.get(it.code) === c);
  const path: string[] = []; for (let c: string | null = value || null; c; c = parent.get(c) ?? null) path.unshift(c);
  const levels: (string | null)[] = [null, ...path];
  const mark = (it: A) => (it.status === "done" ? "✓ " : it.status === "current" ? "▶ " : "");
  return <div style={{ display: "grid", gap: 4 }}>
    {levels.map((p, i) => { const opts = kids(p); if (!opts.length) return null; const chosen = path[i] ?? "";
      return <select key={`${p}`} value={chosen} onChange={(e) => onChange(e.target.value || (p ?? ""))} style={{ ...field, height: 36, marginLeft: i * 14, width: `calc(100% - ${i * 14}px)` }}>
        <option value="">{i === 0 ? "Topic covered today…" : "Narrow it down (optional)…"}</option>
        {opts.map((it) => <option key={it.code} value={it.code}>{mark(it)}{it.code} {it.title || "(statement)"}</option>)}
      </select>; })}
  </div>;
}

/** Every open homework: due when, how long it needs, how much is done and booked. */
function HomeworkNow({ hw }: { hw: A[] }) {
  const [now] = useState(() => Date.now());
  if (!hw.length) return <small className="label">No homework open right now.</small>;
  return <div style={{ display: "grid", gap: 4 }}>
    <small className="label">Your homework right now</small>
    {hw.map((h) => { const due = h.due_at ? Date.parse(h.due_at) : NaN; const late = due < now; const pct = h.need ? Math.min(100, Math.round((Number(h.done ?? 0) / h.need) * 100)) : 0;
      return <div key={h.id} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: "2px 10px", padding: "6px 8px", borderRadius: 8, background: "var(--surface-2, var(--bg))", fontSize: 13 }}>
        <span style={{ minWidth: 0 }}>{h.subject ? <b style={{ fontWeight: 600 }}>{h.subject} · </b> : null}{h.title}</span>
        <span className="label" style={{ color: late ? "var(--danger)" : undefined, whiteSpace: "nowrap" }}>{isNaN(due) ? "no due date" : `${late ? "overdue · " : "due "}${new Date(due).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}`}</span>
        <span className="label">{h.need} min needed · {h.done ?? 0} done{h.planned ? ` · ${h.planned} booked` : ""}{h.next ? ` · next ${nice(String(h.next).slice(0, 10))} ${String(h.next).slice(11, 16)}` : ""}</span>
        <span style={{ alignSelf: "center", width: 60, height: 4, borderRadius: 4, background: "var(--border)", overflow: "hidden" }}><span style={{ display: "block", height: "100%", width: `${pct}%`, background: "var(--good)" }} /></span>
      </div>; })}
    <small className="label">Finished one? Tick it in &ldquo;What you got done&rdquo; or on the Homework page.</small>
  </div>;
}
