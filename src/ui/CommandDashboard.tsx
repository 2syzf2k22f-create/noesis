"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApollo } from "@/shell/apollo";
import { uiStore } from "@/shell/uiStore";
import { RichText } from "./RichText";
import { mergeLocal } from "./mergeLocal";
import { useStickyScroll } from "./useStickyScroll";
import { layoutDay, links } from "./RevisionTimetable";
import { CONTAINER_RE, HATCH, SUBJ, isHw, look, subjCol, tint } from "./weekLook";
import { TodoCard, TodoLane } from "./Todos";
import c from "./command.module.css";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;

const H0 = 7, H1 = 24;
const mins = (t: string) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
const hm = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, "0")}:${String(Math.round(n % 60)).padStart(2, "0")}`;
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 >= 1 ? ` ${String(Math.round(m % 60)).padStart(2, "0")}m` : ""}` : `${Math.round(m)}m`);
const addD = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const dayName = (d: string, o: Intl.DateTimeFormatOptions = { weekday: "short" }) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", o);
const ukNow = () => { const s = new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", second: "2-digit" }); const [h, m, x] = s.split(":").map(Number); return h * 60 + m + x / 60; };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;


/** Animated number: eases from 0 to the target once it's known. */
function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const still = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = still ? 1 : Math.min(1, (t - t0) / ms);
      setV(target * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

/** Look of one calendar block. */

export function CommandDashboard() {
  const { changes, submit, reply, orbState, openChat } = useApollo();
  const [d, setD] = useState<A>(null);
  const [err, setErr] = useState(false);
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(-1); // set after mount so server and browser HTML match
  const load = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => { window.addEventListener("noesis:command-refresh", load); return () => window.removeEventListener("noesis:command-refresh", load); }, [load]);
  useEffect(() => {
    fetch("/api/command").then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => { setD(j); setErr(false); }).catch(() => setErr(true));
  }, [changes, tick]);
  useEffect(() => { const t0 = setTimeout(() => setNow(ukNow()), 0); const t = setInterval(() => setNow(ukNow()), 1000); const r = setInterval(load, 5 * 60e3); return () => { clearTimeout(t0); clearInterval(t); clearInterval(r); }; }, [load]);

  const today: string = d?.today ?? (now < 0 ? "" : new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" }));
  const todaySess: A[] = useMemo(() => (d?.week?.sessions ?? []).filter((p: A) => String(p.date).slice(0, 10) === today && p.start_time && p.status !== "proposed").sort((a: A, b: A) => mins(a.start_time) - mins(b.start_time)), [d, today]);
  const current = todaySess.find((p) => p.status === "planned" && mins(p.start_time) <= now && now < mins(p.start_time) + Number(p.minutes ?? 45));
  const next = todaySess.find((p) => p.status === "planned" && mins(p.start_time) > now);
  const left = todaySess.filter((p) => p.status === "planned" && mins(p.start_time) + Number(p.minutes ?? 45) > now);

  if (err && !d) return <div className={c.root}><div className={`${c.card} ${c.empty}`}>Couldn&apos;t load your dashboard. The database may be offline. <button className={c.btn} onClick={load} style={{ marginLeft: 8 }}>Retry</button></div></div>;
  if (now < 0 || !d) return (
    <div className={c.root} data-ui="command" aria-busy="true">
      <div className={c.top}><h1 className={c.title}>Today</h1></div>
      <div className={c.grid}>
        <div className={`${c.skel} ${c.s8}`} style={{ height: 250 }} /><div className={`${c.skel} ${c.s4} ${c.r2}`} style={{ minHeight: 600 }} />
        <div className={`${c.skel} ${c.s8}`} style={{ height: 340 }} />
      </div>
    </div>
  );

  return (
    <div className={c.root} data-ui="command">
      <header className={c.top}>
        <h1 className={c.title}>Today</h1>
        {current && <span className={c.chip}><span className={`${c.dot} ${c.live}`} style={{ background: subjCol(current.subject) }} />{current.subject ?? "Session"} · {Math.floor(now - mins(current.start_time))}m in</span>}
        {!current && next && <span className={c.chip}><span className={c.dot} style={{ background: subjCol(next.subject) }} />Next at {next.start_time.slice(0, 5)}</span>}
        <div className={c.meta}>
          <span className="tnum">{dayName(today, { weekday: "short", day: "numeric", month: "short" })} · {hm(now)}</span>
          <Link href="/s/settings" className={c.chip} title={d.relay ? "The relay is running" : "The relay is offline: PC tools and background jobs are paused"}><span className={`${c.dot} ${d.relay ? "" : c.live}`} style={{ background: d.relay ? "var(--good)" : "var(--danger)" }} />Relay</Link>
        </div>
      </header>

      <div className={c.grid}>
        <Hero d={d} now={now} today={today} current={current} next={next} todaySess={todaySess} onDone={load} />
        <ApolloCard d={d} left={left} submit={submit} reply={reply} busy={orbState === "thinking" || !!reply?.pending} onChange={load} openChat={openChat} />
        <Week d={d} today={today} now={now} />
        <TodoCard todos={d?.todos ?? []} counts={d?.todoCounts} today={today} className={`${c.card} ${c.s4}`} style={{ animationDelay: ".12s" }} />
        <Study d={d} />
        <Mastery d={d} />
        <Kpis d={d} />
      </div>
    </div>
  );
}

function Ring({ pct, col, children }: { pct: number; col: string; children: React.ReactNode }) {
  const R = 82, C = 2 * Math.PI * R;
  return (
    <figure className={c.ring}>
      <svg width="190" height="190" viewBox="0 0 190 190" aria-hidden="true">
        <circle cx="95" cy="95" r={R} fill="none" stroke="var(--surface-3, var(--surface-2))" strokeWidth="8" />
        {Array.from({ length: 48 }, (_, i) => (
          <line key={i} x1="95" y1="4" x2="95" y2={i % 4 ? 9 : 12} stroke={i % 4 ? "var(--border-2, var(--border))" : "var(--text-faint, var(--text-dim))"} strokeWidth="1.2" transform={`rotate(${i * 7.5} 95 95)`} />
        ))}
        <circle className={c.ringArc} cx="95" cy="95" r={R} fill="none" stroke={col} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${Math.max(0.002, pct) * C} ${C}`} transform="rotate(-90 95 95)" />
      </svg>
      <div className={c.ringText}>{children}</div>
    </figure>
  );
}

function Hero({ d, now, today, current, next, todaySess, onDone }: { d: A; now: number; today: string; current?: A; next?: A; todaySess: A[]; onDone: () => void }) {
  const p = current ?? next;
  const col = p ? subjCol(p.subject) : "var(--text)";
  const start = p ? mins(p.start_time) : 0, len = p ? Number(p.minutes ?? 45) : 0;
  const test = p && (d?.tests ?? []).find((t: A) => t.subject && t.subject === p.subject && t.days <= 21);
  const mark = async (status: string) => {
    if (!p) return;
    await fetch("/api/revision", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "update", id: p.id, status, ...(status === "done" && current ? { done_minutes: Math.max(5, Math.round(now - start)) } : {}) }) }).catch(() => null);
    onDone();
  };
  // today's timeline, 07:00 to midnight
  const span = (H1 - H0) * 60;
  const strip = useMemo(() => {
    const busy = (d?.week?.busy?.[today] ?? []).filter((x: A) => x.table);
    return [
      ...busy.map((x: A) => ({ a: mins(x.start), b: mins(x.end), col: x.table === "events" ? (x.kind === "exam" ? "var(--subj-test)" : "var(--warn, #e5a03b)") : CONTAINER_RE.test(`${x.subject ?? ""} ${x.room ?? ""}`) ? "var(--border-2, var(--border))" : "var(--text-faint, var(--text-dim))", z: 0 })),
      ...todaySess.map((s) => ({ a: mins(s.start_time), b: mins(s.start_time) + Number(s.minutes ?? 45), col: s.status === "done" ? tint(subjCol(s.subject), 55) : subjCol(s.subject), z: 1 })),
    ].filter((x) => x.b > H0 * 60).sort((x, y) => x.z - y.z || x.a - y.a);
  }, [d, today, todaySess]);

  let pct = 0, big = "—", sub = "";
  if (current) { pct = Math.min(1, (now - start) / len); const r = Math.max(0, start + len - now); big = `${String(Math.floor(r)).padStart(2, "0")}:${String(Math.floor((r % 1) * 60)).padStart(2, "0")}`; sub = `of ${dur(len)} · ends ${hm(start + len)}`; }
  else if (next) { const r = start - now; pct = Math.max(0, 1 - r / 120); big = r >= 60 ? `${Math.floor(r / 60)}h ${String(Math.floor(r % 60)).padStart(2, "0")}` : `${String(Math.floor(r)).padStart(2, "0")}:${String(Math.floor((r % 1) * 60)).padStart(2, "0")}`; sub = `until ${next.start_time.slice(0, 5)}`; }
  else { pct = Math.min(1, Math.max(0, (now - H0 * 60) / span)); big = `${Math.round(pct * 100)}%`; sub = "of the day gone"; }
  const doneM = todaySess.filter((s) => s.status === "done").reduce((a, s) => a + Number(s.done_minutes ?? s.minutes ?? 0), 0);
  const toGo = todaySess.filter((s) => s.status === "planned").reduce((a, s) => a + Number(s.minutes ?? 0), 0);
  const later = [
    ...todaySess.filter((s) => s !== p && s.status === "planned" && mins(s.start_time) > now).map((s) => ({ t: mins(s.start_time), label: `${s.subject ? `${s.subject} · ` : ""}${s.topic ?? "Revision"}` })),
    ...(d?.week?.busy?.[today] ?? []).filter((x: A) => x.table === "events" && mins(x.start) > now).map((x: A) => ({ t: mins(x.start), label: String(x.why ?? "Event") })),
  ].sort((a, b) => a.t - b.t).slice(0, 3);

  return (
    <section className={`${c.card} ${c.s8} ${c.hero}`}>
      <Ring pct={pct} col={col}><span className={c.big}>{big}</span><span className={c.sub}>{sub}</span></Ring>
      <div style={{ minWidth: 0, width: "100%" }}>
        {p ? (
          <>
            <div className={c.tags}>
              {p.subject && <span className={c.chip}><span className={c.dot} style={{ background: col }} />{p.subject}</span>}
              {p.spec_code && <span className={c.chip}>Spec {p.spec_code}</span>}
              <span className={c.chip}>{p.method ?? "revise"} · {dur(len)}</span>
              {test && <span className={c.chip} style={{ color: "var(--subj-test)", borderColor: tint("var(--subj-test)", 30), background: tint("var(--subj-test)", 8) }}>{test.title} · {test.days === 0 ? "today" : test.days === 1 ? "tomorrow" : `in ${test.days} days`}</span>}
              {!current && <span className={c.chip}>Up next</span>}
            </div>
            <h2 className={c.heroTitle} key={p.id}>{p.topic ?? "Revision"}</h2>
            {p.reason && <div className={c.why}>Why now: {String(p.reason).replace(/^added by you$/, "you added it")}</div>}
          </>
        ) : (
          <>
            <div className={c.tags}><span className={c.chip}>Nothing booked right now</span></div>
            <h2 className={c.heroTitle}>{todaySess.some((s) => s.status === "planned") ? "Up later today" : "Your day is clear"}</h2>
            <div className={c.why}>Ask Apollo to plan something, or add an event on the timetable.</div>
          </>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 18, fontSize: 12, color: "var(--text-dim)" }}><span>Today</span><span className="tnum">{dur(doneM)} done · {dur(toGo)} to go</span></div>
        <div className={c.strip} role="img" aria-label={`Today: ${dur(doneM)} done, ${dur(toGo)} to go`}>
          {strip.map((x, i) => <i key={i} style={{ left: `${((Math.max(x.a, H0 * 60) - H0 * 60) / span) * 100}%`, width: `${(Math.max(4, x.b - Math.max(x.a, H0 * 60)) / span) * 100}%`, background: x.col, animationDelay: `${0.1 + i * 0.03}s` }} />)}
          <span className={c.stripNow} style={{ left: `${Math.min(100, Math.max(0, (now - H0 * 60) / span) * 100)}%` }} />
        </div>
        <div className={c.stripTicks}>{[7, 11, 15, 19, 23].map((h) => <span key={h} style={{ position: "absolute", left: `${((h - H0) / (H1 - H0)) * 100}%`, transform: h === H0 ? undefined : "translateX(-50%)" }}>{String(h).padStart(2, "0")}:00</span>)}</div>
        <div className={c.actions}>
          {p && <Link className={`${c.btn} ${c.primary}`} href={links(p).questions}>Practice questions <span className={c.kbd}>↵</span></Link>}
          {p && <Link className={c.btn} href={links(p).tutor}>Learn with tutor</Link>}
          {p && <Link className={c.btn} href={links(p).notes}>Notes</Link>}
          {current && <button className={`${c.btn} ${c.ghost}`} onClick={() => mark("done")}>Mark done</button>}
          {!p && <Link className={`${c.btn} ${c.primary}`} href="/s/school/timetable">Open timetable</Link>}
        </div>
        {later.length > 0 && <div className={c.next}><span>Later</span>{later.map((x, i) => <span key={i}><b>{hm(x.t)}</b> {x.label}</span>)}</div>}
      </div>
    </section>
  );
}

function ApolloCard({ d, left, submit, reply, busy, onChange, openChat }: { d: A; left: A[]; submit: (t: string, o?: { quiet?: string }) => void; reply: A; busy: boolean; onChange: () => void; openChat: (id: string | null) => void }) {
  const [q, setQ] = useState("");
  const [working, setWorking] = useState<"" | "apply" | "dismiss" | "plan">("");
  const hw: A[] = d.homework ?? [];
  const tests: A[] = d.tests ?? [];
  const props: A[] = d.proposals ?? [];
  const weakest = (d.mastery?.rows ?? []).filter((r: A) => r.avg != null).sort((a: A, b: A) => a.avg - b.avg)[0];
  const radar: { text: string; when: string; col: string; href: string }[] = [];
  for (const h of hw.filter((x) => x.due && x.due <= addD(d.today, 3) && !x.booked).slice(0, 2)) radar.push({ text: `${h.title} isn't booked yet`, when: h.due === d.today ? "due today" : `due ${dayName(h.due)}`, col: subjCol(h.subject), href: "/s/school/homework" });
  for (const t of tests.filter((x) => x.days <= 14).slice(0, 2)) radar.push({ text: t.title, when: t.days === 0 ? "today" : `${dayName(t.date)} · ${plural(t.days, "day")}`, col: "var(--subj-test)", href: "/s/school/tests" });
  if (d.form?.total && !d.form.submitted) radar.push({ text: `Daily form · ${plural(d.form.total - d.form.done, "section")} left${d.form.carried ? ` (+${d.form.carried} earlier)` : ""}`, when: "tonight", col: "var(--text-faint, var(--text-dim))", href: "/s/school/form" });
  if (d.term?.end) { const left = Math.round((Date.parse(`${d.term.end}T12:00:00Z`) - Date.parse(`${d.today}T12:00:00Z`)) / 864e5); if (left <= 21) radar.push({ text: left === 0 ? "Last day of term" : `End of term${d.term.next_back ? ` · back ${dayName(d.term.next_back, { day: "numeric", month: "short" })}` : ""}`, when: left === 0 ? "today" : `${dayName(d.term.end)} · ${plural(left, "day")}`, col: "var(--subj-read)", href: "/s/school/timetable" }); }
  for (const b of ((d.arbor?.recent ?? []) as A[]).filter((x) => x.kind === "negative" && x.date >= addD(d.today, -7)).slice(0, 2)) radar.push({ text: `Negative point · ${b.reason}`, when: dayName(String(b.date).slice(0, 10), { weekday: "short", day: "numeric" }), col: "var(--danger)", href: "/s/school" });
  if (!d.relay) radar.push({ text: "Relay is offline · PC jobs are paused", when: "now", col: "var(--danger)", href: "/s/settings" });
  const mleft = left.reduce((a, p) => a + Number(p.minutes ?? 0), 0);
  const chips = ["What should I do now?", "Plan my evening", weakest ? `Quiz me on ${weakest.name}` : "Quiz me on my weakest topic"];
  // the chat lives here: answers stay in this card, and the floating chatbox only opens when you ask for it
  const { activeConv, chatId, changes } = useApollo();
  const conv = activeConv ?? chatId;
  const [msgs, setMsgs] = useState<{ id: string; role: string; content: string }[]>([]);
  useEffect(() => {
    if (!conv) return;
    let live = true;
    fetch(`/api/chats/${conv}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j?.messages) setMsgs((prev) => mergeLocal(prev, j.messages.slice(-40), (m) => m.id.startsWith("local-"))); }).catch(() => {});
    return () => { live = false; };
  }, [conv, changes, reply?.pending]);
  const send = (t: string) => {
    if (!t.trim()) return;
    setMsgs((m) => [...m, { id: `local-${m.length}`, role: "user", content: t.trim() }]);
    submit(t.trim(), { quiet: "dashboard" });
    setQ("");
  };
  const act = async (kind: "apply" | "dismiss" | "plan") => {
    setWorking(kind);
    const body = kind === "plan" ? { action: "propose", settings: { days_ahead: 7 } } : { action: "proposal", accept: kind === "apply" };
    await fetch("/api/revision", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setWorking("");
    onChange();
  };
  const mine = reply && (reply.origin == null || reply.origin === "dashboard") && (reply.pending || reply.text) ? reply : null;
  const flat = (x: string) => x.replace(/\s+/g, " ").trim().slice(0, 80);
  const shown = msgs.filter((m) => !(mine && !mine.pending && m.role === "assistant" && flat(m.content) === flat(mine.text)));
  const liveText = mine && (mine.pending || !msgs.some((m) => m.role === "assistant" && flat(m.content) === flat(mine.text))) ? mine : null;
  const { ref: thread, away, jump } = useStickyScroll<HTMLDivElement>([shown.length, liveText?.text, liveText?.pending]);
  const propMins = props.reduce((a, p) => a + p.minutes, 0);
  return (
    <section className={`${c.card} ${c.s4} ${c.r2} ${c.apollo}`} style={{ animationDelay: ".06s" }}>
      <div className={c.ch}>
        <span className={c.amark} data-busy={busy} aria-hidden="true">{["--subj-maths", "--subj-fm", "--subj-physics", "--subj-econ"].map((v) => <i key={v} style={{ background: `var(${v})` }} />)}</span>
        <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}><b style={{ fontWeight: 600 }}>Apollo</b><span className={c.sub}>Watching your timetable, homework and tests</span></div>
        <span className={c.status}>{busy ? <><span className={`${c.dot} ${c.live}`} style={{ background: "var(--text-dim)" }} />Thinking</> : "Ready"}</span>
      </div>
      <div className={c.ab}>
        <p>
          {left.length ? <><b>{plural(left.length, "session")}</b> left today ({dur(mleft)}).</> : <>Nothing else booked today.</>}{" "}
          {tests[0] ? <>Next test: <b>{tests[0].title}</b> {tests[0].days === 0 ? "today" : tests[0].days === 1 ? "tomorrow" : `in ${tests[0].days} days`}.</> : null}{" "}
          {weakest && weakest.avg < 60 ? <>Weakest in {d.mastery.subject}: <b style={{ color: "var(--subj-test)" }}>{weakest.name}</b> ({weakest.avg}%).</> : null}
        </p>

        {props.length > 0 ? (
          <div>
            <div className={c.diff}>
              <div className={c.dhd}><span>Proposed plan</span><span>{plural(props.length, "session")} · {dur(propMins)}</span></div>
              {props.slice(0, 6).map((p, i) => (
                <div key={p.id} className={`${c.dr} ${c.add}`} style={{ animationDelay: `${0.15 + i * 0.05}s` }}>
                  <span>+</span><span>{dayName(p.date)} {p.start ?? "--:--"}</span><span>{p.subject ? `${p.subject} · ` : ""}{p.topic ?? p.method ?? "Revision"}</span><span>{dur(p.minutes)}</span>
                </div>
              ))}
              {props.length > 6 && <div className={c.dr} style={{ color: "var(--text-faint, var(--text-dim))" }}><span /><span /><span>+ {props.length - 6} more</span><span /></div>}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button className={`${c.btn} ${c.primary}`} style={{ flex: 1, justifyContent: "center" }} disabled={!!working} onClick={() => act("apply")}>{working === "apply" ? "Applying…" : "Apply changes"}</button>
              <Link className={c.btn} href="/s/school/timetable">Edit</Link>
              <button className={`${c.btn} ${c.ghost}`} disabled={!!working} onClick={() => act("dismiss")}>Dismiss</button>
            </div>
          </div>
        ) : (
          <button className={c.btn} style={{ justifyContent: "center" }} disabled={!!working} onClick={() => act("plan")}>{working === "plan" ? "Planning…" : "Plan my next 7 days"}</button>
        )}

        {radar.length > 0 && (
          <div>
            <div className={c.lbl} style={{ marginBottom: 2 }}>On Apollo&apos;s radar</div>
            {radar.map((r, i) => <Link key={i} href={r.href} className={c.row}><span className={c.dot} style={{ background: r.col }} /><span>{r.text}</span><span className={c.when}>{r.when}</span></Link>)}
          </div>
        )}

        {hw.length > 0 && (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 2 }}><span className={c.lbl}>Homework</span><Link href="/s/school/homework" className={c.sub}>All</Link></div>
            {hw.slice(0, 4).map((h) => {
              const urgent = h.due && h.due <= addD(d.today, 1);
              return (
                <Link key={h.id} href="/s/school/homework" className={c.row}>
                  <span className={c.dot} style={{ background: subjCol(h.subject) }} />
                  <span>{h.title}<span className={c.sub}>{h.est ? ` · ~${dur(Number(h.est))}` : ""}{h.booked ? " · booked" : ""}</span></span>
                  <span className={c.when} style={urgent ? { color: "var(--subj-test)" } : undefined}>{h.due ? (h.due === d.today ? "today" : h.due === addD(d.today, 1) ? "tomorrow" : dayName(h.due, { weekday: "short", day: "numeric" })) : "no date"}</span>
                </Link>
              );
            })}
          </div>
        )}

        {left.length > 0 && (
          <div>
            <div className={c.lbl} style={{ marginBottom: 2 }}>Rest of today</div>
            {left.slice(0, 4).map((p) => (
              <Link key={p.id} href={links(p).questions} className={c.row}>
                <span className={c.dot} style={{ background: subjCol(p.subject) }} />
                <span>{p.topic ?? "Revision"}<span className={c.sub}>{p.subject ? ` · ${p.subject}` : ""}</span></span>
                <span className={c.when}>{p.start_time.slice(0, 5)} · {dur(Number(p.minutes ?? 45))}</span>
              </Link>
            ))}
          </div>
        )}

        <div className={c.chat}>
          <div className={c.chatHead}>
            <span className={c.lbl}>Chat</span>
            <button className={c.chatOpen} onClick={() => { if (conv) openChat(conv); uiStore.setChat({ open: true }); }} title="Open this conversation in the floating chatbox">Open as chatbox ↗</button>
          </div>
          <div className={c.thread} ref={thread}>
            {!shown.length && !liveText && <div className={c.empty} style={{ margin: "auto 0" }}>Ask Apollo anything. The conversation stays here.</div>}
            {shown.map((m) => m.role === "user"
              ? <div key={m.id} className={c.um}>{m.content}</div>
              : <div key={m.id} className={c.am}><RichText text={m.content} /></div>)}
            {liveText && (
              <div className={c.am} data-tone={liveText.tone}>
                {liveText.text ? <RichText text={liveText.text} /> : null}{liveText.pending && <span className={c.caret} />}
              </div>
            )}
          </div>
          {away && <button className={c.jump} onClick={jump}>↓ Latest</button>}
          <div className={c.chips}>{chips.map((t) => <button key={t} className={c.chip} onClick={() => send(t)}>{t}</button>)}</div>
          <label className={c.ask}>
            <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Message Apollo</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") send(q); }} placeholder="Message Apollo" />
            <button className={`${c.btn} ${c.primary}`} style={{ height: 28, padding: "0 10px" }} onClick={() => send(q)} disabled={!q.trim()} aria-label="Send">↵</button>
          </label>
        </div>
      </div>
    </section>
  );
}

// back-to-back blocks of the same thing (Reading 21:30–22:40 then 22:40–23:00) draw as one here; the timetable page keeps them separate so each stays editable
const joinRuns = (busy: A[]): A[] => [...busy].sort((p, q) => mins(p.start) - mins(q.start)).reduce((acc: A[], x) => {
  const prev = acc[acc.length - 1];
  if (prev && prev.table && prev.table === x.table && (prev.subject ?? prev.why) === (x.subject ?? x.why) && prev.end === x.start && mins(x.end) > mins(x.start)) acc[acc.length - 1] = { ...prev, end: x.end, parts: [...(prev.parts ?? [prev]), x] };
  else acc.push(x);
  return acc;
}, []);

function Week({ d, today, now }: { d: A; today: string; now: number }) {
  const from: string = d.week?.from ?? today;
  const days = Array.from({ length: 7 }, (_, i) => addD(from, i));
  const sessOf = (dd: string): A[] => (d.week?.sessions ?? []).filter((p: A) => String(p.date).slice(0, 10) === dd && p.start_time);
  // fit the hours to what's on this week (never tighter than 08–22)
  const all = days.flatMap((dd) => [...(d.week?.busy?.[dd] ?? []).map((x: A) => [mins(x.start), mins(x.end) <= mins(x.start) ? 24 * 60 : mins(x.end)]), ...sessOf(dd).map((p) => [mins(p.start_time), mins(p.start_time) + Number(p.minutes ?? 45)])]);
  const lo = Math.max(H0, Math.min(8, ...all.map((x) => Math.floor(x[0] / 60))));
  const hi = Math.min(H1, Math.max(22, ...all.map((x) => Math.ceil(x[1] / 60))));
  const PX = 38, H = (hi - lo) * PX, hours = Array.from({ length: hi - lo - 1 }, (_, i) => lo + 1 + i);
  const todayIdx = days.indexOf(today);
  const scroller = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<{ l: A; dd: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const el = scroller.current, col = el?.querySelector<HTMLElement>("[data-today]");
    if (el && col && el.scrollWidth > el.clientWidth) el.scrollLeft = Math.max(0, col.offsetLeft - 48);
  }, [today]);
  const legend: [string, React.CSSProperties][] = [["Maths", { background: "var(--subj-maths)" }], ["Further Maths", { background: "var(--subj-fm)" }], ["Physics", { background: "var(--subj-physics)" }], ["Economics", { background: "var(--subj-econ)" }], ["Test", { background: "var(--subj-test)" }], ["School", { background: "var(--surface-2)", backgroundImage: HATCH, border: "1px solid var(--border-2, var(--border))" }], ["Proposed", { border: "1px dashed var(--text-dim)" }]];
  return (
    <section className={`${c.card} ${c.s8}`} style={{ animationDelay: ".1s" }}>
      <div className={c.ch}>
        <h2 className={c.h2}><Link href="/s/school/timetable" className={c.hlink}>This week</Link></h2>
        <span className={c.sub}>{dayName(from, { day: "numeric", month: "short" })} – {dayName(days[6], { day: "numeric", month: "short" })}</span>
        <Link href="/s/school/timetable" className={c.chip}>Edit</Link>
        <div className={c.legend}>{legend.map(([n, st]) => <span key={n} className={c.lg}><i style={st} />{n}</span>)}</div>
      </div>
      <div className={c.weekScroll} ref={scroller}>
        <div className={c.week} style={{ gridTemplateColumns: `46px repeat(7, minmax(96px, 1fr))` }}>
          <span />
          {days.map((dd, i) => {
            const ss = sessOf(dd).filter((p) => p.status !== "missed" && p.status !== "proposed");
            const mm = ss.reduce((a, p) => a + Number(p.minutes ?? 0), 0);
            const exam = (d.week?.busy?.[dd] ?? []).some((x: A) => x.kind === "exam");
            const isT = dd === today;
            return (
              <div key={dd} className={c.dh} style={{ opacity: todayIdx >= 0 && i < todayIdx ? 0.6 : 1 }}>
                <span className={c.dn}>{DAYS[i]}</span><span className={`${c.dd} ${isT ? c.ddToday : ""}`}>{Number(dd.slice(8))}</span>
                {exam && <span className={c.badge}>Test</span>}
                <span className={c.dl}>{mm ? dur(mm) : ""}</span>
              </div>
            );
          })}
          {(d.week?.todos ?? []).length > 0 && <><span /><div style={{ gridColumn: "2 / -1" }}><TodoLane days={days} todos={d.week.todos} /></div></>}
          <div className={c.hours} style={{ height: H }}>
            {hours.map((h) => <span key={h} className={c.hl} style={{ top: (h - lo) * PX }}>{String(h).padStart(2, "0")}:00</span>)}
          </div>
          {days.map((dd, i) => {
            const laid = layoutDay(joinRuns(d.week.busy?.[dd] ?? []), sessOf(dd), (p: A) => Number(p.minutes ?? 45));
            const isT = dd === today, past = todayIdx >= 0 && i < todayIdx;
            const nowY = ((now - lo * 60) / 60) * PX;
            return (
              <div key={dd} data-today={isT || undefined} className={`${c.col} ${isT ? c.colToday : ""} ${past ? c.colPast : ""}`} style={{ height: H, backgroundImage: `repeating-linear-gradient(180deg, var(--border) 0 1px, transparent 1px ${PX}px)` }}>
                {isT && nowY > 0 && <div className={c.past} style={{ height: Math.min(H, nowY) }} />}
                {laid.filter((l: A) => l.b > lo * 60 && l.a < hi * 60).map((l: A, k: number) => {
                  const s = look(l), a = Math.max(l.a, lo * 60), top = ((a - lo * 60) / 60) * PX, h = Math.max(12, ((Math.min(l.b, hi * 60) - a) / 60) * PX - 2), tiny = h < 30;
                  const live = isT && l.kind === "sess" && l.a <= now && now < l.b;
                  return (
                    <button type="button" key={k} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setSel(sel?.l === l ? null : { l, dd, x: r.right, y: r.top }); }} aria-expanded={sel?.l === l} className={`${c.ev} ${tiny ? c.evTiny : ""}`} title={`${s.label} · ${hm(l.a)}–${hm(l.b)}`}
                      style={{ top, height: h, left: `calc(${(l.col / l.ncol) * 100}% + 3px)`, width: `calc(${100 / l.ncol}% - 6px)`, zIndex: live ? 4 : l.kind === "sess" ? 2 : 1, animationDelay: `${0.12 + i * 0.04 + k * 0.015}s`, ...s.style, ...(live ? { boxShadow: `0 0 0 1.5px ${subjCol(l.it.subject)}` } : {}) }}>
                      {isT && l.a < now && now < l.b && <span className={c.evGone} style={{ height: Math.min(h, ((now - a) / 60) * PX) }} />}
                      <span className={c.evT} style={{ ...((h < 22 && s.style.background === "transparent") || h < 14 ? { visibility: "hidden" as const } : {}), ...(tiny ? { lineHeight: `${h - 2}px` } : {}) }}>{s.label}{tiny && h >= 18 && <span style={{ opacity: 0.6, fontWeight: 400 }}> {hm(l.a)}</span>}{live && <span style={{ opacity: 0.7, fontWeight: 400 }}> · now</span>}</span>
                      {h >= 32 && <span className={c.evM}>{hm(l.a)} – {hm(l.b)}{s.meta ? ` · ${s.meta}` : ""}</span>}
                    </button>
                  );
                })}
                {isT && now >= lo * 60 && now <= hi * 60 && <><div className={c.now} style={{ top: nowY }} /><div className={c.nowDot} style={{ top: nowY }} /></>}
              </div>
            );
          })}
        </div>
      </div>
      {sel && <BlockInfo sel={sel} sessions={sessOf(sel.dd)} busy={d.week?.busy?.[sel.dd] ?? []} onClose={() => setSel(null)} />}
    </section>
  );
}

function Study({ d }: { d: A }) {
  const s: A[] = d.study30 ?? [];
  const [hov, setHov] = useState<number | null>(null);
  // subjects, biggest first
  const tot: Record<string, number> = {};
  for (const x of s) for (const [k, v] of Object.entries(x.subjects ?? {})) tot[k] = (tot[k] ?? 0) + Number(v);
  const subs = Object.keys(tot).sort((a, b) => tot[b] - tot[a]);
  const total = s.reduce((a, x) => a + x.minutes, 0);
  const W = 560, CH = 150, max = Math.max(60, ...s.map((x) => Math.max(x.minutes, x.planned))) * 1.1;
  const bw = W / Math.max(1, s.length);
  const Y = (v: number) => CH - (v / max) * CH;
  const grid = [0.33, 0.66, 1].map((f) => Math.round((max * f) / 30) * 30).filter((v) => v > 0);
  const totalShown = useCountUp(total);
  const avg7 = s.slice(-7).reduce((a, x) => a + x.minutes, 0) / 7;
  const hit = s.filter((x) => x.planned && x.minutes >= x.planned * 0.9).length, planned = s.filter((x) => x.planned).length;
  return (
    <section className={`${c.card} ${c.s4}`} style={{ animationDelay: ".14s" }}>
      <div className={c.ch}><h2 className={c.h2}><Link href="/s/school" className={c.hlink}>Study time</Link></h2><span className={c.sub}>Last 30 days · ticks show what you planned</span></div>
      <div style={{ padding: "14px 16px 16px" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 16, flexWrap: "wrap" }}>
          <span className={c.kv}>{dur(totalShown)}</span>
          <span className={c.sub}>7-day avg <b style={{ color: "var(--text)", fontWeight: 500 }}>{dur(avg7)}</b></span>
          <span className={c.sub}>On plan <b style={{ color: "var(--text)", fontWeight: 500 }}>{planned ? `${hit}/${planned} days` : "–"}</b></span>
        </div>
        {subs.length > 0 && (
          <>
            <div className={c.split}>{subs.map((k) => <span key={k} style={{ flex: tot[k], background: subjCol(k) }} />)}</div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 12 }}>{subs.slice(0, 5).map((k) => <span key={k} className={c.lg}><i style={{ background: subjCol(k) }} />{k}<b>{Math.round((tot[k] / total) * 100)}%</b></span>)}</div>
          </>
        )}
        {s.length ? (
          <div className={c.chart} onPointerLeave={() => setHov(null)}>
            <svg width="100%" height={CH} viewBox={`0 0 ${W} ${CH}`} preserveAspectRatio="none" role="img" aria-label={`Study minutes per day over 30 days, ${dur(total)} in total`}>
              {grid.map((v) => <line key={v} x1="0" x2={W} y1={Y(v)} y2={Y(v)} stroke="var(--border)" vectorEffect="non-scaling-stroke" />)}
              {s.map((x, i) => {
                let y = CH;
                const segs = subs.length ? subs.filter((k) => x.subjects?.[k]).map((k) => { const h = (x.subjects[k] / max) * CH; y -= h; return <rect key={k} x={i * bw + 2} y={y} width={Math.max(1, bw - 4)} height={Math.max(0, h - 1)} rx="1.5" fill={subjCol(k)} />; })
                  : [<rect key="t" x={i * bw + 2} y={Y(x.minutes)} width={Math.max(1, bw - 4)} height={CH - Y(x.minutes)} rx="1.5" fill="var(--text-dim)" />];
                return (
                  <g key={x.date} className={c.bar} style={{ animationDelay: `${0.2 + i * 0.015}s`, opacity: hov == null || hov === i ? 1 : 0.45, transition: "opacity .15s" }} onPointerEnter={() => setHov(i)}>
                    <rect x={i * bw} y="0" width={bw} height={CH} fill="transparent" />
                    {segs}
                    {x.planned > 0 && <line x1={i * bw + 1} x2={(i + 1) * bw - 1} y1={Y(x.planned)} y2={Y(x.planned)} stroke="var(--text)" strokeWidth="1.5" opacity="0.55" vectorEffect="non-scaling-stroke" />}
                  </g>
                );
              })}
            </svg>
            {grid.map((v) => <span key={v} className={c.yl} style={{ top: Y(v) }}>{v >= 60 ? `${Math.round((v / 60) * 10) / 10}h` : `${v}m`}</span>)}
            {hov != null && s[hov] && (
              <div className={c.tip} style={{ left: `calc(26px + ${Math.min(82, Math.max(14, ((hov + 0.5) / s.length) * 100))}% * (1 - 26 / 100))` }}>
                <span className={c.lbl}>{dayName(s[hov].date, { weekday: "short", day: "numeric", month: "short" })}</span>
                <b>{dur(s[hov].minutes)}</b>
                <span style={{ color: s[hov].planned && s[hov].minutes >= s[hov].planned * 0.9 ? "var(--good)" : "var(--text-dim)" }}>{s[hov].planned ? `of ${dur(s[hov].planned)} planned` : "nothing planned"}</span>
                {Object.entries(s[hov].subjects ?? {}).map(([k, v]) => <span key={k} className={c.lg}><i style={{ background: subjCol(k) }} />{k} {dur(Number(v))}</span>)}
              </div>
            )}
          </div>
        ) : <div className={c.empty}>No study logged yet.</div>}
        <div className={c.xl}>{s.length ? [0, 7, 14, 21].map((i) => <span key={i}>{dayName(s[i].date, { day: "numeric", month: "short" })}</span>) : null}<span>Today</span></div>
      </div>
    </section>
  );
}

function Mastery({ d }: { d: A }) {
  const rows: A[] = d.mastery?.rows ?? [];
  const col = subjCol(d.mastery?.subject);
  const cell = (v: number | null) => v == null ? "var(--surface-3, var(--surface-2))" : v <= 1 ? tint("var(--subj-test)", 75) : v === 2 ? tint("var(--subj-test)", 40) : tint(col, v === 3 ? 45 : v === 4 ? 75 : 100);
  return (
    <section className={`${c.card} ${c.s4}`} style={{ animationDelay: ".18s", display: "flex", flexDirection: "column" }}>
      <div className={c.ch}><h2 className={c.h2}><Link href={d.mastery?.subject ? `/s/school/spec?subject=${encodeURIComponent(d.mastery.subject)}` : "/s/school/spec"} className={c.hlink}>Mastery</Link></h2><span className={c.sub}><span className={c.dot} style={{ background: col, marginRight: 6 }} />{d.mastery?.subject ?? "—"}</span><span className={c.sub} style={{ marginLeft: "auto" }}>confidence per spec point</span></div>
      <div style={{ padding: "8px 16px 12px", display: "flex", flexDirection: "column", flex: 1 }}>
        {rows.length ? rows.map((r, ri) => {
          const weak = r.avg != null && r.avg < 50;
          return (
            <Link key={r.code} href={`/s/school/spec?subject=${encodeURIComponent(d.mastery.subject)}&code=${encodeURIComponent(r.code)}`} className={c.mr} title={`${r.code} ${r.name}${r.reached ? "" : " · not reached in class yet"}`}>
              <span className={c.mc}>{r.code}</span>
              <span className={c.mn} style={{ color: r.reached ? undefined : "var(--text-faint, var(--text-dim))" }}>{r.name}</span>
              <span className={c.cells}>{r.cells.map((v: number | null, i: number) => <i key={i} style={{ background: cell(v), animationDelay: `${0.25 + ri * 0.04 + i * 0.012}s` }} />)}</span>
              <span className={c.mp} style={{ color: weak ? "var(--subj-test)" : undefined }}>{r.avg == null ? "–" : `${r.avg}%`}</span>
            </Link>
          );
        }) : <div className={c.empty} style={{ padding: "12px 0" }}>Rate your spec points to see mastery here.</div>}
        {rows.length > 0 && (
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: "auto", paddingTop: 10 }}>
            <span className={c.lg}><i style={{ background: cell(1) }} />Weak</span><span className={c.lg}><i style={{ background: cell(3) }} />Okay</span><span className={c.lg}><i style={{ background: cell(5) }} />Secure</span><span className={c.lg}><i style={{ background: cell(null) }} />Not rated</span>
          </div>
        )}
      </div>
    </section>
  );
}

function spark(vals: number[]) {
  if (vals.length < 2) return "";
  const max = Math.max(...vals, 1), min = Math.min(...vals, 0);
  return vals.map((v, i) => `${i ? "L" : "M"}${((i / (vals.length - 1)) * 100).toFixed(1)} ${(24 - ((v - min) / (max - min || 1)) * 20).toFixed(1)}`).join(" ");
}
function Spark({ vals }: { vals: number[] }) {
  return <svg className={c.spark} width="100%" height="26" viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true"><path d={spark(vals)} fill="none" stroke="var(--text)" strokeOpacity="0.75" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg>;
}
const ICONS: Record<string, React.ReactNode> = {
  week: <path d="M4 19V9m5 10V5m5 14v-7m5 7V8" />,
  hw: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 9h6M9 13h6M9 17h3" /></>,
  sleep: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />,
  test: <><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9 2h6" /></>,
};
function Kpis({ d }: { d: A }) {
  const s: A[] = d.study30 ?? [];
  const wk = d.thisWeek ?? 0, lw = d.lastWeek ?? 0;
  const delta = lw ? Math.round(((wk - lw) / lw) * 100) : null;
  const hw: A[] = d.homework ?? [];
  const soon = hw.filter((h) => h.due && h.due <= addD(d.today, 2)).length;
  const t = d.tests?.[0];
  const hwDays = Array.from({ length: 7 }, (_, i) => hw.filter((h) => h.due === addD(d.today, i)).length);
  const hwMax = Math.max(1, ...hwDays);
  const wkShown = useCountUp(wk), hwShown = useCountUp(hw.length, 600), sleepShown = useCountUp(Number(d.sleepAvg ?? 0) * 60);
  const HREF: Record<string, string> = { week: "/s/school", hw: "/s/school/homework", sleep: "/s/nutrition/sleep", test: "/s/school/tests" };
  const items: { key: string; label: string; value: string; sub: React.ReactNode; viz: React.ReactNode }[] = [
    { key: "week", label: "This week", value: dur(wkShown), sub: delta == null ? "so far" : <><span style={{ color: delta >= 0 ? "var(--good)" : "var(--warn, #e5a03b)" }}>{delta >= 0 ? "↑" : "↓"} {Math.abs(delta)}%</span> vs last week</>, viz: <Spark vals={s.slice(-7).map((x) => x.minutes)} /> },
    { key: "hw", label: "Homework", value: String(Math.round(hwShown)), sub: soon ? <span style={{ color: "var(--subj-test)" }}>{soon} due within 2 days</span> : "nothing urgent",
      viz: <div className={c.bars} aria-hidden="true">{hwDays.map((n, i) => <i key={i} title={`${dayName(addD(d.today, i))}: ${n} due`} style={{ height: `${n ? 25 + (n / hwMax) * 75 : 10}%`, background: n ? (i <= 1 ? "var(--subj-test)" : "var(--text-dim)") : "var(--surface-3, var(--surface-2))", animationDelay: `${0.35 + i * 0.04}s` }} />)}</div> },
    { key: "sleep", label: "Sleep", value: d.sleepAvg ? dur(sleepShown) : "–", sub: d.sleepAvg ? (d.sleepAvg >= 8 ? "on target" : <><span style={{ color: "var(--warn, #e5a03b)" }}>{dur((8 - d.sleepAvg) * 60)}</span> under 8h</>) : "no logs yet", viz: <Spark vals={d.sleep7 ?? []} /> },
    { key: "test", label: "Next test", value: t ? (t.days === 0 ? "Today" : t.days === 1 ? "Tomorrow" : `${t.days} days`) : "–", sub: t ? t.title : "none booked",
      viz: t ? <div className={c.ticks} aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ background: i < 14 - Math.min(14, t.days) ? "var(--subj-test)" : "var(--surface-3, var(--surface-2))", animationDelay: `${0.35 + i * 0.025}s` }} />)}</div> : null },
  ];
  return (
    <section className={`${c.s3} ${c.kpis}`}>
      {items.map((k, i) => (
        <Link key={k.key} href={HREF[k.key]} className={`${c.card} ${c.kpi} ${c.kpiLink}`} style={{ animationDelay: `${0.22 + i * 0.05}s` }} title={`Open ${k.label.toLowerCase()}`}>
          <span className={c.kl}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[k.key]}</svg>{k.label}</span>
          <span className={c.kval}>{k.value}</span>
          <span className={c.ks}>{k.sub}</span>
          <div style={{ marginTop: "auto" }}>{k.viz}</div>
          <span className={c.kgo} aria-hidden="true">→</span>
        </Link>
      ))}
    </section>
  );
}

/** What's in a timetable block: its details, what sits inside it (homework in a Schoolwork slot, the parts of a merged block), and what you can do. */
function BlockInfo({ sel, sessions, busy, onClose }: { sel: { l: A; dd: string; x: number; y: number }; sessions: A[]; busy: A[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    let left = sel.x + 8; if (left + w > vw - 12) left = Math.max(12, sel.x - w - 8 - 90);
    setPos({ left, top: Math.max(12, Math.min(vh - h - 12, sel.y - 8)) });
  }, [sel]);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement)?.closest?.("[aria-expanded=\"true\"]")) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const scroll = () => onClose();
    window.addEventListener("pointerdown", down); window.addEventListener("keydown", key); window.addEventListener("scroll", scroll, { passive: true });
    return () => { window.removeEventListener("pointerdown", down); window.removeEventListener("keydown", key); window.removeEventListener("scroll", scroll); };
  }, [onClose]);
  const { l, dd } = sel, it = l.it, s = look(l);
  const isSess = l.kind === "sess";
  const a0 = isSess ? l.a : mins(it.start), b0 = isSess ? l.b : (mins(it.end) <= mins(it.start) ? 24 * 60 : mins(it.end));
  const col = isSess ? subjCol(it.subject) : it.table === "events" ? (it.kind === "exam" ? "var(--subj-test)" : "var(--warn, #e5a03b)") : subjCol(it.subject, it.room);
  const title = isSess ? `${it.subject ? `${it.subject} · ` : ""}${it.topic ?? "Revision"}` : s.label;
  // what's inside: sessions and other blocks that fall within this one, or the pieces it was merged from
  const inside: { a: number; b: number; label: string; col: string; note?: string }[] = isSess ? [] : [
    ...(it.parts ?? []).map((x: A) => ({ a: mins(x.start), b: mins(x.end), label: String(x.why ?? x.subject ?? ""), col, note: x.room ?? undefined })),
    ...sessions.filter((p) => { const a = mins(p.start_time); return a >= a0 && a < b0; }).map((p) => ({ a: mins(p.start_time), b: mins(p.start_time) + Number(p.minutes ?? 45), label: `${p.subject ? `${p.subject} · ` : ""}${p.topic ?? "Revision"}`, col: subjCol(p.subject), note: p.status === "done" ? "done" : p.status === "proposed" ? "proposed" : isHw(p) ? "homework" : p.method ?? undefined })),
    ...busy.filter((x) => x !== it && !(it.parts ?? []).includes(x) && x.start && mins(x.start) >= a0 && mins(x.start) < b0 && mins(x.start) !== a0).map((x) => ({ a: mins(x.start), b: mins(x.end), label: String(x.why ?? x.subject ?? ""), col: x.table === "events" ? "var(--warn, #e5a03b)" : subjCol(x.subject, x.room), note: x.room ?? x.kind ?? undefined })),
  ].sort((p, q) => p.a - q.a);
  const total = b0 - a0, used = (it.parts ?? []).length ? 0 : inside.reduce((acc, x) => acc + Math.max(0, Math.min(x.b, b0) - x.a), 0);
  const mark = async (status: string) => {
    setSaving(true);
    await fetch("/api/revision", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "update", id: it.id, status }) }).catch(() => null);
    setSaving(false); onClose(); window.dispatchEvent(new Event("noesis:command-refresh"));
  };
  return createPortal(
    <div ref={ref} className={`${c.vars} ${c.pop}`} role="dialog" aria-label={title} style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden", left: 0, top: 0 }}>
      <div className={c.popHead}>
        <span className={c.popBar} style={{ background: col }} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className={c.popTitle}>{title}</div>
          <div className={c.popSub}>{dayName(dd, { weekday: "long", day: "numeric", month: "short" })} · {hm(a0)}–{hm(b0)} · {dur(total)}</div>
        </div>
        <button className={c.popX} onClick={onClose} aria-label="Close">✕</button>
      </div>
      <div className={c.popKv}>
        {isSess && <><span>Status</span><b>{it.status === "proposed" ? "Proposed by Apollo" : it.status ?? "planned"}</b></>}
        {isSess && it.method && <><span>Method</span><b>{it.method}</b></>}
        {isSess && it.spec_code && <><span>Spec</span><b>{it.spec_code}</b></>}
        {!isSess && it.table && <><span>Type</span><b>{it.table === "events" ? (it.kind === "exam" ? "Test" : it.kind && it.kind !== "other" ? it.kind : "Event") : CONTAINER_RE.test(`${it.subject ?? ""} ${it.room ?? ""}`) ? "Time slot" : SUBJ.slice(0, 4).some(([re]) => re.test(String(it.subject ?? it.why ?? ""))) ? "Lesson" : "Routine"}</b></>}
        {!isSess && it.room && <><span>Room</span><b>{it.room}</b></>}
        {!isSess && it.location && <><span>Where</span><b>{it.location}</b></>}
        {!isSess && it.teacher && <><span>Teacher</span><b>{it.teacher}</b></>}
      </div>
      {(it.reason || it.notes) && <p className={c.popNote}>{String(it.reason ?? it.notes).replace(/^added by you$/, "You added it")}</p>}
      {!isSess && (
        <div className={c.popIn}>
          <div className={c.popInHd}><span>{(it.parts ?? []).length ? "Made up of" : "Inside this block"}</span>{inside.length > 0 && !(it.parts ?? []).length && <span>{dur(used)} of {dur(total)} booked</span>}</div>
          {inside.length ? inside.map((x, i) => (
            <div key={i} className={c.popRow}>
              <span className={c.popT}>{hm(x.a)}</span>
              <i style={{ background: x.col }} />
              <span className={c.popL}>{x.label}{x.note && <small> · {x.note}</small>}</span>
              <span className={c.popD}>{dur(Math.max(0, x.b - x.a))}</span>
            </div>
          )) : <div className={c.popEmpty}>Nothing booked inside it{CONTAINER_RE.test(`${it.subject ?? ""} ${it.room ?? ""}`) ? ": it's free for homework or revision" : ""}.</div>}
        </div>
      )}
      <div className={c.popAct}>
        {isSess && it.status !== "done" && it.status !== "proposed" && <Link className={`${c.btn} ${c.primary}`} href={links(it).questions}>Practice questions</Link>}
        {isSess && it.status !== "done" && it.status !== "proposed" && <Link className={c.btn} href={links(it).tutor}>Tutor</Link>}
        {isSess && it.status === "planned" && <button className={`${c.btn} ${c.ghost}`} disabled={saving} onClick={() => void mark("done")}>Mark done</button>}
        <Link className={`${c.btn} ${c.ghost}`} href={`/s/school/timetable?date=${dd}`}>Open in timetable</Link>
      </div>
    </div>,
    document.body,
  );
}
