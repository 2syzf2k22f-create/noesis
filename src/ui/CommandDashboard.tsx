"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApollo } from "@/shell/apollo";
import { colourOf, layoutDay, links } from "./RevisionTimetable";
import c from "./command.module.css";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;

const H0 = 7, H1 = 24;
const mins = (t: string) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
const hm = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, "0")}:${String(Math.round(n % 60)).padStart(2, "0")}`;
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${Math.round(m % 60)}m` : ""}` : `${Math.round(m)}m`);
const addD = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const ukNow = () => { const s = new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", second: "2-digit" }); const [h, m, x] = s.split(":").map(Number); return h * 60 + m + x / 60; };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const CONTAINER = /school ?work|homework|free time|^study/i;
const isHw = (p: A) => /homework/i.test(`${p.method ?? ""} ${p.kind ?? ""} ${p.source ?? ""}`) || !!p.homework_id;

/** Look of one calendar block. */
function look(l: A): { bg: string; border: string; fg: string; shadow?: string; label: string } {
  const it = l.it;
  if (l.kind === "sess") {
    const label = `${it.subject ? `${it.subject.replace("Further Maths", "FM")} · ` : ""}${it.topic ?? "Revision"}`;
    if (it.status === "proposed") return { bg: "rgba(139,92,246,0.12)", border: "1px dashed #a78bfa", fg: "#c4b5fd", shadow: "0 0 18px rgba(139,92,246,0.35)", label };
    if (it.status === "done") return { bg: "rgba(139,92,246,0.25)", border: "1px solid rgba(139,92,246,0.3)", fg: "#c4b5fd", label: `✓ ${label}` };
    if (it.status === "missed") return { bg: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", fg: "#71717a", label };
    if (isHw(it)) return { bg: "rgba(34,211,238,0.18)", border: "1px solid rgba(34,211,238,0.45)", fg: "#a5f3fc", label };
    return { bg: "rgba(139,92,246,0.85)", border: "1px solid rgba(196,181,253,0.4)", fg: "#fff", shadow: "0 6px 16px -6px rgba(139,92,246,0.8)", label };
  }
  const label = String(it.why ?? it.subject ?? "");
  if (it.table === "events") {
    if (it.kind === "exam") return { bg: "#fb923c", border: "1px solid #fdba74", fg: "#1c0f05", shadow: "0 6px 18px -6px rgba(251,146,60,0.9)", label };
    return { bg: "rgba(250,204,21,0.14)", border: "1px solid rgba(250,204,21,0.4)", fg: "#fde68a", label };
  }
  if (it.table === "timetable" && (CONTAINER.test(`${it.subject ?? ""} ${it.room ?? ""}`) || it.free)) return { bg: "transparent", border: "1px dashed rgba(255,255,255,0.16)", fg: "#71717a", label };
  if (it.table === "timetable") return { bg: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.06)", fg: "#a1a1aa", label };
  if (/gym|workout|run|football|swim/i.test(label)) return { bg: "rgba(245,158,11,0.18)", border: "1px solid rgba(245,158,11,0.45)", fg: "#fcd34d", label };
  return { bg: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)", fg: "#a1a1aa", label };
}

export function CommandDashboard() {
  const { changes, submit, setPaletteOpen } = useApollo();
  const [d, setD] = useState<A>(null);
  const [err, setErr] = useState(false);
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(-1); // set after mount so server and browser HTML match
  const load = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    fetch("/api/command").then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => { setD(j); setErr(false); }).catch(() => setErr(true));
  }, [changes, tick]);
  useEffect(() => { const t0 = setTimeout(() => setNow(ukNow()), 0); const t = setInterval(() => setNow(ukNow()), 1000); const r = setInterval(load, 5 * 60e3); return () => { clearTimeout(t0); clearInterval(t); clearInterval(r); }; }, [load]);

  const today: string = d?.today ?? new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const todaySess: A[] = useMemo(() => (d?.week?.sessions ?? []).filter((p: A) => String(p.date).slice(0, 10) === today && p.start_time).sort((a: A, b: A) => mins(a.start_time) - mins(b.start_time)), [d, today]);
  const current = todaySess.find((p) => p.status === "planned" && mins(p.start_time) <= now && now < mins(p.start_time) + Number(p.minutes ?? 45));
  const next = todaySess.find((p) => p.status === "planned" && mins(p.start_time) > now);
  const left = todaySess.filter((p) => p.status === "planned" && mins(p.start_time) + Number(p.minutes ?? 45) > now);

  if (now < 0) return <div className={c.root} data-ui="command" aria-busy="true" />;
  if (err && !d) return <div className={c.root}><p className={c.empty}>Couldn&apos;t load your dashboard. The database may be offline. <button className={c.btn} onClick={load}>Retry</button></p></div>;

  const dateLabel = new Date(`${today}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).toUpperCase();
  return (
    <div className={c.root} data-ui="command">
      <header className={c.top}>
        <span className={c.crumb}>Noesis</span><span style={{ color: "#3f3f46" }}>/</span><span className={c.title}>Today</span>
        {current && <span className={c.pill}><span className={`${c.dot} ${c.live}`} style={{ background: "#a78bfa" }} />In session · {Math.floor(now - mins(current.start_time))}m</span>}
        <button type="button" className={c.search} onClick={() => setPaletteOpen(true)} aria-label="Open command palette">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <span style={{ flex: 1, textAlign: "left" }}>Jump to, run, or ask Apollo…</span><span className={c.kbd}>⌘K</span>
        </button>
        <span className={c.clock}>{dateLabel} · {hm(now)}</span>
        <span className={c.pill} title={d?.relay ? "The relay is running" : "The relay is offline: PC tools and background jobs are paused"}><span className={c.dot} style={{ background: d?.relay ? "#34d399" : "#f43f5e" }} />Relay</span>
      </header>

      <div className={c.grid}>
        <Hero d={d} now={now} today={today} current={current} next={next} todaySess={todaySess} onDone={load} />
        <ApolloCard d={d} left={left} submit={submit} />
        <Study d={d} />
        <Mastery d={d} />
        <Week d={d} today={today} now={now} />
        <Kpis d={d} />
      </div>
    </div>
  );
}

