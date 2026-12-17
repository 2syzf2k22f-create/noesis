"use client";
// School > Revision pages: a full revision page per topic, in spec order. Each section says which spec statements
// it covers, then explanation, diagrams and graphs, worked examples, exam technique, and practice questions with
// the mark scheme and a model answer hidden until he's tried them.
// The list is grouped subject → spec unit (Edexcel themes, AQA sections) in spec order, with search, and remembers
// what he's read; the reader is colour-coded per subject and per section, with contents, progress and prev/next.
import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { RichText } from "./RichText";
import r from "./revision.module.css";
import { matcher } from "@/core/searchTerms";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
const SUBJ = ["Maths", "Further Maths", "Physics", "Economics"];
const COL: Record<string, string> = { Maths: "var(--subj-maths)", "Further Maths": "var(--subj-fm)", Physics: "var(--subj-physics)", Economics: "var(--subj-econ)" };
const colOf = (s: string) => COL[s] ?? "var(--accent)";
// Section accents cycle through the subject palette so a long page has landmarks.
const HUES = ["var(--subj-maths)", "var(--subj-econ)", "var(--subj-physics)", "var(--subj-fm)", "var(--subj-read)", "var(--subj-gym)"];

const UNITS: Record<string, Record<string, string>> = {
  Economics: { "0": "Exam skills · Long-answer structures", "1": "Theme 1 · Introduction to markets and market failure", "2": "Theme 2 · The UK economy: performance and policies", "3": "Theme 3 · Business behaviour and the labour market", "4": "Theme 4 · A global perspective" },
  Physics: { "3.1": "3.1 · Measurements and their errors", "3.2": "3.2 · Particles and radiation", "3.3": "3.3 · Waves", "3.4": "3.4 · Mechanics and materials", "3.5": "3.5 · Electricity", "3.6": "3.6 · Further mechanics and thermal physics", "3.7": "3.7 · Fields and their consequences", "3.8": "3.8 · Nuclear physics", "3.9": "3.9 · Astrophysics" },
};
const unitKey = (p: A) => { const c = String(p.spec_code ?? ""); const parts = c.split("."); return p.subject === "Physics" && parts.length > 1 ? parts.slice(0, 2).join(".") : parts[0] || "?"; };
const unitName = (subject: string, k: string) => UNITS[subject]?.[k] ?? (k === "?" ? "Other topics" : `Section ${k}`);
const codeCmp = (a: string, b: string) => { const x = String(a ?? "").split(".").map(Number), y = String(b ?? "").split(".").map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? -1) - (y[i] ?? -1); if (d) return d; } return 0; };

// Reading memory (this device only): last place, and which sections of each page he's scrolled through.
type Mem = { last?: { id: string; sec: number; topic: string; subject: string }; seen: Record<string, number[]> };
const MEM = "noesis.revision";
const readMem = (): Mem => { try { return { seen: {}, ...JSON.parse(localStorage.getItem(MEM) ?? "{}") }; } catch { return { seen: {} }; } };
const writeMem = (m: Mem) => { try { localStorage.setItem(MEM, JSON.stringify(m)); } catch {} };

