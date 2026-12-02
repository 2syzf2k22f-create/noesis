"use client";
// Phase 8-11 blocks: spaced-repetition review, ask-Apollo prompts, weekly scores,
// brain tests and the geography quiz. All numbers come from code or datasets.

import { MathArea } from "./MathTools";
import { RichText } from "./RichText";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { previewLabel, GRADES, type Grade } from "@/core/srsCore";
import { useApollo } from "@/shell/apollo";
import COUNTRIES from "@/data/countries.json";
import { useSession, useSrStatus } from "./SrBlocks";
import { Bars, type BlockCtx } from "./Blocks";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = { id: string; [k: string]: any };
import { useOptions } from "./useOptions";
import { Chimp, Verbal, Visual } from "./Blocks3";
import u from "./ui.module.css";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type P = Record<string, any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Card = { id: string; [k: string]: any };
const NoData = ({ children }: { children?: React.ReactNode }) => <div className={u.nodata}>{children ?? "no data"}</div>;

/* ---------- spaced repetition ---------- */
// Offline: grades made without a connection are queued on this device and sent when back online.
const QKEY = "noesis.reviewQueue";
function queueOffline(body: string) {
  try { const q = JSON.parse(localStorage.getItem(QKEY) ?? "[]"); q.push(body); localStorage.setItem(QKEY, JSON.stringify(q)); } catch {}
}
async function flushOffline() {
  let q: string[] = [];
  try { q = JSON.parse(localStorage.getItem(QKEY) ?? "[]"); } catch { return; }
  if (!q.length || !navigator.onLine) return;
  const left: string[] = [];
  for (const body of q) {
    const ok = await fetch("/api/review", { method: "POST", headers: { "content-type": "application/json" }, body }).then((r) => r.ok).catch(() => false);
    if (!ok) left.push(body);
  }
  try { localStorage.setItem(QKEY, JSON.stringify(left)); } catch {}
}
/** Old per-card scheduler (kept for reference; flashcards now run on the shared engine). */
export function ReviewLegacy({ p }: { p: P }) {
  const decks: string[] = p.decks ?? (p.deck ? [p.deck] : []);
  const decksKey = decks.join(",");
  // "" = all of this block's decks together
  const [deck, setDeck] = useState<string>(decks.length === 1 ? decks[0] : "");
  const [state, setState] = useState<{ cards: Card[]; due: number; total: number; learned: number } | null>(null);
  const [flip, setFlip] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    const q = deck ? `deck=${encodeURIComponent(deck)}` : decksKey ? `decks=${encodeURIComponent(decksKey)}` : "";
    fetch(`/api/review${q ? `?${q}` : ""}`)
      .then(async (r) => (r.ok ? setState(await r.json()) : setErr(r.status === 503 ? "no data (database not connected)" : "couldn't load")))
      .catch(() => setErr("couldn't load"));
  }, [deck, decksKey]);
  useEffect(load, [load]);
  const card = state?.cards[0];
  const grade = async (g: Grade) => {
    if (!card) return;
    setFlip(false);
    setState((s) => (s ? { ...s, cards: g === 0 ? [...s.cards.slice(1), card] : s.cards.slice(1), due: g === 0 ? s.due : s.due - 1 } : s));
    const body = JSON.stringify({ id: card.id, grade: g });
    const ok = await fetch("/api/review", { method: "POST", headers: { "content-type": "application/json" }, body }).then((r) => r.ok).catch(() => false);
    if (!ok) queueOffline(body);
  };
  useEffect(() => {
    const flush = () => void flushOffline();
    window.addEventListener("online", flush);
    flush();
    return () => window.removeEventListener("online", flush);
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input,textarea,select")) return;
      if (e.key === "Enter" && !flip) setFlip(true);
      if (flip && ["1", "2", "3", "4"].includes(e.key)) void grade((Number(e.key) - 1) as Grade);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  return (
    <div className={u.flash}>
      {decks.length > 1 && (
        <div className={u.row}>
          {["", ...decks].map((d) => <button key={d || "all"} className="pill" aria-pressed={d === deck} onClick={() => { setDeck(d); setFlip(false); }}>{d || "All"}</button>)}
        </div>
      )}
      {err ? <NoData>{err}</NoData> : !state ? null : !card ? (
        <NoData>{state.total ? `All done: nothing due. ${state.learned}/${state.total} cards learned.` : "No cards yet. Add some, or ask Apollo to make them from your notes."}</NoData>
      ) : (
        <>
          <button className={u.flashCard} data-flip={flip} onClick={() => setFlip(true)}>
            <span><RichText text={flip ? card.back : card.front} /></span>
            <small className="label">{card.deck}{card.topic ? ` · ${card.topic}` : ""} · {flip ? "how well did you know it?" : "tap or Enter to reveal"}</small>
          </button>
          {flip ? (
            <div className={u.row}>
              {GRADES.map((g, i) => (
                <button key={g} className="pill" data-active={i === 2} onClick={() => grade(i as Grade)} title={`Key ${i + 1}`}>
                  {g} <small style={{ opacity: 0.7 }}>{previewLabel(card, i as Grade)}</small>
                </button>
              ))}
            </div>
          ) : <div className="label">{state.due} due · {state.learned}/{state.total} learned</div>}
        </>
      )}
    </div>
  );
}

/* ---------- ask Apollo (templated prompt, optional mode) ---------- */
function AskSelect({ f }: { f: { name: string; options?: string[]; optionsFrom?: { table: string; field: string } } }) {
  const opts = useOptions(f.optionsFrom, f.options ?? []);
  return <select name={f.name}>{opts.map((o) => <option key={o}>{o}</option>)}</select>;
}
export function AskBlock({ p }: { p: P }) {
  const { submit, reply } = useApollo();
  const fields: { name: string; label?: string; type?: string; options?: string[]; optionsFrom?: { table: string; field: string } }[] = p.fields ?? [{ name: "text", label: p.placeholder ?? "Your question", type: "textarea" }];
  const [sent, setSent] = useState(false);
  return (
    <form className={u.form} onSubmit={(e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      let text = String(p.template ?? "{text}");
      let thread: string | undefined = p.thread;
      for (const f of fields) {
        const v = String(fd.get(f.name) ?? "");
        text = text.replaceAll(`{${f.name}}`, v);
        thread = thread?.replaceAll(`{${f.name}}`, v);
      }
      submit(text, { mode: p.mode, model: p.model, thread, quiet: `ask:${thread ?? p.mode ?? "box"}` });
      setSent(true);
      (e.target as HTMLFormElement).reset();
    }}>
      {fields.map((f) => (
        <label key={f.name} data-wide={f.type === "textarea"}>
          <span className="label">{f.label ?? f.name}</span>
          {f.type === "select" ? <AskSelect f={f} />
            : f.type === "textarea" ? <MathArea name={f.name} rows={p.rows ?? 3} required /> : <input name={f.name} required />}
        </label>
      ))}
      <button className="pill" data-active="true">{p.submit ?? "Ask Apollo"}</button>
      {sent && reply && <div className={u.askReply} data-wide="true"><RichText text={reply.text || "…"} /></div>}
    </form>
  );
}

/* ---------- sync from a public API ---------- */
export function SyncBlock({ p, ctx }: { p: P; ctx: BlockCtx }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [needUser, setNeedUser] = useState(false);
  const [user, setUser] = useState("");
  const factKey = p.service === "chess" ? "chess_username" : "codeforces_handle";
  const run = async () => {
    setMsg("Syncing…");
    const r = await fetch(`/api/sync/${p.service}`, { method: "POST" }).then((x) => x.json()).catch(() => ({ error: "couldn't reach the server" }));
    if (r.error && /username|handle/i.test(r.error)) { setNeedUser(true); setMsg(null); return; }
    setNeedUser(false);
    setMsg(r.error ?? (p.service === "chess" ? `${r.added} new games for ${r.user}` : `rating ${r.rating ?? "unrated"}, ${r.solved} solved`));
    if (!r.error) ctx.refresh?.();
  };
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div className={u.row}>
        <button className="pill" data-active="true" onClick={run}>{p.label ?? `Sync ${p.service}`}</button>
        {msg && <span className="label">{msg}</span>}
      </div>
      {needUser && (
        <div className={u.row}>
          <input value={user} onChange={(e) => setUser(e.target.value)} placeholder={p.service === "chess" ? "Your chess.com username" : "Your Codeforces handle"}
            style={{ height: 34, padding: "0 10px", borderRadius: 8, background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)" }} />
          <button className="pill" disabled={!user.trim()} onClick={async () => { await ctx.write("create", "profile_facts", { key: factKey, value: user.trim() }); setNeedUser(false); await run(); }}>Save &amp; sync</button>
        </div>
      )}
    </div>
  );
}

/* ---------- weekly scores ---------- */
type Scores = { week: string; overall: number | null; grade: string | null; areas: { area: string; score: number | null; actual: number | null; target: number; unit: string; formula: string }[] };
export function ScoresBlock({ p, ctx }: { p: P; ctx: BlockCtx }) {
  const [weeksAgo, setWeeksAgo] = useState(Number(p.weeksAgo ?? 0));
  const [s, setS] = useState<Scores | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);
  useEffect(() => {
    fetch(`/api/scores?weeksAgo=${weeksAgo}`).then(async (r) => (r.ok ? setS(await r.json()) : setErr("no data (database not connected)"))).catch(() => setErr("couldn't load"));
  }, [weeksAgo, ctx.data]);
  if (err) return <NoData>{err}</NoData>;
  if (!s) return null;
  return (
    <div className={u.scores}>
      <div className={u.scoresHead}>
        <div><div className="display">{s.grade ?? "—"}</div><small>{s.overall == null ? "no data" : `${s.overall}/100`} · week of {new Date(s.week).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</small></div>
        <div className={u.row}>
          <button className="pill" onClick={() => setWeeksAgo((w) => w + 1)}>‹ Earlier</button>
          <button className="pill" disabled={weeksAgo === 0} onClick={() => setWeeksAgo((w) => Math.max(0, w - 1))}>Later ›</button>
          {p.report !== false && (
            <button className="pill" data-active="true" disabled={queued} onClick={async () => {
              await fetch("/api/jobs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "report", input: { weeks_ago: weeksAgo } }) });
              setQueued(true);
            }}>{queued ? "Report queued → Inbox" : "Write report"}</button>
          )}
        </div>
      </div>
      <ul className={u.scoreList}>
        {s.areas.map((a) => (
          <li key={a.area} title={`${a.formula}. Target ${a.target} ${a.unit}.`}>
            <span>{a.area}</span>
            <i><b style={{ width: `${a.score ?? 0}%` }} /></i>
            <span>{a.score == null ? "no data" : `${a.score}`}</span>
            <small>{a.actual == null ? "" : `${a.actual} / ${a.target} ${a.unit}`}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- brain tests (humanbenchmark-style) ---------- */
const rnd9 = () => Math.floor(Math.random() * 9);
function useLog(ctx: BlockCtx, test: string) {
  return (score: number, unit: string) => ctx.write("create", "brain_test_results", { test, score, unit });
}

function Reaction({ ctx }: { ctx: BlockCtx }) {
  const [st, setSt] = useState<"idle" | "wait" | "go" | "early" | "done">("idle");
  const [ms, setMs] = useState(0);
  const t0 = useRef(0), timer = useRef<number | null>(null);
  const log = useLog(ctx, "reaction");
  const click = () => {
    if (st === "idle" || st === "done" || st === "early") {
      setSt("wait");
      timer.current = window.setTimeout(() => { t0.current = performance.now(); setSt("go"); }, 1200 + Math.random() * 2800);
    } else if (st === "wait") { if (timer.current) clearTimeout(timer.current); setSt("early"); }
    else if (st === "go") { const r = Math.round(performance.now() - t0.current); setMs(r); setSt("done"); void log(r, "ms"); }
  };
  const msg = { idle: "Click to start", wait: "Wait for it…", go: "CLICK!", early: "Too early. Click to retry", done: `${ms} ms · click to go again` }[st];
  return <button className={u.game} data-state={st} onClick={click}>{msg}</button>;
}

function NumberMemory({ ctx }: { ctx: BlockCtx }) {
  const [level, setLevel] = useState(3);
  const [num, setNum] = useState("");
  const [phase, setPhase] = useState<"idle" | "show" | "input" | "over">("idle");
  const log = useLog(ctx, "number_memory");
  const start = (n: number) => {
    const s = Array.from({ length: n }, (_, i) => String(Math.floor(Math.random() * 10) + (i === 0 ? 0 : 0))).join("");
    setNum(s); setPhase("show");
    setTimeout(() => setPhase("input"), 900 + n * 600);
  };
  if (phase === "idle") return <button className={u.game} onClick={() => start(level)}>Number memory: remember the number. Click to start</button>;
  if (phase === "show") return <div className={u.game}><span className="display">{num}</span></div>;
  if (phase === "over") return <button className={u.game} onClick={() => { setLevel(3); start(3); }}>Reached {level - 1} digits. Click to retry</button>;
  return (
    <form className={u.game} onSubmit={(e) => {
      e.preventDefault();
      const v = String(new FormData(e.currentTarget).get("n") ?? "");
      if (v === num) { setLevel(level + 1); start(level + 1); }
      else { setPhase("over"); void log(level - 1, "digits"); }
    }}>
      <input name="n" autoFocus inputMode="numeric" autoComplete="off" placeholder="Type the number" className={u.gameInput} />
    </form>
  );
}

function Sequence({ ctx }: { ctx: BlockCtx }) {
  const [seq, setSeq] = useState<number[]>([]);
  const [lit, setLit] = useState<number | null>(null);
  const [pos, setPos] = useState(0);
  const [phase, setPhase] = useState<"idle" | "show" | "input" | "over">("idle");
  const log = useLog(ctx, "sequence");
  const play = (s: number[]) => {
    setPhase("show"); setPos(0);
    s.forEach((c, i) => { setTimeout(() => setLit(c), 500 + i * 650); setTimeout(() => setLit(null), 900 + i * 650); });
    setTimeout(() => setPhase("input"), 600 + s.length * 650);
  };
  const press = (c: number) => {
    if (phase !== "input") return;
    setLit(c); setTimeout(() => setLit(null), 150);
    if (seq[pos] !== c) { setPhase("over"); void log(seq.length - 1, "level"); return; }
    if (pos + 1 === seq.length) { const n = [...seq, rnd9()]; setSeq(n); setTimeout(() => play(n), 500); }
    else setPos(pos + 1);
  };
  return (
    <div className={u.seqWrap}>
      <div className={u.seq}>{Array.from({ length: 9 }, (_, i) => <button key={i} data-lit={lit === i} onClick={() => press(i)} aria-label={`Tile ${i + 1}`} />)}</div>
      {phase !== "input" && phase !== "show" && (
        <button className="pill" data-active="true" onClick={() => { const s = [rnd9()]; setSeq(s); play(s); }}>
          {phase === "over" ? `Level ${seq.length - 1}. Retry` : "Start sequence memory"}
        </button>
      )}
      {(phase === "show" || phase === "input") && <div className="label">Level {seq.length} · {phase === "show" ? "watch" : "repeat"}</div>}
    </div>
  );
}

const TEXTS = [
  "The quick brown fox jumps over the lazy dog while the orb hums quietly in the dark.",
  "Revision is not reading notes again; it is forcing your memory to bring the answer back.",
  "Momentum is conserved in every collision, but kinetic energy is only conserved when the collision is elastic.",
];
function Typing({ ctx }: { ctx: BlockCtx }) {
  const [text, setText] = useState(TEXTS[0]);
  useEffect(() => { queueMicrotask(() => setText(TEXTS[Math.floor(Math.random() * TEXTS.length)])); }, []);
  const [v, setV] = useState("");
  const [t0, setT0] = useState<number | null>(null);
  const [res, setRes] = useState<string | null>(null);
  const log = useLog(ctx, "typing");
  return (
    <div className={u.typing}>
      <p>{[...text].map((ch, i) => <span key={i} data-s={i >= v.length ? undefined : v[i] === ch ? "ok" : "bad"}>{ch}</span>)}</p>
      <input className={u.gameInput} value={v} placeholder="Start typing…" disabled={!!res} onChange={(e) => {
        const nv = e.target.value;
        const start = t0 ?? performance.now();
        if (t0 == null) setT0(start);
        setV(nv);
        if (nv.length >= text.length) {
          const mins = (performance.now() - start) / 60000;
          const correct = [...nv].filter((c, i) => c === text[i]).length;
          const wpm = Math.round(correct / 5 / mins);
          setRes(`${wpm} wpm · ${Math.round((correct / text.length) * 100)}% accuracy`);
          void log(wpm, "wpm");
        }
      }} />
      {res && <div className="label">{res}</div>}
    </div>
  );
}

export function BrainGame({ p, ctx }: { p: P; ctx: BlockCtx }) {
  const tests = ["reaction", "numbers", "sequence", "chimp", "verbal", "visual", "typing"] as const;
  const [t, setT] = useState<(typeof tests)[number]>(p.test ?? "reaction");
  return (
    <div className={u.games}>
      {!p.test && <div className={u.row}>{tests.map((x) => <button key={x} className="pill" aria-pressed={x === t} onClick={() => setT(x)}>{x}</button>)}</div>}
      {t === "reaction" ? <Reaction ctx={ctx} /> : t === "numbers" ? <NumberMemory ctx={ctx} /> : t === "sequence" ? <Sequence ctx={ctx} /> : t === "chimp" ? <Chimp ctx={ctx} /> : t === "verbal" ? <Verbal ctx={ctx} /> : t === "visual" ? <Visual ctx={ctx} /> : <Typing ctx={ctx} />}
    </div>
  );
}

/* ---------- geography (dataset, not AI) ---------- */
type Country = { n: string; c: string; r: string; s: string; k: string; a: number };
const ALL = COUNTRIES as Country[];
const geoNow = () => Date.now();
const norm = (x: string) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]/g, "").trim();
/** Type-to-search box with a dropdown of matches (arrow keys + Enter, or click). */
function Autocomplete({ options, onPick, disabled, placeholder }: { options: string[]; onPick: (v: string) => void; disabled?: boolean; placeholder: string }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!disabled) { queueMicrotask(() => { setQ(""); ref.current?.focus(); }); } }, [disabled, placeholder]);
  const m = q ? options.filter((o) => norm(o).startsWith(norm(q))).concat(options.filter((o) => !norm(o).startsWith(norm(q)) && norm(o).includes(norm(q)))).slice(0, 8) : [];
  const pick = (v: string) => { setQ(v); onPick(v); };
  return (
    <div style={{ position: "relative", maxWidth: 380, width: "100%" }}>
      <input ref={ref} value={q} disabled={disabled} placeholder={placeholder} autoComplete="off"
        onChange={(e) => { setQ(e.target.value); setI(0); }}
        onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setI(Math.min(i + 1, m.length - 1)); } if (e.key === "ArrowUp") { e.preventDefault(); setI(Math.max(0, i - 1)); } if (e.key === "Enter" && m[i]) { e.preventDefault(); pick(m[i]); } }}
        style={{ width: "100%", height: 42, padding: "0 12px", borderRadius: 10, background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)", fontSize: 16 }} />
      {!disabled && m.length > 0 && (
        <ul role="listbox" style={{ margin: "4px 0 0", padding: 4, listStyle: "none", borderRadius: 10, background: "var(--bg)", border: "1px solid var(--border)", boxShadow: "0 12px 30px rgba(0,0,0,.4)" }}>
          {m.map((o, k) => <li key={o} role="option" aria-selected={k === i} onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setI(k)} style={{ padding: "7px 10px", borderRadius: 7, cursor: "pointer", background: k === i ? "var(--accent)" : undefined, color: k === i ? "var(--on-accent)" : undefined }}>{o}</li>)}
        </ul>
      )}
    </div>
  );
}