function Ring({ pct, children }: { pct: number; children: React.ReactNode }) {
  const C = 2 * Math.PI * 92, ticks = Array.from({ length: 60 }, (_, i) => i);
  return (
    <figure className={c.ring} style={{ margin: 0 }}>
      <svg width="220" height="220" viewBox="0 0 220 220" aria-hidden="true">
        <defs>
          <linearGradient id="cmdRing" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#22d3ee" /><stop offset="1" stopColor="#8b5cf6" /></linearGradient>
          <filter id="cmdGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" /></filter>
        </defs>
        <circle cx="110" cy="110" r="92" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="13" />
        <g transform="rotate(-90 110 110)">
          {ticks.map((i) => <line key={i} x1="110" y1="4" x2="110" y2={i % 5 ? 9 : 13} stroke={i / 60 < pct ? "rgba(167,139,250,0.9)" : "rgba(255,255,255,0.12)"} strokeWidth="1.4" transform={`rotate(${i * 6} 110 110)`} />)}
          <circle cx="110" cy="110" r="92" fill="none" stroke="url(#cmdRing)" strokeWidth="13" strokeLinecap="round" strokeDasharray={`${Math.max(0.001, pct) * C} ${C}`} filter="url(#cmdGlow)" opacity="0.8" />
          <circle cx="110" cy="110" r="92" fill="none" stroke="url(#cmdRing)" strokeWidth="13" strokeLinecap="round" strokeDasharray={`${Math.max(0.001, pct) * C} ${C}`} />
        </g>
      </svg>
      <div className={c.sweep} />
      <div className={c.ringText}>{children}</div>
    </figure>
  );
}