export function RevisionPages() {
  const [list, setList] = useState<A[] | null>(null);
  const [subject, setSubject] = useState("");
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q.trim().toLowerCase());
  const [page, setPage] = useState<A | null>(null);
  const [mem, setMem] = useState<Mem>({ seen: {} });
  const [shut, setShut] = useState<Record<string, boolean>>({});
  useEffect(() => { const t = setTimeout(() => setMem(readMem()), 0); return () => clearTimeout(t); }, [page]);
  useEffect(() => { void fetch("/api/revision-pages").then((x) => x.json()).then((j) => setList(Array.isArray(j) ? j : [])).catch(() => setList([])); }, []);
  const [startSec, setStartSec] = useState(0);
  const open = async (id: string, sec?: number) => {
    const p = await fetch(`/api/revision-pages?id=${id}`).then((x) => x.json());
    if (p.error) return;
    setStartSec(sec ?? 0);
    setPage(p);
    history.replaceState(null, "", `?page=${id}`);
    setTimeout(() => window.scrollTo({ top: 0 }), 60);
  };
  useEffect(() => { const id = new URLSearchParams(location.search).get("page"); if (id) void fetch(`/api/revision-pages?id=${id}`).then((x) => x.json()).then((p) => { if (!p.error) setPage(p); }); }, []);
  // Deep link from elsewhere (timetable, spec, videos): ?subject=&topic= or ?code= opens the best-matching page.
  useEffect(() => {
    const u = new URLSearchParams(location.search), code = u.get("code"), topic = (u.get("topic") ?? "").toLowerCase(), sj = u.get("subject");
    if (!list || (!code && !topic)) { if (list && sj) queueMicrotask(() => setSubject(sj)); return; }
    const pool = list.filter((p) => !sj || p.subject === sj);
    const words = topic.split(/\W+/).filter((w) => w.length > 3);
    const score = (p: A) => (code && (p.spec_code === code || (p.spec_codes ?? []).some((c: string) => c === code || code.startsWith(c) || c.startsWith(code)) || (p.sections ?? []).some((x: A) => (x.codes ?? []).includes(code))) ? 10 : 0)
      + words.filter((w) => `${p.topic} ${(p.sections ?? []).map((x: A) => x.heading).join(" ")}`.toLowerCase().includes(w)).length;
    const best = pool.map((p) => [score(p), p] as const).sort((a, b) => b[0] - a[0])[0];
    const sec = Math.max(0, Number(u.get("sec")) || 0);
    queueMicrotask(() => { if (best && best[0] > 0) void open(best[1].id, Math.min(sec, (best[1].sections?.length ?? 1) - 1)); else if (sj) setSubject(sj); });
  }, [list]);

  // subject → unit → pages, all in spec order
  const groups = useMemo(() => {
    const m = dq ? matcher(dq) : null;
    const hit = (p: A) => !m || m(`${p.topic} ${p.spec_code} ${p.subject} ${p.summary ?? ""} ${(p.sections ?? []).map((x: A) => x.heading).join(" ")}`);
    const pages = (list ?? []).filter((p) => (!subject || p.subject === subject) && hit(p));
    const order = [...SUBJ, ...new Set(pages.map((p) => p.subject).filter((s) => !SUBJ.includes(s)))];
    return order.map((s) => {
      const mine = pages.filter((p) => p.subject === s).sort((a, b) => codeCmp(a.spec_code, b.spec_code));
      const units = new Map<string, A[]>();
      for (const p of mine) { const k = unitKey(p); units.set(k, [...(units.get(k) ?? []), p]); }
      return { subject: s, count: mine.length, units: [...units.entries()].sort((a, b) => codeCmp(a[0], b[0])) };
    }).filter((g) => g.count);
  }, [list, subject, dq]);
  const counts = useMemo(() => Object.fromEntries(SUBJ.map((s) => [s, (list ?? []).filter((p) => p.subject === s).length])), [list]);
  const ordered = useMemo(() => groups.flatMap((g) => g.units.flatMap(([, ps]) => ps)), [groups]);

  if (page) {
    const sib = (list ?? []).filter((p) => p.subject === page.subject).sort((a, b) => codeCmp(a.spec_code, b.spec_code));
    const i = sib.findIndex((p) => p.id === page.id);
    return <Reader key={page.id} p={page} start={startSec} prev={sib[i - 1]} next={i >= 0 ? sib[i + 1] : undefined} onOpen={(id) => void open(id)} onBack={() => { setPage(null); history.replaceState(null, "", location.pathname); }} />;
  }
  const last = mem.last && list?.find((p) => p.id === mem.last!.id);
  return (
    <div className={r.wrap}>
      <div className={r.bar}>
        <input className={r.search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search topics, sections or spec codes…" />
        <div className={r.chips}>
          <button className={r.chip} data-on={!subject || undefined} onClick={() => setSubject("")}>All <em>{list?.length ?? ""}</em></button>
          {SUBJ.map((s) => <button key={s} className={r.chip} data-on={subject === s || undefined} style={{ "--c": colOf(s) } as React.CSSProperties} onClick={() => setSubject(subject === s ? "" : s)}><i />{s} <em>{counts[s] || 0}</em></button>)}
        </div>
      </div>

      {last && !dq && (
        <button className={r.resume} style={{ "--c": colOf(last.subject) } as React.CSSProperties} onClick={() => void open(last.id, mem.last!.sec)}>
          <span className={r.resumeK}>Continue reading</span>
          <b>{last.topic}</b>
          <span className={r.resumeS}>{last.subject} · section {mem.last!.sec + 1} of {last.sections.length}: {last.sections[mem.last!.sec]?.heading}</span>
          <Progress n={(mem.seen[last.id] ?? []).length} of={last.sections.length} />
        </button>
      )}

      {list === null ? <div className={r.empty}>Loading…</div> : !ordered.length ? <div className={r.empty}>{dq ? `Nothing matches “${q}”.` : "No revision pages yet. Ask Apollo to write one for a topic."}</div> : groups.map((g) => (
        <section key={g.subject} className={r.subject} style={{ "--c": colOf(g.subject) } as React.CSSProperties}>
          <header className={r.subjHead}><i /><h2>{g.subject}</h2><span>{g.count} topic{g.count === 1 ? "" : "s"}</span></header>
          <div className={r.units}>
          {g.units.map(([k, ps]) => {
            const id = `${g.subject}:${k}`, closed = shut[id] && !dq;
            const done = ps.filter((p) => (mem.seen[p.id] ?? []).length >= p.sections.length).length;
            return (
              <div key={k} className={r.unit}>
                <button className={r.unitHead} aria-expanded={!closed} onClick={() => setShut({ ...shut, [id]: !shut[id] })}>
                  <span className={r.caret}>{closed ? "▸" : "▾"}</span>
                  <b>{unitName(g.subject, k)}</b>
                  <span className={r.unitMeta}>{ps.length} page{ps.length === 1 ? "" : "s"}{done ? ` · ${done} read` : ""}</span>
                </button>
                {!closed && (
                  <div className={r.grid}>
                    {ps.map((p) => {
                      const seen = (mem.seen[p.id] ?? []).length;
                      return (
                        <button key={p.id} className={r.card} onClick={() => void open(p.id)}>
                          <span className={r.code}>{p.spec_code || "—"}</span>
                          <b className={r.title}>{p.topic}</b>
                          {p.summary && <span className={r.sum}>{p.summary}</span>}
                          <span className={r.foot}>
                            <span>{p.sections.length} sections · {p.spec_codes?.length ?? 0} statements</span>
                            {seen > 0 && <span className={r.read}>{seen >= p.sections.length ? "✓ Read" : `${seen}/${p.sections.length}`}</span>}
                          </span>
                          <Progress n={seen} of={p.sections.length} />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          </div>
        </section>
      ))}
    </div>
  );
}

function Progress({ n, of }: { n: number; of: number }) {
  return <span className={r.prog} aria-hidden="true"><span style={{ width: `${of ? Math.min(100, (n / of) * 100) : 0}%` }} /></span>;
}

function Reader({ p, prev, next, onBack, onOpen, start = 0 }: { p: A; prev?: A; next?: A; onBack: () => void; onOpen: (id: string) => void; start?: number }) {
  const secs: A[] = useMemo(() => p.sections ?? [], [p]);
  const [cur, setCur] = useState(Math.min(start, Math.max(0, secs.length - 1)));
  const [seen, setSeen] = useState<number[]>([]);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = setTimeout(() => setSeen(readMem().seen[p.id] ?? []), 0); return () => clearTimeout(t); }, [p.id]);
  // the section on screen counts as read; remember where he is
  useEffect(() => {
    const m = readMem(), s = new Set(m.seen[p.id] ?? []); s.add(cur);
    m.seen[p.id] = [...s].sort((a, b) => a - b); m.last = { id: p.id, sec: cur, topic: p.topic, subject: p.subject };
    writeMem(m);
    const t = setTimeout(() => setSeen(m.seen[p.id]), 0);
    return () => clearTimeout(t);
  }, [cur, p.id, p.topic, p.subject]);
  const go = (i: number) => {
    if (i < 0 || i >= secs.length) return;
    setCur(i);
    const y = (top.current?.getBoundingClientRect().top ?? 0) + window.scrollY - 64;
    if (window.scrollY > y) window.scrollTo({ top: y, behavior: "smooth" });
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName ?? "") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight") go(cur + 1); else if (e.key === "ArrowLeft") go(cur - 1);
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  });
  const col = colOf(p.subject);
  const practice = secs.reduce((n, s) => n + (String(s.body ?? "").match(/```answer/g)?.length ?? 0), 0);
  const hue = (i: number) => HUES[i % HUES.length];
  const pct = secs.length ? Math.round((seen.length / secs.length) * 100) : 0;
  const s = secs[cur];
  return (
    <div className={r.reader} style={{ "--c": col } as React.CSSProperties}>
      <div className={`${r.topBar} no-print`}>
        <button className={r.ghost} onClick={onBack}>← All revision pages</button>
        <span style={{ flex: 1 }} />
        <Link className={r.ghost} href={`/s/school/library?subject=${encodeURIComponent(p.subject)}&q=${encodeURIComponent(p.topic)}`}>Past-paper questions ↗</Link>
        <button className={r.ghost} onClick={() => window.print()}>Print / PDF</button>
      </div>

      <header className={r.hero}>
        <div className={r.heroK}><span className={r.code}>{p.subject}{p.spec_code ? ` · ${p.spec_code}` : ""}</span></div>
        <h1>{p.topic}</h1>
        {p.summary && <p>{p.summary}</p>}
        <div className={r.stats}>
          <span><b>{secs.length}</b> sections</span>
          <span><b>{p.spec_codes?.length ?? 0}</b> spec statements</span>
          {practice > 0 && <span><b>{practice}</b> practice questions</span>}
          <span><b>{pct}%</b> read</span>
        </div>
        <Progress n={seen.length} of={secs.length} />
      </header>

      <div className={r.body} ref={top}>
        <nav className={`${r.toc} no-print`} aria-label="Contents">
          <small>Contents</small>
          {secs.map((x, i) => (
            <button key={i} onClick={() => go(i)} aria-current={cur === i ? "true" : undefined} data-cur={cur === i || undefined} style={{ "--h": hue(i) } as React.CSSProperties}>
              <span className={r.num}>{seen.includes(i) && cur !== i ? "✓" : i + 1}</span>{x.heading}
            </button>
          ))}
        </nav>
        {/* phone: contents as a dropdown above the section */}
        <select className={`${r.tocSelect} no-print`} value={cur} onChange={(e) => go(Number(e.target.value))} aria-label="Section">
          {secs.map((x, i) => <option key={i} value={i}>{i + 1}. {x.heading}{seen.includes(i) ? " ✓" : ""}</option>)}
        </select>
        <div className={r.secs}>
          {secs.map((x, i) => (
            <section key={i} id={`rv-${i}`} className={r.sec} data-hidden={i !== cur || undefined} style={{ "--h": hue(i) } as React.CSSProperties}>
              <div className={r.secHead}>
                <span className={r.secNum}>{i + 1}</span>
                <h3>{x.heading}</h3>
                <span className={r.codes}>{(x.codes ?? []).map((c: string) => <span key={c}>{c}</span>)}</span>
              </div>
              <RichText className={r.md} text={x.body ?? ""} />
            </section>
          ))}
          <div className={`${r.pager} no-print`}>
            {cur > 0 ? <button onClick={() => go(cur - 1)}><small>← Section {cur}</small><b>{secs[cur - 1].heading}</b></button>
              : prev ? <button onClick={() => onOpen(prev.id)}><small>← Previous topic</small><b>{prev.spec_code} {prev.topic}</b></button> : <span />}
            {cur < secs.length - 1 ? <button onClick={() => go(cur + 1)} data-next><small>Section {cur + 2} →</small><b>{secs[cur + 1].heading}</b></button>
              : next ? <button onClick={() => onOpen(next.id)} data-next><small>Next topic →</small><b>{next.spec_code} {next.topic}</b></button> : <span />}
          </div>
          {s && <div className={`${r.dots} no-print`} aria-hidden="true">{secs.map((_, i) => <i key={i} data-on={i === cur || undefined} data-seen={seen.includes(i) || undefined} style={{ "--h": hue(i) } as React.CSSProperties} />)}</div>}
        </div>
      </div>
    </div>
  );
}
