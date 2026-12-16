"use client";
// School › Paper library: every downloaded past-paper question (AQA Physics, OCR Maths and Further Maths,
// Edexcel Economics), searchable by words, subject, paper, year, topic, spec point, question style and marks.
// The index (public/refdata/library.json, built by scripts/build-library.mts) is small and cached; a paper's
// full questions, mark scheme and examiners' comments load only when you open one of its questions.
// Attempts made here are saved like any other question attempt, so they feed mastery and what Apollo sets you.
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { useApollo } from "@/shell/apollo";
import { subjCol } from "./weekLook";
import l from "./library.module.css";

type Paper = { k: string; title: string; s: string; b: string; ref: string; paper: string; series: string; level: string; n: number };
type Q = { k: string; n: string; m: number | null; t: string | null; c: string | null; st: number; x: string; ms: 0 | 1; er: 0 | 1 };
type Lib = { built: string; styles: string[]; papers: Paper[]; qs: Q[] };
type Full = { number: string; question: string; mark_scheme?: string; examiner?: string; marks: number | null };

let libCache: Promise<Lib> | null = null;
const loadLib = () => (libCache ??= fetch("/refdata/library.json").then((r) => { if (!r.ok) throw new Error(); return r.json(); }).catch((e) => { libCache = null; throw e; }));
const paperCache = new Map<string, Promise<{ questions: Full[]; general_report?: string; source?: string }>>();
const loadPaper = (k: string) => { let p = paperCache.get(k); if (!p) { p = fetch(`/refdata/${k}.json`).then((r) => r.json()); paperCache.set(k, p); } return p; };

const SUBJECTS = ["Maths", "Further Maths", "Physics", "Economics"];
const MARKS: [string, number, number][] = [["Any marks", 0, 99], ["1–2", 1, 2], ["3–5", 3, 5], ["6–8", 6, 8], ["9–12", 9, 12], ["13+", 13, 99]];
const PAGE = 40;
const yearOf = (series: string) => Number(/\d{4}/.exec(series)?.[0] ?? 0);
const short = (p: Paper) => `${p.b.replace("Pearson ", "")} ${p.series} ${p.ref}`;