function Hero({ d, now, today, current, next, todaySess, onDone }: { d: A; now: number; today: string; current?: A; next?: A; todaySess: A[]; onDone: () => void }) {
  const p = current ?? next;
  const start = p ? mins(p.start_time) : 0, len = p ? Number(p.minutes ?? 45) : 0;
  const test = p && (d?.tests ?? []).find((t: A) => t.subject && t.subject === p.subject && t.days <= 21);
  const mark = async (status: string) => {
    if (!p) return;
    await fetch("/api/revision", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "update", id: p.id, status, ...(status === "done" && current ? { done_minutes: Math.max(5, Math.round(now - start)) } : {}) }) }).catch(() => null);
    onDone();
  };
  // today's strip: every block between 07:00 and midnight
  const strip = useMemo(() => {
    const busy = (d?.week?.busy?.[today] ?? []).filter((x: A) => x.table);
    return [...busy.map((x: A) => ({ a: mins(x.start), b: mins(x.end), col: x.table === "events" ? "#fb923c" : CONTAINER.test(`${x.subject ?? ""} ${x.room ?? ""}`) ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.18)" })),
      ...todaySess.map((s) => ({ a: mins(s.start_time), b: mins(s.start_time) + Number(s.minutes ?? 45), col: s.status === "done" ? "#6d4fe8" : isHw(s) ? "#22d3ee" : "#a78bfa" }))]
      .filter((x) => x.b > H0 * 60).sort((x, y) => x.a - y.a);
  }, [d, today, todaySess]);

  let pct = 0, big = "—", sub = "", label = "Today";
  if (current) { pct = Math.min(1, (now - start) / len); const r = Math.max(0, start + len - now); big = `${String(Math.floor(r)).padStart(2, "0")}:${String(Math.floor((r % 1) * 60)).padStart(2, "0")}`; sub = `${Math.round(pct * 100)}% · ends ${hm(start + len)}`; label = "Remaining"; }
  else if (next) { const r = start - now; pct = Math.max(0, 1 - r / 120); big = r >= 60 ? `${Math.floor(r / 60)}h ${String(Math.floor(r % 60)).padStart(2, "0")}` : `${String(Math.floor(r)).padStart(2, "0")}:${String(Math.floor((r % 1) * 60)).padStart(2, "0")}`; sub = `starts ${next.start_time}`; label = "Starts in"; }
  else { pct = Math.min(1, Math.max(0, (now - H0 * 60) / ((H1 - H0) * 60))); big = `${Math.round(pct * 100)}%`; sub = "of the day gone"; }

  return (
    <section className={`${c.card} ${c.s8} ${c.hero}`}>
      <div className={c.heroGlow} />
      <Ring pct={pct}><span className={c.lbl}>{label}</span><span className={c.big}>{big}</span><span style={{ fontSize: 12, color: "#a78bfa" }}>{sub}</span></Ring>
      <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0, position: "relative", width: "100%" }}>
        {p ? (
          <>
            <div className={c.tags}>
              {p.subject && <span className={`${c.tag} ${c.tagV}`}>{p.subject}</span>}
              {p.spec_code && <span className={c.tag}>Spec {p.spec_code}</span>}
              <span className={c.tag}>{p.method ?? "revise"} · {dur(len)}</span>
              {test && <span className={`${c.tag} ${c.tagO}`}>{test.title} in {test.days === 0 ? "today" : `${test.days} day${test.days === 1 ? "" : "s"}`}</span>}
            </div>
            <h1 className={c.heroTitle}>{p.topic ?? "Revision"}</h1>
            {p.reason && <div className={c.sub} style={{ fontSize: 12.5 }}>Why now: {String(p.reason).replace(/^added by you$/, "you added it")}</div>}
          </>
        ) : (
          <>
            <div className={c.tags}><span className={c.tag}>Nothing booked right now</span></div>
            <h1 className={c.heroTitle}>{todaySess.some((s) => s.status === "planned") ? "Up later today" : "Your day is clear"}</h1>
            <div className={c.sub}>Ask Apollo to plan something, or add an event on the timetable.</div>
          </>
        )}
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}><span className={c.lbl}>Today · 07:00 – 24:00</span><span className={`${c.mono}`} style={{ fontSize: 11, color: "#8a8a95" }}>{dur(todaySess.filter((s) => s.status === "done").reduce((a, s) => a + Number(s.done_minutes ?? s.minutes ?? 0), 0))} done · {dur(todaySess.filter((s) => s.status === "planned").reduce((a, s) => a + Number(s.minutes ?? 0), 0))} to go</span></div>
          <div style={{ position: "relative", height: 10, borderRadius: 4, background: "rgba(255,255,255,0.04)" }}>
            {strip.map((x, i) => <span key={i} style={{ position: "absolute", top: 0, bottom: 0, borderRadius: 3, left: `${((Math.max(x.a, H0 * 60) - H0 * 60) / ((H1 - H0) * 60)) * 100}%`, width: `${(Math.max(4, x.b - Math.max(x.a, H0 * 60)) / ((H1 - H0) * 60)) * 100}%`, background: x.col }} />)}
            <span style={{ position: "absolute", top: -4, bottom: -4, width: 2, borderRadius: 1, background: "#fff", boxShadow: "0 0 8px #fff", left: `${Math.min(100, Math.max(0, (now - H0 * 60) / ((H1 - H0) * 60)) * 100)}%` }} />
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {p && <Link className={`${c.btn} ${c.btnLight}`} href={links(p).questions}>Practice questions</Link>}
          {p && <Link className={c.btn} href={links(p).tutor}>Learn with tutor</Link>}
          {p && <Link className={c.btn} href={links(p).notes}>Notes</Link>}
          {current && <button className={c.btn} onClick={() => mark("done")}>Mark done</button>}
          {!p && <Link className={c.btn} href="/s/school/timetable">Open timetable</Link>}
        </div>
      </div>
    </section>
  );
}