export function GeoQuiz({ p, ctx }: { p: P; ctx: BlockCtx }) {
  const kinds = ["flag", "capital", "country-of-capital", "bigger"] as const;
  const [kind, setKind] = useState<(typeof kinds)[number]>(p.kind ?? "flag");
  const [region, setRegion] = useState<string>(p.region ?? "All");
  const misses = useRef<Country[]>([]);
  const pool = useMemo(() => (region === "All" ? ALL : ALL.filter((c) => c.r === region)), [region]);
  const make = useCallback(() => {
    const pick = misses.current.length && Math.random() < 0.4 ? misses.current.shift()! : pool[Math.floor(Math.random() * pool.length)];
    const near = ALL.filter((c) => c.k !== pick.k && c.s === pick.s);
    const wide = ALL.filter((c) => c.k !== pick.k && c.r === pick.r && c.s !== pick.s);
    const other = kind === "bigger" ? near[0] ?? wide[0] : null;
    return { pick, other, t0: Date.now() };
  }, [pool, kind]);
  const [q, setQ] = useState<ReturnType<typeof make> | null>(null);
  const [ans, setAns] = useState<string | null>(null);
  const [score, setScore] = useState({ right: 0, total: 0, streak: 0 });
  const [ended, setEnded] = useState(false);
  const [sessionEl, startSession] = useSession();
  useEffect(() => { queueMicrotask(() => { setQ(make()); setAns(null); }); }, [make]);
  // type the answer: flags and capital→country want a country; country→capital wants a capital
  const options = useMemo(() => (kind === "capital" ? ALL.map((c) => c.c).filter(Boolean) : ALL.map((c) => c.n)).sort(), [kind]);
  if (!q) return null;
  const correct = kind === "capital" ? q.pick.c : kind === "bigger" && q.other ? (q.pick.a >= q.other.a ? q.pick.n : q.other.n) : q.pick.n;
  const answer = (v: string) => {
    if (ans) return;
    setAns(v);
    const ok = norm(v) === norm(correct);
    if (!ok) misses.current.push(q.pick);
    setScore((s) => ({ right: s.right + (ok ? 1 : 0), total: s.total + 1, streak: ok ? s.streak + 1 : 0 }));
    void ctx.write("create", "geo_attempts", { kind, item: q.pick.n, answer: v, correct: ok, region: q.pick.r, subregion: q.pick.s, seconds: Math.round((geoNow() - q.t0) / 100) / 10 });
  };
  const next = () => { setQ(make()); setAns(null); };
  const modeBar = (
      <div className={u.row}>
        {kinds.map((x) => <button key={x} className="pill" aria-pressed={x === kind} onClick={() => { setKind(x); setEnded(false); }}>{x === "country-of-capital" ? "capital → country" : x === "capital" ? "country → capital" : x}</button>)}
        <select value={region} onChange={(e) => setRegion(e.target.value)} className={u.geoSel}>
          {["All", "Africa", "Americas", "Asia", "Europe", "Oceania"].map((r) => <option key={r}>{r}</option>)}
        </select>
      </div>
  );
  // flags and capitals run on the shared spaced-repetition session: due + learning items first, then new
  if ((kind as string) !== "bigger") return (
    <div className={u.geo}>
      {sessionEl}
      {modeBar}
      <GeoSrStart kind={kind} region={region} onStart={() => startSession({ kind: "geo", direction: kind, region, area: "mind", title: `Geography: ${kind === "flag" ? "flags" : kind === "capital" ? "country → capital" : "capital → country"}${region !== "All" ? ` (${region})` : ""}` })} />
    </div>
  );
  if (ended) return (
    <div className={u.geo}>
      {modeBar}
      <b>Session ended: {score.right}/{score.total} right ({score.total ? Math.round((score.right / score.total) * 100) : 0}%).</b>
      <div className={u.row}><button className="pill" data-active="true" onClick={() => { setEnded(false); setScore({ right: 0, total: 0, streak: 0 }); next(); }}>Start a new session</button></div>
    </div>
  );
  return (
    <div className={u.geo} onKeyDown={(e) => { if (ans && e.key === "Enter") next(); if (e.key === "Escape") setEnded(true); }}>
      {modeBar}
      <div className={u.geoQ}>
        {kind === "flag" && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`https://flagcdn.com/w320/${q.pick.k}.png`} alt="Flag to identify" />
        )}
        {kind === "capital" && <p>What is the capital of <b>{q.pick.n}</b>?</p>}
        {kind === "country-of-capital" && <p><b>{q.pick.c}</b> is the capital of…</p>}
        {kind === "bigger" && q.other && <p>Which is bigger by area?</p>}
      </div>
      {kind === "bigger" && q.other ? (
        <div className={u.choices}>
          {[q.pick, q.other].map((c) => (
            <button key={c.k} data-state={ans ? (c.n === correct ? "right" : c.n === ans ? "wrong" : undefined) : undefined} onClick={() => answer(c.n)}>
              {c.n}{ans && <small> · {c.a.toLocaleString()} km²</small>}
            </button>
          ))}
        </div>
      ) : (
        <Autocomplete key={`${q.pick.k}${kind}`} options={options} onPick={answer} disabled={!!ans} placeholder={kind === "capital" ? "Type the capital…" : "Type the country…"} />
      )}
      {ans && kind !== "bigger" && (
        <div style={{ fontSize: 15 }}>{norm(ans) === norm(correct) ? <b style={{ color: "var(--good)" }}>✓ {correct}</b> : <><b style={{ color: "var(--danger)" }}>✗ {ans}</b> · it&apos;s <b>{correct}</b></>} <small className="label">({q.pick.s})</small></div>
      )}
      <div className={u.row}>
        <span className="label">{score.right}/{score.total} this session · streak {score.streak}</span>
        {ans && <button className="pill" data-active="true" onClick={next}>Next (Enter)</button>}
        <button className="pill" style={{ marginLeft: "auto", background: "var(--danger)", color: "#fff", borderColor: "var(--danger)" }} onClick={() => { if (!score.total || confirm(`End now? ${score.total} answered.`)) setEnded(true); }}>■ End session</button>
      </div>
    </div>
  );
}