function useLocal<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(init);
  useEffect(() => { const t = setTimeout(() => { try { const s = localStorage.getItem(key); const u = new URLSearchParams(location.search), q = u.get("q"), sj = u.get("subject"); const url = q || sj ? { ...(q ? { q } : {}), ...(sj ? { subject: sj } : {}) } : null; if (s || url) setV({ ...init, ...(s && !url ? JSON.parse(s) : {}), ...url }); } catch {} }, 0); return () => clearTimeout(t); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return [v, (x: T) => { setV(x); try { localStorage.setItem(key, JSON.stringify(x)); } catch {} }];
}

export function PaperLibrary() {
  const [lib, setLib] = useState<Lib | null>(null);
  const [err, setErr] = useState(false);
  const [f, setF] = useLocal("noesis.library", { q: "", subject: "", paper: "", year: "", topic: "", styles: [] as number[], marks: 0, sort: "new" as "new" | "marks" | "paper" });
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const q = useDeferredValue(f.q);
  useEffect(() => { loadLib().then(setLib).catch(() => setErr(true)); }, []);
  const set = (patch: Partial<typeof f>) => { setF({ ...f, ...patch }); setShown(PAGE); };

  const byKey = useMemo(() => new Map((lib?.papers ?? []).map((p) => [p.k, p])), [lib]);
  const inSubject = useMemo(() => (lib?.qs ?? []).filter((x) => !f.subject || byKey.get(x.k)?.s === f.subject), [lib, f.subject, byKey]);
  const topics = useMemo(() => [...new Set(inSubject.map((x) => x.t).filter(Boolean) as string[])].sort(), [inSubject]);
  const papers = useMemo(() => (lib?.papers ?? []).filter((p) => !f.subject || p.s === f.subject), [lib, f.subject]);
  const refs = useMemo(() => [...new Map(papers.map((p) => [p.ref, `${p.ref} · ${p.paper.replace(/^Paper \d+:\s*/, "")}`])).entries()].sort(), [papers]);
  const years = useMemo(() => [...new Set(papers.map((p) => p.series))].sort((a, b) => yearOf(b) - yearOf(a) || a.localeCompare(b)), [papers]);

  const results = useMemo(() => {
    if (!lib) return [];
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const [, lo, hi] = MARKS[f.marks] ?? MARKS[0];
    const out = inSubject.filter((x) => {
      const p = byKey.get(x.k)!;
      if (f.paper && p.ref !== f.paper) return false;
      if (f.year && p.series !== f.year) return false;
      if (f.topic && x.t !== f.topic) return false;
      if (f.marks && (x.m == null || x.m < lo || x.m > hi)) return false;
      if (f.styles.length && !f.styles.every((i) => (x.st >> i) & 1)) return false;
      if (words.length) { const hay = `${x.x} ${x.t ?? ""} ${x.c ?? ""} ${p.title} q${x.n}`.toLowerCase(); if (!words.every((w) => hay.includes(w))) return false; }
      return true;
    });
    const pp = (x: Q) => byKey.get(x.k)!;
    if (f.sort === "marks") out.sort((a, b) => (b.m ?? 0) - (a.m ?? 0));
    else if (f.sort === "paper") out.sort((a, b) => pp(a).ref.localeCompare(pp(b).ref) || yearOf(pp(b).series) - yearOf(pp(a).series) || a.n.localeCompare(b.n, undefined, { numeric: true }));
    else out.sort((a, b) => yearOf(pp(b).series) - yearOf(pp(a).series) || a.k.localeCompare(b.k) || a.n.localeCompare(b.n, undefined, { numeric: true }));
    return out;
  }, [lib, inSubject, byKey, q, f.paper, f.year, f.topic, f.marks, f.styles, f.sort]);

  if (err) return <div className={l.empty}>Couldn&apos;t load the paper library.</div>;
  if (!lib) return <div className={l.lib}><div className={l.skel} /><div className={l.skel} /><div className={l.skel} /></div>;
  const marks = results.reduce((a, x) => a + (x.m ?? 0), 0);
  const filtered = !!(f.q || f.subject || f.paper || f.year || f.topic || f.styles.length || f.marks);

  return (
    <div className={l.lib}>
      <div className={l.bar}>
        <label className={l.search}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Search questions: “aggregate demand”, “capacitor”, “integration by parts”, “3.4.1”…" />
          {f.q && <button onClick={() => set({ q: "" })} aria-label="Clear search">✕</button>}
        </label>
        <div className={l.subjects}>
          {["", ...SUBJECTS].map((s) => (
            <button key={s || "all"} className={l.subj} data-on={f.subject === s} onClick={() => set({ subject: s, topic: "", paper: "", year: "" })}>
              {s && <i style={{ background: subjCol(s) }} />}{s || "All subjects"}
            </button>
          ))}
        </div>
        <div className={l.selects}>
          <select value={f.topic} onChange={(e) => set({ topic: e.target.value })} aria-label="Topic"><option value="">All topics</option>{topics.map((t) => <option key={t}>{t}</option>)}</select>
          <select value={f.paper} onChange={(e) => set({ paper: e.target.value })} aria-label="Paper"><option value="">All papers</option>{refs.map(([r, n]) => <option key={r} value={r}>{n}</option>)}</select>
          <select value={f.year} onChange={(e) => set({ year: e.target.value })} aria-label="Series"><option value="">All years</option>{years.map((y) => <option key={y}>{y}</option>)}</select>
          <select value={f.marks} onChange={(e) => set({ marks: Number(e.target.value) })} aria-label="Marks">{MARKS.map(([n], i) => <option key={n} value={i}>{n}</option>)}</select>
          <select value={f.sort} onChange={(e) => set({ sort: e.target.value as typeof f.sort })} aria-label="Sort"><option value="new">Newest first</option><option value="marks">Most marks</option><option value="paper">By paper</option></select>
        </div>
        <div className={l.styles}>
          {lib.styles.map((s, i) => (
            <button key={s} className={l.style} data-on={f.styles.includes(i)} onClick={() => set({ styles: f.styles.includes(i) ? f.styles.filter((x) => x !== i) : [...f.styles, i] })}>{s}</button>
          ))}
        </div>
      </div>

      <div className={l.count}>
        <span><b>{results.length.toLocaleString()}</b> question{results.length === 1 ? "" : "s"} · {marks.toLocaleString()} marks{!filtered && ` · ${lib.papers.length} papers`}</span>
        {filtered && <button className={l.link} onClick={() => set({ q: "", subject: "", paper: "", year: "", topic: "", styles: [], marks: 0 })}>Clear filters</button>}
      </div>

      <div className={l.list}>
        {results.slice(0, shown).map((x, i) => {
          const p = byKey.get(x.k)!, id = `${x.k}#${x.n}`;
          return <Row key={id} x={x} p={p} styles={lib.styles} q={q} open={open === id} onToggle={() => setOpen(open === id ? null : id)} delay={Math.min(i, 12) * 0.02}
            onSimilar={() => { set({ q: "", topic: x.t ?? "", subject: p.s, paper: "", year: "", styles: [], marks: 0 }); setOpen(null); }} />;
        })}
        {!results.length && <div className={l.empty}>No questions match. Try fewer filters or different words.</div>}
      </div>
      {results.length > shown && <button className={l.more} onClick={() => setShown(shown + PAGE * 2)}>Show more ({(results.length - shown).toLocaleString()} left)</button>}
    </div>
  );
}

function Hl({ text, q }: { text: string; q: string }) {
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return <>{text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</>;
}

function Row({ x, p, styles, q, open, onToggle, onSimilar, delay }: { x: Q; p: Paper; styles: string[]; q: string; open: boolean; onToggle: () => void; onSimilar: () => void; delay: number }) {
  const tags = styles.filter((_, i) => (x.st >> i) & 1);
  return (
    <div className={l.row} data-open={open} style={{ animationDelay: `${delay}s` }}>
      <button className={l.head} onClick={onToggle} aria-expanded={open}>
        <span className={l.bar4} style={{ background: subjCol(p.s) }} />
        <span className={l.main}>
          <span className={l.src}>{short(p)} · Q{x.n.replace(/^0/, "")}<span> · {p.paper.replace(/^Paper \d+:\s*/, "")}</span></span>
          <span className={l.snip}>{x.x ? <Hl text={x.x.slice(0, 220)} q={q} /> : <i>Question text is only in the PDF: the mark scheme is here.</i>}</span>
          <span className={l.tags}>
            {x.t && <span className={l.topic}>{x.t}{x.c ? ` · ${x.c}` : ""}</span>}
            {tags.slice(0, 3).map((t) => <span key={t} className={l.tag}>{t}</span>)}
          </span>
        </span>
        <span className={l.marks}>{x.m ?? "–"}<small>{x.m === 1 ? "mark" : "marks"}</small></span>
      </button>
      {open && <Detail x={x} p={p} onSimilar={onSimilar} />}
    </div>
  );
}

function Detail({ x, p, onSimilar }: { x: Q; p: Paper; onSimilar: () => void }) {
  const { submit } = useApollo();
  const [full, setFull] = useState<Full | null>(null);
  const [tab, setTab] = useState<"q" | "ms" | "er">("q");
  const [ans, setAns] = useState("");
  const [score, setScore] = useState<number | null>(null);
  const [saved, setSaved] = useState("");
  useEffect(() => { let live = true; loadPaper(x.k).then((d) => { if (live) setFull(d.questions.find((y) => y.number === x.n) ?? null); }).catch(() => {}); return () => { live = false; }; }, [x.k, x.n]);
  const label = `${short(p)} Q${x.n.replace(/^0/, "")}`;
  const save = async (m: number) => {
    setScore(m); setSaved("Saving…");
    const row = await fetch("/api/data", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ binds: [{ table: "questions", where: { source_key: x.k, number: x.n }, limit: 1 }] }) }).then((r) => r.json()).then((j) => j?.[0]?.rows?.[0]).catch(() => null);
    const r = await fetch("/api/records", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "create", table: "question_attempts", data: { question_id: row?.id ?? null, subject: p.s, topic: x.t, spec_code: x.c, answer: ans, marks: m, total: x.m ?? m, marked_by: "self" } }) }).catch(() => null);
    setSaved(r?.ok ? `Saved ${m}/${x.m}: it counts towards your ${x.t ?? p.s} mastery.` : "Couldn't save the attempt.");
  };
  const ask = (kind: "mark" | "explain" | "similar") => {
    const ctx = `${label} [${x.m ?? "?"} marks] (${p.s}, ${x.t ?? ""}${x.c ? `, spec ${x.c}` : ""})\nQuestion: ${full?.question ?? x.x}\nMark scheme: ${full?.mark_scheme ?? "(not stored)"}${full?.examiner ? `\nExaminers' comments: ${full.examiner}` : ""}`;
    submit(kind === "mark" ? `Mark my answer to this real past-paper question strictly against its mark scheme, point by point (which marks I got and missed, and what a full-mark answer needs).\n${ctx}\nMy answer: ${ans || "(none yet)"}`
      : kind === "explain" ? `Teach me how to answer this real past-paper question: the method, how the marks are awarded and the mistakes examiners warn about. Don't just give the answer; walk me through it.\n${ctx}`
      : `Write me 3 new questions in exactly the style and difficulty of this real past-paper question (same board, command words and mark split), with mark schemes, and save them to my question bank (source generated, same topic and spec_code). Don't present them as real.\n${ctx}`);
  };
  return (
    <div className={l.detail}>
      <div className={l.tabs}>
        <button data-on={tab === "q"} onClick={() => setTab("q")}>Question</button>
        <button data-on={tab === "ms"} onClick={() => setTab("ms")} disabled={!x.ms}>Mark scheme</button>
        <button data-on={tab === "er"} onClick={() => setTab("er")} disabled={!x.er}>Examiners&apos; comments</button>
        <span className={l.src2}>{p.title}</span>
      </div>
      <div className={l.body}>
        {!full ? <div className={l.skel} style={{ height: 90 }} /> : (
          <pre className={l.text} data-kind={tab}>{tab === "q" ? (full.question || "The question text isn't in the downloaded file (it's a diagram or a page-image question). Use the mark scheme, or open the paper.") : tab === "ms" ? full.mark_scheme : full.examiner}</pre>
        )}
      </div>
      <div className={l.try}>
        <textarea value={ans} onChange={(e) => setAns(e.target.value)} rows={3} placeholder="Have a go: write your answer or working here (optional)…" />
        <div className={l.actions}>
          <button className={l.primary} onClick={() => ask("mark")} disabled={!ans.trim()}>Mark it with Apollo</button>
          <button onClick={() => ask("explain")}>Teach me this one</button>
          <button onClick={() => ask("similar")}>Make 3 like it</button>
          <button onClick={onSimilar} disabled={!x.t}>More on {x.t ?? "this topic"}</button>
        </div>
        {x.m != null && (
          <div className={l.self}>
            <span>Self-mark:</span>
            {Array.from({ length: x.m + 1 }, (_, m) => <button key={m} data-on={score === m} onClick={() => void save(m)}>{m}</button>)}
            <span className={l.saved}>{saved}</span>
          </div>
        )}
      </div>
    </div>
  );
}

