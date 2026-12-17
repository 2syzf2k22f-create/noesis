"use client";
// School › Paper library: every downloaded past-paper question (AQA Physics, OCR Maths and Further Maths,
// Edexcel Economics), searchable by words, subject, paper, year, topic, spec point, question style and marks.
// The index (public/refdata/library.json, built by scripts/build-library.mts) is small and cached; a paper's
// full questions, mark scheme and examiners' comments load only when you open one of its questions.
// Questions are laid out like the printed paper, with an answer space under each part. "Mark my answer" marks it
// against that question's mark scheme in a chat right under it (multiple choice is marked instantly); coming back
// later offers to pick up where you left off or try again. Attempts feed mastery like any other question attempt.
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { useApollo } from "@/shell/apollo";
import { parseQuestion, mcqAnswer, type Option } from "@/core/examParts";
import { RoomChat } from "./RoomChat";
import { subjCol } from "./weekLook";
import l from "./library.module.css";
import { matcher, highlightRe } from "@/core/searchTerms";

type Paper = { k: string; title: string; s: string; b: string; ref: string; paper: string; series: string; level: string; n: number };
type Q = { k: string; n: string; m: number | null; t: string | null; c: string | null; st: number; x: string; ms: 0 | 1; er: 0 | 1; pm?: number[]; h?: string };
type Lib = { built: string; styles: string[]; papers: Paper[]; qs: Q[] };
type Src = { src: string; w: number; h: number };
type Full = { number: string; question: string; mark_scheme?: string; examiner?: string; marks: number | null; sources?: Src[]; source_text?: string };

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
    const hit = q.trim() ? matcher(q) : null;
    const [, lo, hi] = MARKS[f.marks] ?? MARKS[0];
    const out = inSubject.filter((x) => {
      const p = byKey.get(x.k)!;
      if (f.paper && p.ref !== f.paper) return false;
      if (f.year && p.series !== f.year) return false;
      if (f.topic && x.t !== f.topic) return false;
      if (f.marks && ![x.m, ...(x.pm ?? [])].some((m) => m != null && m >= lo && m <= hi)) return false;
      if (f.styles.length && !f.styles.every((i) => (x.st >> i) & 1)) return false;
      if (hit && !hit(`${x.x} ${x.t ?? ""} ${x.c ?? ""} ${x.h ?? ""} ${p.title} q${x.n}`)) return false;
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

/** Section of the "Long-answer structures" revision page for a question worth `m` marks. */
const structSec = (m: number) => (m <= 5 ? 1 : m <= 8 ? 2 : m <= 12 ? 3 : m <= 15 ? 4 : 5);

function Hl({ text, q }: { text: string; q: string }) {
  const re = highlightRe(q);
  if (!re) return <>{text}</>;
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
            {x.h && <span className={l.tag} title="Comes with its Figures and Extracts">📄 {x.h}</span>}
            {tags.slice(0, x.h ? 2 : 3).map((t) => <span key={t} className={l.tag}>{t}</span>)}
          </span>
        </span>
        <span className={l.marks}>{x.m ?? "–"}<small>{x.m === 1 ? "mark" : "marks"}</small>{x.pm && x.pm.length > 1 && x.pm.length <= 6 && <small className={l.pm}>{x.pm.join("+")}</small>}</span>
      </button>
      {open && <Detail x={x} p={p} onSimilar={onSimilar} />}
    </div>
  );
}

type Saved = { answers: Record<string, string>; at: number };
const DRAFTS = "noesis.paper-drafts";
const readDraft = (id: string): Saved | null => { try { return JSON.parse(localStorage.getItem(DRAFTS) ?? "{}")[id] ?? null; } catch { return null; } };
const writeDraft = (id: string, v: Saved | null) => { try { const all = JSON.parse(localStorage.getItem(DRAFTS) ?? "{}"); if (v) all[id] = v; else delete all[id]; localStorage.setItem(DRAFTS, JSON.stringify(all)); } catch {} };
const ago = (t: number) => { const d = Math.round((Date.now() - t) / 86400000); return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`; };

/** How each board prints marks: Edexcel "(4)", OCR "[4]", AQA "[4 marks]". */
const markLabel = (b: string, m: number) => (/AQA/.test(b) ? `[${m} mark${m === 1 ? "" : "s"}]` : /OCR/.test(b) ? `[${m}]` : `(${m})`);

function Detail({ x, p, onSimilar }: { x: Q; p: Paper; onSimilar: () => void }) {
  const { submit } = useApollo();
  const [full, setFull] = useState<Full | null>(null);
  const [tab, setTab] = useState<"q" | "ms" | "er">("q");
  const id = `${x.k}#${x.n}`, space = `study:paper:${id}|`;
  const focus = /\(([a-z])\)$/.exec(x.n)?.[1] ?? null, baseN = x.n.replace(/\([a-z]\)$/, "");
  // "fresh": never tried; "ask": tried before, choose pick up / try again; "open": answering
  const [phase, setPhase] = useState<"loading" | "fresh" | "ask" | "open">("loading");
  const [prior, setPrior] = useState<{ conv: string | null; at: number } | null>(null);
  const [conv, setConv] = useState<string | null>(null);
  const [ans, setAns] = useState<Record<string, string>>({});
  const [marked, setMarked] = useState(false);
  const [score, setScore] = useState<number | null>(null);
  const [saved, setSaved] = useState("");
  useEffect(() => { let live = true; loadPaper(x.k).then((d) => { if (live) setFull(d.questions.find((y) => y.number === baseN) ?? null); }).catch(() => {}); return () => { live = false; }; }, [x.k, baseN]);
  useEffect(() => {
    let live = true;
    fetch(`/api/chats?space=${encodeURIComponent(space)}`).then((r) => (r.ok ? r.json() : [])).catch(() => []).then((rows: { id: string; updatedAt: string }[]) => {
      if (!live) return;
      const d = readDraft(id), c = Array.isArray(rows) ? rows[0] : undefined;
      const at = Math.max(d?.at ?? 0, c ? Date.parse(c.updatedAt) : 0);
      if (c || (d && Object.values(d.answers).some((v) => v.trim()))) { setPrior({ conv: c?.id ?? null, at }); setPhase("ask"); } else setPhase("fresh");
    });
    return () => { live = false; };
  }, [id, space]);
  const parsed = useMemo(() => (full?.question ? parseQuestion(full.question, full.marks, baseN) : null), [full, baseN]);
  const parts = parsed ? (focus ? parsed.parts.filter((pt) => pt.label === focus) : parsed.parts) : [];
  const total = x.m ?? parsed?.total ?? null;
  const biggest = Math.max(0, ...(focus ? [total ?? 0] : parts.length ? parts.map((pt) => pt.marks ?? 0) : [total ?? 0]));
  const label = `${short(p)} Q${x.n.replace(/^0/, "")}`;
  const set = (k: string, v: string) => { const next = { ...ans, [k]: v }; setAns(next); writeDraft(id, { answers: next, at: Date.now() }); if (phase !== "open") setPhase("open"); };
  const pickUp = () => { setConv(prior?.conv ?? null); setAns(readDraft(id)?.answers ?? {}); setMarked(!!prior?.conv); setPhase("open"); };
  const tryAgain = () => { writeDraft(id, null); setConv(null); setAns({}); setMarked(false); setScore(null); setSaved(""); setPhase("open"); };

  const record = async (marks: number | null, by: string, answer: string) => {
    const row = await fetch("/api/data", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ binds: [{ table: "questions", where: { source_key: x.k, number: baseN }, limit: 1 }] }) }).then((r) => r.json()).then((j) => j?.[0]?.rows?.[0]).catch(() => null);
    return fetch("/api/records", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "create", table: "question_attempts", data: { question_id: row?.id ?? null, subject: p.s, topic: x.t, spec_code: x.c, answer, marks, total: total ?? marks, marked_by: by } }) }).then((r) => r.json()).catch(() => null);
  };
  const selfMark = async (m: number) => { setScore(m); setSaved("Saving…"); const r = await record(m, "self", answerText()); setSaved(r?.id || r?.ok ? `Saved ${m}/${total}: it counts towards your ${x.t ?? p.s} mastery.` : "Couldn't save the attempt."); };
  const keys = parts.length ? parts.map((pt) => pt.label) : [""];
  const answerText = () => keys.map((k) => (k ? `(${k}) ` : "") + (ans[k]?.trim() || "(left blank)")).join("\n");
  const anyAnswer = keys.some((k) => ans[k]?.trim());
  const mark = async () => {
    // multiple choice with a known answer is marked here, no need to ask
    const auto = parts.length > 0 && parts.every((pt) => pt.options && mcqAnswer(full?.mark_scheme, pt.label));
    if (auto) {
      const got = parts.reduce((a, pt) => a + (ans[pt.label] === mcqAnswer(full?.mark_scheme, pt.label) ? pt.marks ?? 1 : 0), 0);
      setMarked(true); setScore(got); await record(got, "auto", answerText()); setSaved(`${got}/${total} saved.`); return;
    }
    if (!parts.length && parsed?.stemOptions && mcqAnswer(full?.mark_scheme)) {
      const ok = ans[""] === mcqAnswer(full?.mark_scheme), got = ok ? total ?? 1 : 0;
      setMarked(true); setScore(got); await record(got, "auto", answerText()); setSaved(`${got}/${total} saved.`); return;
    }
    const row = await record(null, "apollo", answerText());
    setMarked(true);
    submit(`My answer${keys.length > 1 ? "s" : ""}:\n${answerText()}\n\nMark ${keys.length > 1 ? "them" : "it"}.${row?.id ? ` (attempt_id ${row.id})` : ""}`, { mode: "tutor", space, conversationId: conv, context: ctx() });
  };
  const ctx = () => [
    `Reg is answering a real past-paper question in the paper library: ${label} (${p.s}, ${p.title}${x.t ? `, topic ${x.t}` : ""}${x.c ? `, spec ${x.c}` : ""}), ${total ?? "?"} marks${focus ? `, part (${focus}) only` : ""}.`,
    "When he sends answers: mark them strictly against the mark scheme below. Reply SHORT: first line 'Score: X/Y', then one line per part with the marks gained and which marking points were missed, then at most 2–3 lines of quick advice only where he lost marks. Don't paste the mark scheme or write a model answer unless he asks. If an attempt_id is given, call mark_attempt with it and the score.",
    "Later messages may be follow-up questions about this question: answer them briefly.",
    `<question>\n${(full?.question ?? x.x).slice(0, full?.source_text ? 2500 : 5000)}\n</question>`,
    ...(full?.source_text ? [`<extracts>\n${full.source_text.slice(0, 4200)}\n</extracts>`, "Give application marks only for using the extracts' data and context; quote what he should have used if he missed it."] : []),
    `<mark_scheme>\n${(full?.mark_scheme ?? "(not stored: mark using the board's usual standard)").slice(0, full?.source_text ? 4500 : 6000)}\n</mark_scheme>`,
  ].join("\n").slice(0, 11900);

  const showAnswers = phase === "open" || phase === "fresh";
  return (
    <div className={l.detail}>
      <div className={l.tabs}>
        <button data-on={tab === "q"} onClick={() => setTab("q")}>Question</button>
        <button data-on={tab === "ms"} onClick={() => setTab("ms")} disabled={!x.ms}>Mark scheme</button>
        <button data-on={tab === "er"} onClick={() => setTab("er")} disabled={!x.er}>Examiners&apos; comments</button>
        <span className={l.src2}>{p.title}</span>
      </div>
      {!full ? <div className={l.skel} style={{ height: 90 }} /> : tab !== "q" ? (
        <div className={l.body}><pre className={l.text}>{tab === "ms" ? full.mark_scheme : full.examiner}</pre></div>
      ) : (
        <>
          {phase === "ask" && prior && (
            <div className={l.resume}>
              <span>You started this {ago(prior.at)}.</span>
              <button className={l.primaryBtn} onClick={pickUp}>Pick up where I left off</button>
              <button className={l.ghostBtn} onClick={tryAgain}>Try again</button>
            </div>
          )}
          <div className={full.sources?.length ? l.withSrc : l.noSrc}>
          {!!full.sources?.length && <Sources list={full.sources} text={full.source_text ?? ""} />}
          <div className={l.paper}>
            <div className={l.qhead}><b>{baseN.replace(/^0/, "")}</b>{total != null && <span>{total} mark{total === 1 ? "" : "s"}</span>}</div>
            {!full.question ? <p className={l.note}>The question text isn&apos;t in the downloaded file (it&apos;s a diagram or a page-image question). Use the mark scheme tab, or open the paper.</p> : <>
              {parsed?.stem && <div className={l.stem}>{parsed.stem}</div>}
              {!parts.length && parsed?.stemOptions && <Options opts={parsed.stemOptions} pick={showAnswers ? ans[""] : undefined} onPick={showAnswers ? (v) => set("", v) : undefined} right={marked ? mcqAnswer(full.mark_scheme) : null} />}
              {focus && parsed && parsed.parts.length > 1 && <p className={l.note}>Part ({focus}) of a {parsed.total}-mark question; the other parts are listed separately.</p>}
              {parts.map((pt) => (
                <div key={pt.label} className={l.part}>
                  <div className={l.plabel}>{pt.label.includes(".") ? pt.label.replace(/^(\d)\./, "0$1.") : `(${pt.label.replace("(", ")(")})`}</div>
                  <div className={l.pbody}>
                    {pt.choice && <span className={l.choice}>Choose one</span>}
                    <div className={pt.missing ? `${l.ptext} ${l.pmissing}` : l.ptext}>{pt.text}</div>
                    {pt.options && <Options opts={pt.options} pick={showAnswers ? ans[pt.label] : undefined} onPick={showAnswers ? (v) => set(pt.label, v) : undefined} right={marked ? mcqAnswer(full.mark_scheme, pt.label) : null} />}
                    {showAnswers && !pt.options && <textarea className={l.answer} value={ans[pt.label] ?? ""} onChange={(e) => set(pt.label, e.target.value)} rows={pt.marks && pt.marks >= 8 ? 6 : 2} placeholder="Your answer…" />}
                  </div>
                  <div className={l.pmarks}>{pt.marks != null ? markLabel(p.b, pt.marks) : ""}</div>
                </div>
              ))}
            </>}
            {showAnswers && !parts.length && !parsed?.stemOptions && <textarea className={l.answer} value={ans[""] ?? ""} onChange={(e) => set("", e.target.value)} rows={4} placeholder="Your answer or working…" />}
          </div>
          </div>
          {showAnswers && (
            <div className={l.actions}>
              <button className={l.primary} onClick={() => void mark()} disabled={!anyAnswer}>{marked ? "Mark again" : "Mark my answer"}</button>
              <button onClick={onSimilar} disabled={!x.t}>More on {x.t ?? "this topic"}</button>
              {p.s === "Economics" && biggest >= 5 && <a className={l.link} href={`/s/school/revise?subject=Economics&topic=${encodeURIComponent("Long-answer structures")}&sec=${structSec(biggest)}`}>How to structure a {biggest}-marker ↗</a>}
              {score != null && <span className={l.saved}>{score}/{total} · {saved}</span>}
            </div>
          )}
          {phase === "open" && (marked || conv) && (
            <RoomChat space={space} conversationId={conv} onConversation={setConv} mode="tutor" context={ctx()} height={360}
              placeholder="Ask about this question: “why didn’t I get the 2nd mark?”, “show me a full-mark answer”…"
              empty={<p className="label">Marking against the mark scheme…</p>} />
          )}
          {showAnswers && total != null && !marked && (
            <div className={l.self}>
              <span>Or mark it yourself:</span>
              {Array.from({ length: Math.min(total, 30) + 1 }, (_, m) => <button key={m} data-on={score === m} onClick={() => void selfMark(m)}>{m}</button>)}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** The Figures and Extracts a data-response question refers to, as printed in the paper. Beside the question on wide
 *  screens (it scrolls on its own, like having the source booklet open next to you); a fold-out above it on narrow ones. */
function Sources({ list, text }: { list: Src[]; text: string }) {
  // open beside the question on wide screens; folded away on phones, where it would push the question off screen
  const [open, setOpen] = useState(() => typeof window === "undefined" || window.innerWidth > 1000);
  const names = [...new Set([...text.matchAll(/^\s*(Figure\s+\d+|Extract\s+[A-H])\b/gm)].map((m) => m[1].replace(/\s+/g, " ")))];
  return (
    <aside className={l.sources} data-open={open}>
      <button className={l.srcHead} onClick={() => setOpen(!open)} aria-expanded={open}>
        <b>Source material</b>
        <span>{names.length ? names.join(" · ") : `${list.length} page${list.length === 1 ? "" : "s"}`}</span>
        <i>{open ? "Hide" : "Show"}</i>
      </button>
      {open && (
        <div className={l.srcBody}>
          {list.map((s, i) => (
            <a key={s.src} href={s.src} target="_blank" rel="noreferrer" title="Open full size">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.src} width={s.w} height={s.h} alt={`Source material page ${i + 1}`} loading={i ? "lazy" : "eager"} />
            </a>
          ))}
        </div>
      )}
    </aside>
  );
}

function Options({ opts, pick, onPick, right }: { opts: Option[]; pick?: string; onPick?: (l: string) => void; right: string | null }) {
  return (
    <div className={l.opts}>
      {opts.map((o) => (
        <button key={o.l} type="button" className={l.opt} disabled={!onPick} data-on={pick === o.l} data-right={right ? right === o.l : undefined} data-wrong={right && pick === o.l && right !== o.l ? true : undefined} onClick={() => onPick?.(o.l)}>
          <b>{o.l}</b><span>{o.t}</span>
        </button>
      ))}
    </div>
  );
}