/** Geography in depth: accuracy by continent, region and quiz type, hardest countries, speed, trend. */
export function GeoStats({ ctx }: { ctx: BlockCtx }) {
  // reload after any review session so the numbers are live
  useEffect(() => { const f = () => ctx.refresh?.(); window.addEventListener("noesis:sr-reviewed", f); return () => window.removeEventListener("noesis:sr-reviewed", f); }, [ctx]);
  const rows: Row[] = ((ctx.data?.rows ?? []) as Row[]).map((r) => {
    const c = ALL.find((x) => x.n === r.item || x.c === r.item);
    return { ...r, region: r.region ?? c?.r ?? "?", subregion: r.subregion ?? c?.s ?? "?" } as Row;
  });
  const [kind, setKind] = useState("all");
  const R = rows.filter((r) => kind === "all" || r.kind === kind);
  if (!rows.length) return <div className="label">Play a few rounds and your stats by continent, region and country appear here.</div>;
  const rate = (xs: Row[]) => (xs.length ? Math.round((xs.filter((x) => x.correct).length / xs.length) * 100) : 0);
  const by = (key: string) => [...new Set(R.map((r) => r[key]))].map((k) => { const xs = R.filter((r) => r[key] === k); return { label: `${k} (${xs.length})`, value: rate(xs), n: xs.length }; }).sort((a, b) => a.value - b.value);
  const items = [...new Set(R.map((r) => r.item))].map((k) => { const xs = R.filter((r) => r.item === k); return { k, n: xs.length, rate: rate(xs), wrongAs: xs.filter((x) => !x.correct).map((x) => x.answer).slice(-2) }; });
  const hardest = items.filter((x) => x.rate < 100).sort((a, b) => a.rate - b.rate || b.n - a.n).slice(0, 12);
  const mastered = items.filter((x) => x.n >= 2 && x.rate === 100).length;
  const seen = new Set(R.filter((r) => r.correct).map((r) => r.item)).size;
  const days = [...new Set(R.map((r) => String(r.created_at).slice(0, 10)))].sort();
  const trend = days.map((d) => ({ label: d, value: rate(R.filter((r) => String(r.created_at).slice(0, 10) === d)) }));
  const secs = R.map((r) => Number(r.seconds)).filter((x) => x > 0);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className={u.row}>{["all", "flag", "capital", "country-of-capital", "bigger"].map((k) => <button key={k} className="pill" data-active={kind === k} onClick={() => setKind(k)}>{k === "country-of-capital" ? "capital → country" : k}</button>)}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 6 }}>
        {[["Accuracy", `${rate(R)}%`], ["Answers", R.length], ["Countries known", `${seen}/${ALL.length}`], ["Mastered (2+ right, no misses)", mastered], ["Average time", secs.length ? `${(secs.reduce((a, b) => a + b, 0) / secs.length).toFixed(1)} s` : "—"]].map(([l, v]) => (
          <div key={l as string} style={{ padding: "8px 10px", borderRadius: 8, background: "var(--surface)" }}><small className="label">{l}</small><div style={{ fontSize: 20, fontWeight: 700 }}>{v}</div></div>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 14 }}>
        <div><span className="label">Accuracy by continent</span><Bars series={by("region")} h={120} unit="%" /></div>
        <div><span className="label">Accuracy by region (weakest first)</span><Bars series={by("subregion").slice(0, 12)} h={120} unit="%" /></div>
        {kind === "all" && <div><span className="label">Accuracy by quiz type</span><Bars series={by("kind")} h={120} unit="%" /></div>}
        {trend.length > 1 && <div><span className="label">Accuracy per day</span><Bars series={trend} h={120} unit="%" /></div>}
      </div>
      {hardest.length > 0 && (
        <div><span className="label">Hardest for you</span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 4, marginTop: 4 }}>
            {hardest.map((h) => <div key={h.k} style={{ padding: "5px 8px", borderRadius: 6, background: "var(--surface)", fontSize: 13 }}><b>{h.k}</b> · {h.rate}% of {h.n}{h.wrongAs.length ? <small className="label"> · you said {h.wrongAs.join(", ")}</small> : null}</div>)}
          </div>
        </div>
      )}
    </div>
  );
}