function ApolloCard({ d, left, submit }: { d: A; left: A[]; submit: (t: string) => void }) {
  const [q, setQ] = useState("");
  const hw: A[] = d?.homework ?? [];
  const tests: A[] = d?.tests ?? [];
  const weakest = (d?.mastery?.rows ?? []).filter((r: A) => r.avg != null).sort((a: A, b: A) => a.avg - b.avg)[0];
  const radar: { text: string; when: string; col: string; href: string }[] = [];
  for (const h of hw.filter((x) => x.due && x.due <= addD(d.today, 3) && !x.booked).slice(0, 2)) radar.push({ text: `${h.title} isn't booked yet`, when: h.due === d.today ? "due today" : `due ${DAYS[(new Date(`${h.due}T12:00:00Z`).getUTCDay() + 6) % 7]}`, col: "#fb923c", href: "/s/school/homework" });
  for (const t of tests.filter((x) => x.days <= 14).slice(0, 2)) radar.push({ text: t.title, when: t.days === 0 ? "today" : `${t.days} day${t.days === 1 ? "" : "s"}`, col: "#22d3ee", href: "/s/school/tests" });
  if (d && d.form.total && !d.form.submitted) radar.push({ text: `Daily form: ${d.form.total - d.form.done} section${d.form.total - d.form.done === 1 ? "" : "s"} left${d.form.carried ? ` (+${d.form.carried} from earlier)` : ""}`, when: "tonight", col: "#a78bfa", href: "/s/school/form" });
  if (d && !d.relay) radar.push({ text: "Relay is offline: PC jobs are paused", when: "now", col: "#f43f5e", href: "/s/settings" });
  const mleft = left.reduce((a, p) => a + Number(p.minutes ?? 0), 0);
  const chips = ["What should I do now?", "Plan my evening around my free time", weakest ? `Quiz me on ${weakest.name}` : "Quiz me on my weakest topic"];
  const send = (t: string) => { if (t.trim()) { submit(t.trim()); setQ(""); } };
  return (
    <section className={`${c.card} ${c.s4} ${c.r2} ${c.apollo}`} style={{ animationDelay: ".06s" }}>
      <div className={c.apolloHead}>
        <div className={c.mark} />
        <div style={{ display: "flex", flexDirection: "column" }}><b style={{ fontWeight: 600 }}>Apollo</b><span style={{ fontSize: 11, color: "#8a8a95" }}>Watching your timetable, homework &amp; tests</span></div>
      </div>
      <div className={c.apolloBody}>
        <p style={{ margin: 0, lineHeight: 1.6, color: "#d4d4dc" }}>
          {left.length ? <><b style={{ color: "#fff", fontWeight: 500 }}>{left.length} session{left.length === 1 ? "" : "s"}</b> left today ({dur(mleft)}).</> : <>Nothing else booked today.</>}{" "}
          {tests[0] ? <>Next test: <b style={{ color: "#fff", fontWeight: 500 }}>{tests[0].title}</b> {tests[0].days === 0 ? "today" : `in ${tests[0].days} day${tests[0].days === 1 ? "" : "s"}`}.</> : null}{" "}
          {weakest && weakest.avg < 60 ? <>Weakest in {d.mastery.subject}: <b style={{ color: "#fdba74", fontWeight: 500 }}>{weakest.name}</b> ({weakest.avg}%).</> : null}
        </p>
        {radar.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <span className={c.lbl}>On Apollo&apos;s radar</span>
            <div className={c.radar}>{radar.map((r, i) => <Fragment key={i}><span className={c.dot} style={{ background: r.col }} /><Link href={r.href}>{r.text}</Link><span className={c.mono} style={{ fontSize: 11, color: "#8a8a95" }}>{r.when}</span></Fragment>)}</div>
          </div>
        )}
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}><span className={c.lbl}>Homework</span><Link href="/s/school/homework" style={{ fontSize: 12, color: "#8a8a95" }}>All</Link></div>
          {hw.length ? hw.slice(0, 5).map((h) => (
            <div key={h.id} className={c.hwRow}>
              <span style={{ height: 26, borderRadius: 2, background: h.due && h.due <= addD(d.today, 1) ? "#fb923c" : "rgba(255,255,255,0.15)" }} />
              <div style={{ minWidth: 0 }}><div style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{h.title}</div><div style={{ fontSize: 11, color: "#8a8a95" }}>{h.subject ?? ""}{h.est ? ` · ~${dur(Number(h.est))}` : ""}{h.booked ? " · booked" : ""}</div></div>
              <span className={c.mono} style={{ fontSize: 11, color: h.due && h.due <= addD(d.today, 1) ? "#fdba74" : "#8a8a95" }}>{h.due ? (h.due === d.today ? "today" : h.due === addD(d.today, 1) ? "tomorrow" : new Date(`${h.due}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })) : "no date"}</span>
            </div>
          )) : <div className={c.empty}>No homework open.</div>}
        </div>
        {left.length > 0 && (
          <div>
            <span className={c.lbl}>Rest of today</span>
            {left.slice(0, 4).map((p) => (
              <Link key={p.id} href={links(p).questions} className={c.hwRow} style={{ textDecoration: "none", color: "inherit" }}>
                <span style={{ height: 26, borderRadius: 2, background: isHw(p) ? "#22d3ee" : "#8b5cf6" }} />
                <div style={{ minWidth: 0 }}><div style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.topic ?? "Revision"}</div><div style={{ fontSize: 11, color: "#8a8a95" }}>{p.subject ?? ""}{p.method ? ` · ${p.method}` : ""}</div></div>
                <span className={c.mono} style={{ fontSize: 11, color: "#8a8a95" }}>{p.start_time.slice(0, 5)} · {dur(Number(p.minutes ?? 45))}</span>
              </Link>
            ))}
          </div>
        )}
        <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
          <div className={c.chips}>{chips.map((t) => <button key={t} className={c.chip} onClick={() => send(t)}>{t}</button>)}</div>
          <label className={c.ask}>
            <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Message Apollo</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") send(q); }} placeholder="Message Apollo" />
            <span className={c.kbd}>↵</span>
          </label>
        </div>
      </div>
    </section>
  );
}

function Week({ d, today, now }: { d: A; today: string; now: number }) {
  const from: string = d?.week?.from ?? today;
  const days = Array.from({ length: 7 }, (_, i) => addD(from, i));
  const sessOf = (dd: string): A[] => (d?.week?.sessions ?? []).filter((p: A) => String(p.date).slice(0, 10) === dd && p.start_time);
  // fit the hours to what's actually on this week (never tighter than 08–22)
  const all = days.flatMap((dd) => [...(d?.week?.busy?.[dd] ?? []).map((x: A) => [mins(x.start), mins(x.end)]), ...sessOf(dd).map((p) => [mins(p.start_time), mins(p.start_time) + Number(p.minutes ?? 45)])]);
  const lo = Math.max(H0, Math.min(8, ...all.map((x) => Math.floor(x[0] / 60))));
  const hi = Math.min(H1, Math.max(22, ...all.map((x) => Math.ceil(x[1] / 60))));
  const PX = 46, H = (hi - lo) * PX, hours = Array.from({ length: hi - lo - 1 }, (_, i) => lo + 1 + i);
  const todayIdx = days.indexOf(today);
  const scroller = useRef<HTMLDivElement>(null);
  // on narrow screens, open the week scrolled to today
  useEffect(() => {
    const el = scroller.current, col = el?.querySelector<HTMLElement>("[data-today]");
    if (el && col && el.scrollWidth > el.clientWidth) el.scrollLeft = Math.max(0, col.offsetLeft - 40);
  }, [today, d]);
  const cols = days.map((dd) => (dd === today ? "minmax(150px, 1.55fr)" : "minmax(96px, 1fr)")).join(" ");
  return (
    <section className={`${c.card} ${c.s12}`} style={{ animationDelay: ".18s" }}>
      <div className={c.cardHead}>
        <h2 className={c.h2}>This week</h2>
        <span className={c.sub}>{new Date(`${from}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – {new Date(`${days[6]}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
        <Link href="/s/school/timetable" className={c.sub} style={{ textDecoration: "underline" }}>Edit</Link>
        <div className={c.legend}>
          <span><i style={{ background: "rgba(255,255,255,0.14)" }} />School</span><span><i style={{ background: "#8b5cf6" }} />Revision</span><span><i style={{ background: "#22d3ee" }} />Homework</span><span><i style={{ background: "#f59e0b" }} />Gym</span><span><i style={{ background: "#fb923c" }} />Test</span><span><i style={{ border: "1px dashed #71717a" }} />Free</span>
        </div>
      </div>
      <div className={c.weekScroll} ref={scroller}>
        <div className={c.week} style={{ gridTemplateColumns: `34px ${cols}` }}>
          <span />
          {days.map((dd, i) => {
            const ss = sessOf(dd).filter((p) => p.status !== "missed");
            const mm = ss.reduce((a, p) => a + Number(p.minutes ?? 0), 0), done = ss.filter((p) => p.status === "done").reduce((a, p) => a + Number(p.minutes ?? 0), 0);
            const exam = (d?.week?.busy?.[dd] ?? []).some((x: A) => x.kind === "exam");
            const isT = dd === today;
            return (
              <div key={dd} className={`${c.dayHead} ${isT ? c.dayHeadToday : ""}`} style={{ opacity: todayIdx >= 0 && i < todayIdx ? 0.55 : 1 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                  <b style={{ fontWeight: 600, fontSize: 12, color: isT ? "#fff" : "#d4d4dc" }}>{DAYS[i]}</b>
                  <span className={c.mono} style={{ fontSize: 11, color: isT ? "#c4b5fd" : "#71717a" }}>{Number(dd.slice(8))}</span>
                  {exam && <span className={c.tagMini}>TEST</span>}
                  <span className={c.mono} style={{ marginLeft: "auto", fontSize: 10, color: "#8a8a95" }}>{mm ? dur(mm) : ""}</span>
                </div>
                <div className={c.load}><span style={{ width: `${Math.min(100, (mm / 180) * 100)}%`, opacity: 0.35 }} /><span style={{ width: `${Math.min(100, (done / 180) * 100)}%` }} /></div>
              </div>
            );
          })}
          <div style={{ position: "relative", height: H }}>
            {hours.map((h) => <span key={h} className={c.mono} style={{ position: "absolute", right: 6, top: (h - lo) * PX, fontSize: 10, color: h % 2 ? "#3f3f46" : "#71717a", transform: "translateY(-50%)" }}>{String(h).padStart(2, "0")}</span>)}
          </div>
          {days.map((dd, i) => {
            const laid = d ? layoutDay(d.week.busy?.[dd] ?? [], sessOf(dd), (p: A) => Number(p.minutes ?? 45)) : [];
            const isT = dd === today, past = todayIdx >= 0 && i < todayIdx;
            const nowY = ((now - lo * 60) / 60) * PX;
            return (
              <div key={dd} data-today={isT || undefined} className={`${c.col} ${isT ? c.colToday : ""}`} style={{ height: H, backgroundImage: `repeating-linear-gradient(180deg, rgba(255,255,255,0.04) 0 1px, transparent 1px ${PX}px)`, opacity: past ? 0.6 : 1 }}>
                {isT && nowY > 0 && <div className={c.pastShade} style={{ height: Math.min(H, nowY) }} />}
                {laid.filter((l: A) => l.b > lo * 60 && l.a < hi * 60).map((l: A, k: number) => {
                  const s = look(l), a = Math.max(l.a, lo * 60), top = ((a - lo * 60) / 60) * PX, h = Math.max(16, ((Math.min(l.b, hi * 60) - a) / 60) * PX - 2);
                  const lesson = l.kind === "busy" && l.it.table === "timetable" && s.bg !== "transparent";
                  const accent = lesson ? colourOf(l.it.subject, l.it.room) : null;
                  return (
                    <Link key={k} href="/s/school/timetable" className={c.ev} title={`${s.label} · ${hm(l.a)}–${hm(l.b)}`}
                      style={{ top, height: h, left: `calc(${(l.col / l.ncol) * 100}% + 3px)`, width: `calc(${100 / l.ncol}% - 6px)`, background: accent ? `linear-gradient(90deg, ${accent}22, rgba(255,255,255,0.03))` : s.bg, border: s.border, borderLeft: accent ? `2px solid ${accent}` : s.border, color: s.fg, boxShadow: s.shadow, zIndex: l.kind === "sess" ? 2 : 1 }}>
                      <span className={c.evTitle}>{s.label}</span>
                      {h >= 30 && <span className={c.evTime}>{hm(l.a)}–{hm(l.b)}</span>}
                    </Link>
                  );
                })}
                {isT && now >= lo * 60 && now <= hi * 60 && <div className={c.now} style={{ top: nowY }}><span className={c.nowTag}>{hm(now)}</span></div>}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function Study({ d }: { d: A }) {
  const s: A[] = d?.study30 ?? [];
  const [hov, setHov] = useState<number | null>(null);
  const W = 560, Hh = 180, PADL = 28, max = Math.ceil((Math.max(60, ...s.map((x) => Math.max(x.minutes, x.planned))) * 1.15) / 30) * 30;
  const X = (i: number) => PADL + (i / Math.max(1, s.length - 1)) * (W - PADL - 6), Y = (v: number) => Hh - 6 - (v / max) * (Hh - 18);
  // smooth curve (Catmull-Rom → Bézier)
  const curve = (vals: number[]) => vals.map((v, i) => {
    if (!i) return `M${X(0)} ${Y(v)}`;
    const p0 = vals[Math.max(0, i - 2)], p1 = vals[i - 1], p3 = vals[Math.min(vals.length - 1, i + 1)];
    const c1x = X(i - 1) + (X(i) - X(Math.max(0, i - 2))) / 6, c1y = Y(p1) + (Y(v) - Y(p0)) / 6;
    const c2x = X(i) - (X(Math.min(vals.length - 1, i + 1)) - X(i - 1)) / 6, c2y = Y(v) - (Y(p3) - Y(p1)) / 6;
    return `C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${X(i).toFixed(1)} ${Y(v).toFixed(1)}`;
  }).join(" ");
  const line = curve(s.map((x) => x.minutes)), plan = curve(s.map((x) => x.planned));
  const total = s.reduce((a, x) => a + x.minutes, 0), avg7 = s.slice(-7).reduce((a, x) => a + x.minutes, 0) / 7;
  const hit = s.filter((x) => x.planned && x.minutes >= x.planned * 0.9).length, planned = s.filter((x) => x.planned).length;
  const ticks = s.length ? [0, 7, 14, 21, s.length - 1].map((i) => s[i]?.date) : [];
  const last = s.length - 1, h = hov ?? null;
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W;
    setHov(Math.max(0, Math.min(last, Math.round(((x - PADL) / (W - PADL - 6)) * last))));
  };
  return (
    <section className={`${c.card} ${c.s4}`} style={{ animationDelay: ".1s", display: "flex", flexDirection: "column" }}>
      <div className={c.cardHead} style={{ alignItems: "flex-start", flexWrap: "wrap", rowGap: 10 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}><h2 className={c.h2}>Study time</h2><span className={c.sub}>Last 30 days · dashed line = planned</span></div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 22, textAlign: "right" }}>
          <div className={c.stat}><span className={c.lbl}>7-day avg</span><b>{dur(avg7)}</b></div>
          <div className={c.stat}><span className={c.lbl}>On plan</span><b>{planned ? `${hit}/${planned}` : "–"}</b></div>
          <div className={c.stat}><span className={c.lbl}>Total</span><b style={{ color: "#c4b5fd" }}>{dur(total)}</b></div>
        </div>
      </div>
      {s.length ? (
        <div style={{ position: "relative", flex: 1, minHeight: Hh }}>
          <svg width="100%" height="100%" viewBox={`0 0 ${W} ${Hh}`} preserveAspectRatio="none" role="img" aria-label={`Study minutes per day over 30 days, ${dur(total)} in total`} style={{ position: "absolute", inset: 0, display: "block", cursor: "crosshair", touchAction: "pan-y" }} onPointerMove={move} onPointerLeave={() => setHov(null)}>
            <defs>
              <linearGradient id="cmdArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8b5cf6" stopOpacity="0.5" /><stop offset="1" stopColor="#8b5cf6" stopOpacity="0" /></linearGradient>
              <linearGradient id="cmdLine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#6d28d9" /><stop offset="1" stopColor="#22d3ee" /></linearGradient>
            </defs>
            {[0, 0.5, 1].map((f) => <g key={f}><line x1={PADL} x2={W} y1={Y(max * f)} y2={Y(max * f)} stroke="rgba(255,255,255,0.06)" strokeDasharray={f ? "2 4" : undefined} vectorEffect="non-scaling-stroke" /></g>)}
            <path d={`${line} L${X(last)} ${Hh} L${X(0)} ${Hh} Z`} fill="url(#cmdArea)" />
            <path d={plan} fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="1.2" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
            <path d={line} fill="none" stroke="url(#cmdLine)" strokeWidth="2.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            {h != null && <line x1={X(h)} x2={X(h)} y1={6} y2={Hh} stroke="rgba(255,255,255,0.25)" vectorEffect="non-scaling-stroke" />}
          </svg>
          {[0, 0.5, 1].map((f) => <span key={f} className={c.mono} style={{ position: "absolute", left: 0, top: `${(Y(max * f) / Hh) * 100}%`, transform: "translateY(-50%)", fontSize: 9.5, color: "#52525b" }}>{f ? `${Math.round((max * f) / 60 * 10) / 10}h` : "0"}</span>)}
          {/* dots live in HTML so they stay round when the svg stretches */}
          <span className={c.dotGlow} style={{ left: `${(X(last) / W) * 100}%`, top: `${(Y(s[last].minutes) / Hh) * 100}%` }} />
          {h != null && (
            <>
              <span className={c.dotHov} style={{ left: `${(X(h) / W) * 100}%`, top: `${(Y(s[h].minutes) / Hh) * 100}%` }} />
              <div className={c.tip} style={{ left: `${Math.min(80, Math.max(12, (X(h) / W) * 100))}%` }}>
                <span className={c.lbl}>{new Date(`${s[h].date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</span>
                <b>{dur(s[h].minutes)}</b>
                <span style={{ color: s[h].planned && s[h].minutes >= s[h].planned * 0.9 ? "#6ee7b7" : "#8a8a95" }}>{s[h].planned ? `of ${dur(s[h].planned)} planned` : "nothing planned"}</span>
              </div>
            </>
          )}
        </div>
      ) : <div className={c.empty} style={{ height: Hh }}>No study logged yet.</div>}
      <div className={c.mono} style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "#52525b", marginTop: 8, paddingLeft: PADL / W * 100 + "%" }}>{ticks.map((t, i) => <span key={i}>{i === ticks.length - 1 ? "TODAY" : t ? new Date(`${t}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" }).toUpperCase() : ""}</span>)}</div>
    </section>
  );
}

const RAMP = ["#3b2a73", "#4c3a99", "#5b3fc0", "#8b5cf6", "#a78bfa", "#c4b5fd"];
function Mastery({ d }: { d: A }) {
  const rows: A[] = d?.mastery?.rows ?? [];
  return (
    <section className={`${c.card} ${c.s4}`} style={{ animationDelay: ".14s", display: "flex", flexDirection: "column" }}>
      <div className={c.cardHead}><h2 className={c.h2}>Mastery</h2><span className={c.sub}>{d?.mastery?.subject ?? "—"} · confidence per spec point</span></div>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-around", gap: 5, flex: 1 }}>
        {rows.length ? rows.map((r) => {
          const weak = r.avg != null && r.avg < 45;
          return (
            <Link key={r.code} href={`/s/school/spec?subject=${encodeURIComponent(d.mastery.subject)}&code=${encodeURIComponent(r.code)}`} className={c.mRow} style={{ textDecoration: "none", color: "inherit" }} title={`${r.code} ${r.name}${r.reached ? "" : " · not reached in class yet"}`}>
              <span style={{ fontSize: 12, color: weak ? "#fdba74" : r.reached ? "#d4d4dc" : "#71717a", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.code} {r.name}</span>
              <span className={c.mCells}>{r.cells.map((v: number | null, i: number) => <i key={i} style={{ background: v == null ? "rgba(255,255,255,0.05)" : weak && v <= 2 ? `rgba(251,146,60,${0.35 + v * 0.2})` : RAMP[Math.max(0, Math.min(5, v))] }} />)}</span>
              <span className={c.mono} style={{ fontSize: 11, textAlign: "right", color: weak ? "#fdba74" : "#d4d4dc" }}>{r.avg == null ? "–" : `${r.avg}%`}</span>
            </Link>
          );
        }) : <div className={c.empty}>Rate your spec points to see mastery here.</div>}
      </div>
    </section>
  );
}

function spark(vals: number[]) {
  if (vals.length < 2) return "";
  const max = Math.max(...vals, 1), min = Math.min(...vals, 0);
  return vals.map((v, i) => `${i ? "L" : "M"}${((i / (vals.length - 1)) * 100).toFixed(1)} ${(26 - ((v - min) / (max - min || 1)) * 22).toFixed(1)}`).join(" ");
}
const ICONS: Record<string, React.ReactNode> = {
  week: <path d="M4 19V9m5 10V5m5 14v-7m5 7V8" />,
  hw: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 9h6M9 13h6M9 17h3" /></>,
  sleep: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />,
  test: <><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9 2h6" /></>,
};
function Kpis({ d }: { d: A }) {
  const s: A[] = d?.study30 ?? [];
  const wk = d?.thisWeek ?? 0, lw = d?.lastWeek ?? 0;
  const delta = lw ? Math.round(((wk - lw) / lw) * 100) : null;
  const hw: A[] = d?.homework ?? [];
  const soon = d ? hw.filter((h) => h.due && h.due <= addD(d.today, 2)).length : 0;
  const t = d?.tests?.[0];
  // homework due per day for the next 7 days
  const hwDays = d ? Array.from({ length: 7 }, (_, i) => hw.filter((h) => h.due === addD(d.today, i)).length) : [];
  const hwMax = Math.max(1, ...hwDays);
  const items: { key: string; label: string; value: string; delta: string; dc: string; col: string; viz: React.ReactNode }[] = [
    { key: "week", label: "This week", value: dur(wk), delta: delta == null ? "so far" : `${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)}% vs last week`, dc: delta == null ? "#8a8a95" : delta >= 0 ? "#6ee7b7" : "#fdba74", col: "#a78bfa",
      viz: <svg width="100%" height="28" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><path d={spark(s.slice(-7).map((x) => x.minutes))} fill="none" stroke="#a78bfa" strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg> },
    { key: "hw", label: "Homework", value: String(hw.length), delta: soon ? `${soon} due within 2 days` : "nothing urgent", dc: soon ? "#fdba74" : "#8a8a95", col: "#22d3ee",
      viz: <div className={c.bars} aria-hidden="true">{hwDays.map((n, i) => <i key={i} title={`${n} due`} style={{ height: `${n ? 20 + (n / hwMax) * 80 : 8}%`, background: n ? (i <= 1 ? "#fb923c" : "#22d3ee") : "rgba(255,255,255,0.08)" }} />)}</div> },
    { key: "sleep", label: "Sleep", value: d?.sleepAvg ? `${Math.floor(d.sleepAvg)}h ${String(Math.round((d.sleepAvg % 1) * 60)).padStart(2, "0")}m` : "–", delta: d?.sleepAvg ? (d.sleepAvg >= 8 ? "on target · 7-night avg" : `${dur((8 - d.sleepAvg) * 60)} under 8h target`) : "no logs yet", dc: d?.sleepAvg && d.sleepAvg < 7 ? "#fdba74" : "#8a8a95", col: "#f59e0b",
      viz: <svg width="100%" height="28" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><path d={spark(d?.sleep7 ?? [])} fill="none" stroke="#f59e0b" strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg> },
    { key: "test", label: "Next test", value: t ? (t.days === 0 ? "Today" : `${t.days}d`) : "–", delta: t ? t.title : "none booked", dc: t && t.days <= 3 ? "#fdba74" : "#8a8a95", col: "#fb923c",
      viz: t ? <div className={c.countdown} aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ background: i < 14 - Math.min(14, t.days) ? "#fb923c" : "rgba(255,255,255,0.08)" }} />)}</div> : null },
  ];
  return (
    <section className={`${c.s12} ${c.kpis}`}>
      {items.map((k, i) => (
        <div key={k.key} className={`${c.card} ${c.kpi}`} style={{ animationDelay: `${0.2 + i * 0.04}s`, ["--k" as string]: k.col }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className={c.kpiIcon}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[k.key]}</svg></span>
            <span className={c.lbl} style={{ fontSize: 10 }}>{k.label}</span>
          </div>
          <span className={c.kpiVal}>{k.value}</span>
          <span style={{ fontSize: 11, color: k.dc, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{k.delta}</span>
          <div style={{ marginTop: "auto" }}>{k.viz}</div>
        </div>
      ))}
    </section>
  );
}