/** Geography due counts for the chosen mode + Start. */
function GeoSrStart({ kind, region, onStart }: { kind: string; region: string; onStart: () => void }) {
  const d = useSrStatus();
  const c = d?.counts?.mind?.kinds ?? {};
  return (
    <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
      <small className="label">{c.geo ?? 0} geography items due across all modes · {d?.counts?.mind?.new ?? 0} new allowed today. Missed countries come back in the same session and on later days; countries you mix them up with come back sooner too.</small>
      <button className="pill" data-active="true" style={{ height: 46, fontSize: 16, padding: "0 20px" }} onClick={onStart}>▶ Start {kind === "flag" ? "flags" : kind === "capital" ? "capitals" : "capital → country"}{region !== "All" ? ` · ${region}` : ""}</button>
    </div>
  );
}

/** Flashcard review (School subjects or a language): the shared spaced-repetition session. */
export function Review({ p }: { p: P }) {
  const d = useSrStatus();
  const [el, start] = useSession();
  const langs = ["Mandarin", "Spanish", "French", "English"];
  const decks: string[] = p.deck ? [p.deck] : p.decks ?? [];
  const area = decks.length && decks.every((x) => langs.includes(x)) ? "languages" : "school";
  const c = d?.counts?.[area];
  const n = p.deck ? (c?.decks?.[`flashcard:${p.deck}`] ?? 0) : (c?.kinds?.flashcard ?? 0);
  const fresh = c?.kinds?.["flashcard (new)"] ?? 0;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {el}
      <div className={u.row} style={{ gap: 12, flexWrap: "wrap" }}>
        <span><b style={{ fontSize: 26 }}>{n}</b> <small className="label">due{p.deck ? ` in ${p.deck}` : ""}</small></span>
        {fresh > 0 && <span><b style={{ fontSize: 18 }}>{Math.min(fresh, c?.new ?? 0)}</b> <small className="label">new today</small></span>}
      </div>
      <div className={u.row} style={{ gap: 6, flexWrap: "wrap" }}>
        <button className="pill" data-active="true" style={{ height: 42, padding: "0 18px" }} onClick={() => start({ area, kind: "flashcard", deck: p.deck, title: p.deck ? `${p.deck} flashcards` : "Flashcards" })}>▶ Review {p.deck ?? "flashcards"}</button>
        {!p.deck && decks.map((dk) => <button key={dk} className="pill" onClick={() => start({ area, kind: "flashcard", deck: dk, title: `${dk} flashcards` })}>{dk} ({c?.decks?.[`flashcard:${dk}`] ?? 0})</button>)}
      </div>
      <small className="label">Again / Hard / Good / Easy (1-4). Missed cards repeat in the session until you get them; End session any time (Esc).</small>
    </div>
  );
}
